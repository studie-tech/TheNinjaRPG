import { afterEach, beforeEach, expect, it, vi } from "bun:test";
import { eq, sql } from "drizzle-orm";
import { MAP_WAR_TORN_BATTLEGROUND_SECTOR } from "@/drizzle/constants";
import {
  chakraStormProgress,
  kessenMatch,
  questHistory,
  silentBladeProgress,
  userData,
  village,
  warCamp,
} from "@/drizzle/schema";
import { CARD_ENGINE_VERSION } from "@/libs/kessen/rules";
import { Pusher } from "@/libs/pusher";
import {
  hasMinigameProtection,
  leaveMinigameRun,
  protectMinigameRun,
  selectProtectedMinigameUsers,
} from "@/queries/minigame";
import { minigameRouter } from "@/server/api/routers/minigame";
import { towerDefenseRouter } from "@/server/api/routers/towerDefense";
import { prepareActionReadiness } from "@/server/utils/actionReadiness";
import { insertUsers } from "../setup/factories";
import { stubRateLimitTransport } from "../setup/rateLimit";
import {
  callerFor,
  describeWithDatabase,
  getTestDatabase,
  resetTables,
} from "../setup/testDatabase";

const player = "protected-player";
const row = async () =>
  (await getTestDatabase()).query.userData.findFirst({
    where: eq(userData.userId, player),
  });
const set = async (value: Partial<typeof userData.$inferInsert>) =>
  (await getTestDatabase())
    .update(userData)
    .set(value)
    .where(eq(userData.userId, player));
const protectedNow = async () =>
  (await selectProtectedMinigameUsers(await getTestDatabase(), [player])).length === 1;

