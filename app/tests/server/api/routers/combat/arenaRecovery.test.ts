import { afterEach, beforeEach, expect, it, vi } from "bun:test";
import { eq, sql } from "drizzle-orm";
import {
  ARENA_RECOVERY_COOLDOWN_SECONDS,
  ARENA_RECOVERY_IMMUNITY_SECONDS,
  MAP_WAR_TORN_BATTLEGROUND_SECTOR,
} from "@/drizzle/constants";
import {
  aiProfile,
  battle,
  battleHistory,
  territoryWar,
  type UserData,
  userData,
  village,
  warCamp,
} from "@/drizzle/schema";
import { updateUser } from "@/libs/combat/database";
import { calcBattleResult } from "@/libs/combat/settlement";
import type { CombatResult, CompleteBattle } from "@/libs/combat/types";
import { Pusher, type PusherClient } from "@/libs/pusher";
import { fetchBattle, updateUserDataForUpdateUser2 } from "@/queries/combat";
import { initiateBattle } from "@/server/api/routers/combat";
import { fetchUpdatedUser } from "@/server/api/routers/profile";
import { insertDefaultAiProfile, insertUsers } from "../../../../setup/factories";
import { beforeStatements } from "../../../../setup/statements";
import {
  describeWithDatabase,
  getTestDatabase,
  recordQueries,
  resetTables,
} from "../../../../setup/testDatabase";

const playerId = "arena-recovery-player";
const raiderId = "arena-recovery-raider";
const aiId = "arena-recovery-ai";
const pusher = { trigger: vi.fn(async () => {}) } as unknown as PusherClient;
const readPlayer = async (id = playerId) =>
  (await getTestDatabase()).query.userData.findFirst({
    where: eq(userData.userId, id),
  });
let snapshot: CompleteBattle;
let result: CombatResult;
let at: Date;

const patchPlayer = async (patch: Partial<UserData>) =>
  (await getTestDatabase())
    .update(userData)
    .set(patch)
    .where(eq(userData.userId, playerId));
const settle = async (
  when = at,
  isolated = false,
  client?: Awaited<ReturnType<typeof getTestDatabase>>,
) => {
  const db = client ?? (await getTestDatabase());
  return updateUserDataForUpdateUser2(
    db,
    () => sql`${userData.curEnergy}`,
    snapshot,
    playerId,
    result,
    when,
    false,
    snapshot.usersState.find((user) => user.userId === playerId)!,
    [],
    isolated,
  );
};

describeWithDatabase("bounded arena recovery immunity", () => {
  beforeEach(async () => {
    await resetTables(
      warCamp,
      territoryWar,
      battleHistory,
      battle,
      aiProfile,
      village,
      userData,
    );
    vi.spyOn(Pusher.prototype, "trigger").mockResolvedValue(undefined);
    await insertUsers([
      {
        userId: playerId,
        username: playerId,
        rank: "JONIN",
        level: 50,
        sector: 100,
        status: "AWAKE",
        curHealth: 100,
        maxHealth: 100,
        curChakra: 100,
        maxChakra: 100,
        curStamina: 100,
        maxStamina: 100,
        immunityUntil: new Date(0),
        warParticipantUntil: new Date(0),
        bracketImmunityLiftedUntil: new Date(0),
      },
      {
        userId: raiderId,
        username: raiderId,
        rank: "JONIN",
        level: 50,
        sector: 100,
        status: "AWAKE",
        immunityUntil: new Date(0),
        warParticipantUntil: new Date(0),
        bracketImmunityLiftedUntil: new Date(0),
      },
      {
        userId: aiId,
        username: aiId,
        rank: "JONIN",
        level: 50,
        sector: 100,
        isAi: true,
        inArena: true,
      },
    ]);
    await insertDefaultAiProfile();
    const db = await getTestDatabase();
    const started = await initiateBattle(
      { client: db, userIds: [playerId], targetIds: [aiId], sector: 100 },
      "ARENA",
    );
    expect(started).toMatchObject({ success: true });
    snapshot = (await fetchBattle(db, started.battleId!))!;
    snapshot.usersState.find((u) => u.isAi)!.curHealth = 0;
    result = calcBattleResult(snapshot, playerId, [])!;
    expect(result.outcome).toBe("Won");
    at = new Date();
  });
  afterEach(() => vi.restoreAllMocks());

  it("grants exactly three seconds in the settlement write and consumes the battle receipt once", async () => {
    const { result: write, statements: queries } = await recordQueries(() => settle());
    expect(write.rowsAffected).toBe(1);
    const deadline = (await readPlayer())!.immunityUntil;
    expect(deadline.getTime()).toBe(at.getTime() + 3000);
    expect((await readPlayer())!.status).toBe("AWAKE");
    const experience = (await readPlayer())!.experience;
    expect((await settle(new Date(at.getTime() + 100000))).rowsAffected).toBe(0);
    expect((await readPlayer())!.immunityUntil).toEqual(deadline);
    expect((await readPlayer())!.experience).toBe(experience);
    // SQL eligibility is part of the account write, with no history/eligibility round trip.
    expect(queries.filter((q) => /^update `UserData`/i.test(q))).toHaveLength(1);
    expect(queries.some((q) => /^select /i.test(q))).toBe(false);
  });

  it.each([-1, 0, 1])(
    "checks the exact sixty-second expiry boundary at offset %i ms",
    async (offset) => {
      const previous = new Date(
        at.getTime() - ARENA_RECOVERY_COOLDOWN_SECONDS * 1000 + offset,
      );
      await patchPlayer({ immunityUntil: previous });
      await settle();
      expect((await readPlayer())!.immunityUntil.getTime()).toBe(
        offset <= 0
          ? at.getTime() + ARENA_RECOVERY_IMMUNITY_SECONDS * 1000
          : previous.getTime(),
      );
    },
  );

  it("does not refresh recovery through fast chained arenas, but permits a grant once the cooldown ends", async () => {
    await settle();
    const deadline = (await readPlayer())!.immunityUntil;
    await patchPlayer({ battleId: snapshot.id, status: "BATTLE" });
    await settle(new Date(at.getTime() + 5000));
    expect((await readPlayer())!.immunityUntil).toEqual(deadline);
    await patchPlayer({ battleId: snapshot.id, status: "BATTLE" });
    const eligibleAt = deadline.getTime() + ARENA_RECOVERY_COOLDOWN_SECONDS * 1000;
    await settle(new Date(eligibleAt - 1));
    expect((await readPlayer())!.immunityUntil).toEqual(deadline);
    await patchPlayer({ battleId: snapshot.id, status: "BATTLE" });
    await settle(new Date(eligibleAt));
    expect((await readPlayer())!.immunityUntil.getTime()).toBe(
      eligibleAt + ARENA_RECOVERY_IMMUNITY_SECONDS * 1000,
    );
  });

  it("preserves longer immunity and waits sixty seconds after it expires", async () => {
    const longer = new Date(at.getTime() + 3600000);
    await patchPlayer({ immunityUntil: longer });
    await settle();
    expect((await readPlayer())!.immunityUntil).toEqual(longer);
    await patchPlayer({ battleId: snapshot.id, status: "BATTLE" });
    await settle(new Date(longer.getTime() + 59999));
    expect((await readPlayer())!.immunityUntil).toEqual(longer);
    await patchPlayer({ battleId: snapshot.id, status: "BATTLE" });
    await settle(new Date(longer.getTime() + 60000));
    expect((await readPlayer())!.immunityUntil.getTime()).toBe(
      longer.getTime() + 60000 + ARENA_RECOVERY_IMMUNITY_SECONDS * 1000,
    );
  });

  it.each(["warParticipantUntil", "bracketImmunityLiftedUntil"] as const)(
    "excludes live %s even when the preload was eligible",
    async (field) => {
      await patchPlayer({ [field]: new Date(at.getTime() + 60000) });
      await settle();
      expect((await readPlayer())!.immunityUntil.getTime()).toBe(0);
    },
  );

  it("accounts for paused aggressor immunity before releasing the battle", async () => {
    await patchPlayer({
      bracketImmunityLiftedUntil: new Date(at.getTime() - 30000),
      bracketImmunityPausedAt: new Date(at.getTime() - 60000),
    });
    await settle();
    expect((await readPlayer())!.immunityUntil.getTime()).toBe(0);
    expect((await readPlayer())!.bracketImmunityLiftedUntil.getTime()).toBeGreaterThan(
      at.getTime(),
    );
  });

  it("excludes war-torn and live contested sectors", async () => {
    const db = await getTestDatabase();
    await patchPlayer({ sector: MAP_WAR_TORN_BATTLEGROUND_SECTOR });
    await settle();
    expect((await readPlayer())!.immunityUntil.getTime()).toBe(0);
    await patchPlayer({ sector: 100, battleId: snapshot.id, status: "BATTLE" });
    await db.insert(warCamp).values({
      id: "camp",
      warId: "war",
      sector: 100,
      guardianId: aiId,
      startsAt: new Date(at.getTime() - 1000),
      endsAt: new Date(at.getTime() + 60000),
    });
    await settle();
    expect((await readPlayer())!.immunityUntil.getTime()).toBe(0);
    await db.delete(warCamp);
    await patchPlayer({ battleId: snapshot.id, status: "BATTLE" });
    await db.insert(territoryWar).values([
      {
        id: "previous",
        predecessorId: "initial",
        sector: 100,
        guardianId: aiId,
        startsAt: new Date(at.getTime() - 25200000),
        endsAt: new Date(at.getTime() - 21600000),
        resolvedAt: new Date(at.getTime() - 21600000),
      },
      {
        id: "territory",
        predecessorId: "previous",
        sector: 100,
        guardianId: aiId,
        startsAt: new Date(at.getTime() - 1000),
        endsAt: new Date(at.getTime() + 60000),
      },
    ]);
    await settle();
    expect((await readPlayer())!.immunityUntil.getTime()).toBe(0);
  });

  it.each(["QUEST", "COMBAT", "SPARRING", "QUICK_PVP"] as const)(
    "does not grant arena protection after %s",
    async (battleType) => {
      snapshot.battleType = battleType;
      await settle();
      expect((await readPlayer())!.immunityUntil.getTime()).toBe(0);
    },
  );

  it.each(["flee", "isolated", "event", "practice", "defeat"])(
    "does not grant recovery for %s",
    async (kind) => {
      if (kind === "flee") result.outcome = "Fled";
      if (kind === "event") snapshot.extraState.tournamentGameId = "event";
      if (kind === "practice") snapshot.forceKeepPools = true;
      if (kind === "defeat") result.curHealth = 0;
      await settle(at, kind === "isolated");
      expect((await readPlayer())!.immunityUntil.getTime()).toBe(0);
    },
  );

  it("keeps the existing minute of protection after a PvP hospitalization", async () => {
    snapshot.battleType = "COMBAT";
    result.curHealth = 0;
    result.outcome = "Lost";
    await settle();
    const user = (await readPlayer())!;
    expect(user.status).toBe("HOSPITALIZED");
    expect(user.immunityUntil.getTime() - Date.now()).toBeGreaterThan(55000);
  });

  it("rejects an attack preloaded before a concurrent arena settlement and releases the attacker's claim", async () => {
    const db = await getTestDatabase();
    // The target was awake during preload; another tab completes an arena before admission.
    await patchPlayer({ status: "AWAKE", battleId: null });
    const raced = beforeStatements(
      db,
      userData,
      [
        async () => {
          await patchPlayer({ status: "BATTLE", battleId: snapshot.id });
          await settle(new Date());
        },
      ],
      { when: (values) => values.status === "BATTLE" },
    );
    const attack = await initiateBattle(
      { client: raced, userIds: [raiderId], targetIds: [playerId], sector: 100 },
      "COMBAT",
    );
    expect(attack.success).toBe(false);
    expect((await readPlayer())!.status).toBe("AWAKE");
    expect((await readPlayer())!.immunityUntil.getTime()).toBeGreaterThan(Date.now());
    expect((await readPlayer(raiderId))!.status).toBe("AWAKE");
    expect((await readPlayer(raiderId))!.battleId).toBeNull();
  });

  it("allows raiding after expiry and consumes the aggressor's own immunity", async () => {
    await patchPlayer({
      status: "AWAKE",
      battleId: null,
      immunityUntil: new Date(Date.now() + 10000),
    });
    const db = await getTestDatabase();
    await db
      .update(userData)
      .set({ immunityUntil: sql`NOW(3) - INTERVAL 1 SECOND` })
      .where(eq(userData.userId, raiderId));
    const attack = await initiateBattle(
      { client: db, userIds: [playerId], targetIds: [raiderId], sector: 100 },
      "COMBAT",
    );
    expect(attack).toMatchObject({ success: true });
    expect((await readPlayer())!.immunityUntil.getTime()).toBeLessThanOrEqual(
      Date.now(),
    );
    expect((await readPlayer())!.immunityUntil.getTime()).toBeGreaterThan(
      at.getTime() - 1000,
    );
  });

  it("keeps compact completion patches while recovery is on cooldown", async () => {
    const db = await getTestDatabase();
    await patchPlayer({ status: "AWAKE", battleId: null, immunityUntil: new Date() });
    const started = await initiateBattle(
      { client: db, userIds: [playerId], targetIds: [aiId], sector: 100 },
      "ARENA",
    );
    expect(started).toMatchObject({ success: true });
    snapshot = (await fetchBattle(db, started.battleId!))!;
    snapshot.usersState.find((u) => u.isAi)!.curHealth = 0;
    result = calcBattleResult(snapshot, playerId, [])!;
    result.villagePrestige = 0;
    result.villageTokens = 0;
    result.anbuPoints = 0;
    result.clanPoints = 0;
    const deadline = (await readPlayer())!.immunityUntil;
    await updateUser(db, pusher, snapshot, result, playerId);
    expect(result.profileUpdate).toBeDefined();
    expect((await readPlayer())!.immunityUntil).toEqual(deadline);
  });

  it("reconciles conditional immunity through the canonical profile", async () => {
    result.villagePrestige = 0;
    result.villageTokens = 0;
    result.anbuPoints = 0;
    result.clanPoints = 0;
    await updateUser(await getTestDatabase(), pusher, snapshot, result, playerId);
    expect(result.profileUpdate).toBeUndefined();
    const canonical = await fetchUpdatedUser({
      client: await getTestDatabase(),
      userId: playerId,
      includeNotifications: false,
    });
    expect(canonical.user!.immunityUntil).toEqual((await readPlayer())!.immunityUntil);
    expect(canonical.user!.immunityUntil.getTime()).toBeGreaterThan(Date.now());
  });
});