describeWithDatabase("existing-run minigame protection", () => {
  beforeEach(async () => {
    await resetTables(
      userData,
      village,
      chakraStormProgress,
      silentBladeProgress,
      kessenMatch,
      questHistory,
      warCamp,
    );
    await insertUsers([
      {
        userId: player,
        username: player,
        status: "AWAKE",
        rank: "CHUNIN",
        level: 25,
        sector: 42,
        towerDefenseActiveRun: "tower",
      },
    ]);
    stubRateLimitTransport();
    vi.spyOn(Pusher.prototype, "trigger").mockResolvedValue(undefined);
  });
  afterEach(() => vi.restoreAllMocks());

  it("arms a real start before returning the token, outside any sleep location", async () => {
    const started = await (await callerFor(towerDefenseRouter, player)).startRun({
      startWave: 1,
    });
    expect(started.success).toBe(true);
    expect(await protectedNow()).toBe(true);
    expect((await row())?.status).toBe("AWAKE");
    expect(
      (
        await (
          await callerFor(minigameRouter, player)
        ).protection({ game: "towerDefense", session: started.token!, renew: true })
      ).protected,
    ).toBe(true);
  });

  it("requires both a live expiry and a still-claimable run", async () => {
    const db = await getTestDatabase();
    await protectMinigameRun(db, player, "towerDefense", "tower");
    expect(await protectedNow()).toBe(true);
    await set({ towerDefenseActiveRun: null });
    expect(await protectedNow()).toBe(false);
    await set({
      towerDefenseActiveRun: "tower",
      minigameProtectionUntil: sql`NOW(3) - INTERVAL 1 SECOND` as never,
    });
    expect(await protectedNow()).toBe(false);
    expect(
      (await protectMinigameRun(db, player, "towerDefense", "tower", true))
        .rowsAffected,
    ).toBe(0);
    expect(
      (await protectMinigameRun(db, player, "towerDefense", "tower")).rowsAffected,
    ).toBe(1);
  });

  it("uses each game's authoritative run record and ends as soon as it settles", async () => {
    const db = await getTestDatabase();
    await db
      .insert(chakraStormProgress)
      .values({ userId: player, training: {}, stages: {}, activeRun: "storm" });
    await db
      .insert(silentBladeProgress)
      .values({ userId: player, training: {}, contracts: {}, activeRun: "blade" });
    for (const [game, table, id] of [
      ["chakraStorm", chakraStormProgress, "storm"],
      ["silentBlade", silentBladeProgress, "blade"],
    ] as const) {
      await protectMinigameRun(db, player, game, id);
      expect(await protectedNow()).toBe(true);
      await db.update(table).set({ activeRun: null });
      expect(await protectedNow()).toBe(false);
    }
    await db.insert(kessenMatch).values({
      id: "table",
      userId: player,
      kind: "NPC",
      status: "ACTIVE",
      version: 1,
      engineVersion: CARD_ENGINE_VERSION,
      seed: "seed",
      state: {},
    });
    await protectMinigameRun(db, player, "kessen", "table");
    expect(await protectedNow()).toBe(true);
    await db.update(kessenMatch).set({ status: "FINISHED" });
    expect(await protectedNow()).toBe(false);
  });

  it("an older game's claim, leave and renewal cannot clear another game's newer protection", async () => {
    const db = await getTestDatabase();
    await protectMinigameRun(db, player, "towerDefense", "tower");
    await db
      .insert(chakraStormProgress)
      .values({ userId: player, training: {}, stages: {}, activeRun: "storm" });
    await protectMinigameRun(db, player, "chakraStorm", "storm");
    await set({ towerDefenseActiveRun: null });
    await leaveMinigameRun(db, player, "towerDefense", "tower");
    expect(
      (await protectMinigameRun(db, player, "towerDefense", "tower", true))
        .rowsAffected,
    ).toBe(0);
    expect((await row())?.minigameRunId).toBe("chakraStorm:storm");
    expect(await protectedNow()).toBe(true);
  });

  it("does not revive protection after a committed main-game action", async () => {
    const db = await getTestDatabase();
    await protectMinigameRun(db, player, "towerDefense", "tower");
    const readiness = prepareActionReadiness((await row())!, []);
    await db.update(userData).set(readiness.set).where(eq(userData.userId, player));
    expect(await protectedNow()).toBe(false);
    expect(readiness.userRecovery?.userPatch).toEqual({
      minigameRunId: null,
      minigameProtectionUntil: null,
    });
    expect(
      (await protectMinigameRun(db, player, "towerDefense", "tower", true))
        .rowsAffected,
    ).toBe(0);
  });

  it.each([
    { status: "BATTLE" as const },
    {
      warMission: {
        id: "m",
        warId: "w",
        questId: "q",
        objectiveId: "o",
        sideVillageId: "v",
        villageId: null,
        sector: 42,
        task: "espionage" as const,
        value: 1,
        endsAt: new Date().toISOString(),
      },
    },
    { bracketImmunityLiftedUntil: new Date(Date.now() + 60_000) },
    { sector: MAP_WAR_TORN_BATTLEGROUND_SECTOR },
    { rank: "STUDENT" as const },
  ])("cannot use a run to escape combat or war activity: %j", async (patch) => {
    await set(patch);
    expect(
      (
        await protectMinigameRun(
          await getTestDatabase(),
          player,
          "towerDefense",
          "tower",
        )
      ).rowsAffected,
    ).toBe(0);
  });

  it("supports relational aliases without exposing run IDs or expiry timestamps on the map", async () => {
    const db = await getTestDatabase();
    await protectMinigameRun(db, player, "towerDefense", "tower");
    const found = await db.query.userData.findFirst({
      columns: { userId: true },
      extras: (fields) => ({
        protected: hasMinigameProtection(fields).as("protected"),
      }),
      where: eq(userData.userId, player),
    });
    expect(Number(found?.protected)).toBe(1);
    expect(Object.keys(found!)).toEqual(["userId", "protected"]);
  });

  it("rejects malformed or another account's session before granting protection", async () => {
    const api = await callerFor(minigameRouter, player);
    expect(
      (await api.protection({ game: "towerDefense", session: "invalid" })).protected,
    ).toBe(false);
    expect(
      (await api.protection({ game: "kessen", session: "missing" })).protected,
    ).toBe(false);
    expect(await protectedNow()).toBe(false);
  });
});
