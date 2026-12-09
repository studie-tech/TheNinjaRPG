import { afterEach, beforeEach, describe, expect, it, vi } from "bun:test";
import { eq, sql } from "drizzle-orm";
import { MAP_WAKE_ISLAND_SECTOR } from "@/drizzle/constants";
import {
  chakraStormProgress,
  kessenMatch,
  questHistory,
  silentBladeProgress,
  userData,
  village,
  warCamp,
} from "@/drizzle/schema";
import { CS_STAGES } from "@/libs/chakraStorm/content";
import { CARD_ENGINE_VERSION } from "@/libs/kessen/rules";
import { Pusher } from "@/libs/pusher";
import { chakraStormRouter } from "@/server/api/routers/chakraStorm";
import { minigameRouter } from "@/server/api/routers/minigame";
import { silentBladeRouter } from "@/server/api/routers/silentBlade";
import { towerDefenseRouter } from "@/server/api/routers/towerDefense";
import { publishMinigameStatus } from "@/server/utils/minigame";
import { signRunToken } from "@/server/utils/runTokens";
import { withAfterTasks } from "../../../setup/after";
import { insertUsers } from "../../../setup/factories";
import { stubRateLimitTransport } from "../../../setup/rateLimit";
import {
  callerFor,
  describeWithDatabase,
  getTestDatabase,
  resetTables,
} from "../../../setup/testDatabase";

const userId = "mg-router";
const HOME = { villageId: "home", sector: 5 };

const row = async () => {
  const db = await getTestDatabase();
  const [found] = await db
    .select({
      status: userData.status,
      minigameSeenAt: userData.minigameSeenAt,
      updatedAt: userData.updatedAt,
    })
    .from(userData)
    .where(eq(userData.userId, userId));
  return found;
};

const set = async (values: Partial<typeof userData.$inferInsert>) =>
  (await getTestDatabase())
    .update(userData)
    .set(values)
    .where(eq(userData.userId, userId));

/** Backdate the stored presence by `seconds`. */
const ageBy = async (seconds: number) =>
  set({ minigameSeenAt: sql`NOW(3) - INTERVAL ${seconds} SECOND` as never });

/** A Tower Defense run started through its own router: its token is the session. */
const startTowerDefense = async () => {
  const started = await (await callerFor(towerDefenseRouter, userId)).startRun({
    startWave: 1,
  });
  if (!started.token) throw new Error(started.message);
  return { game: "towerDefense" as const, session: started.token };
};

/** A Kessen NPC match row of the caller on the current rules. */
const insertMatch = async (values: Partial<typeof kessenMatch.$inferInsert> = {}) => {
  const id = values.id ?? "mg-match";
  await (await getTestDatabase()).insert(kessenMatch).values({
    id,
    kind: "NPC",
    userId,
    status: "ACTIVE",
    version: 1,
    engineVersion: CARD_ENGINE_VERSION,
    seed: "seed",
    state: {},
    ...values,
  });
  return { game: "kessen" as const, session: id };
};

describeWithDatabase("minigame router", () => {
  let events: unknown[][] = [];
  beforeEach(async () => {
    await resetTables(
      userData,
      village,
      warCamp,
      questHistory,
      kessenMatch,
      chakraStormProgress,
      silentBladeProgress,
    );
    const db = await getTestDatabase();
    await db.insert(village).values([
      { id: "home", name: "Home", sector: 5, kageId: "k" },
      { id: "other", name: "Other", sector: 6, kageId: "k" },
    ]);
    await insertUsers([
      {
        userId,
        username: userId,
        status: "AWAKE",
        rank: "CHUNIN",
        level: 20,
        ...HOME,
      },
    ]);
    stubRateLimitTransport();
    events = [];
    vi.spyOn(Pusher.prototype, "trigger").mockImplementation(async (...args) => {
      events.push(args);
      return undefined as never;
    });
  });
  afterEach(() => vi.restoreAllMocks());

  const api = () => callerFor(minigameRouter, userId);

  describe("enter", () => {
    it("protects after each game's start and broadcasts it", async () => {
      const chakraStorm = await (await callerFor(chakraStormRouter, userId)).startRun({
        stage: CS_STAGES[0],
      });
      const silentBlade = await (await callerFor(silentBladeRouter, userId)).startRun({
        level: { kind: "contract", region: "horizon", index: 0 },
      });
      const sessions = [
        await startTowerDefense(),
        { game: "chakraStorm" as const, session: chakraStorm.token ?? "" },
        { game: "silentBlade" as const, session: silentBlade.token ?? "" },
        await insertMatch(),
      ];
      for (const session of sessions) {
        await set({ status: "AWAKE", minigameSeenAt: null });
        expect({
          game: session.game,
          ...(await (await api()).enter(session)),
        }).toMatchObject({
          game: session.game,
          protected: true,
          userPatch: { status: "MINIGAME" },
        });
        expect((await row())?.status).toBe("MINIGAME");
      }
      expect(events).toContainEqual([
        userId,
        "event",
        { type: "minigameStatus", originSocketId: undefined },
      ]);
      expect(events.some(([channel]) => channel === "5")).toBe(true);
    });

    it("refreshes a MINIGAME row for a replacing session", async () => {
      const first = await startTowerDefense();
      expect(await (await api()).enter(first)).toMatchObject({ protected: true });
      await ageBy(300);
      const second = await startTowerDefense();
      expect(await (await api()).enter(second)).toMatchObject({ protected: true });
      const seen = (await row())?.minigameSeenAt?.getTime() ?? 0;
      expect(Date.now() - seen).toBeLessThan(60_000);
      // The replaced run's session is no longer active.
      expect(await (await api()).enter(first)).toMatchObject({
        protected: false,
        ended: true,
      });
    });

    it("gives each failing eligibility condition as the reason", async () => {
      const session = await startTowerDefense();
      const db = await getTestDatabase();
      const cases: [string, () => Promise<unknown>, () => Promise<unknown>][] = [
        ["notBanned", () => set({ isBanned: true }), () => set({ isBanned: false })],
        ["notInBattle", () => set({ battleId: "b" }), () => set({ battleId: null })],
        [
          "notInIsolatedPyramid",
          () =>
            db.insert(questHistory).values({
              id: "qh",
              userId,
              questId: "q",
              questType: "battlepyramid",
              isolated: true,
            }),
          () => db.delete(questHistory),
        ],
        ["sleepLocation", () => set({ sector: 6 }), () => set({ sector: 5 })],
        [
          "noWarCamp",
          () =>
            db.insert(warCamp).values({
              id: "camp",
              warId: "w",
              sector: 5,
              guardianId: "g",
              startsAt: new Date(),
              endsAt: new Date(Date.now() + 3_600_000),
            }),
          () => db.delete(warCamp),
        ],
        [
          "noWarMission",
          () => set({ warMission: { id: "m" } as never }),
          () => set({ warMission: null }),
        ],
        [
          "notAggressor",
          () => set({ warParticipantUntil: new Date(Date.now() + 60_000) }),
          () => set({ warParticipantUntil: new Date(0) }),
        ],
        ["attackableRank", () => set({ rank: "GENIN" }), () => set({ rank: "CHUNIN" })],
      ];
      for (const [reason, apply, undo] of cases) {
        await apply();
        const answer = await (await api()).enter(session);
        // The isolation middleware refuses every outside activity first; the SQL condition
        // backs it for writes that bypass it.
        expect({ reason, ...answer }).toMatchObject(
          reason === "notInIsolatedPyramid"
            ? { reason, success: false }
            : { reason, protected: false },
        );
        expect((await row())?.status).toBe("AWAKE");
        await undo();
      }
      expect(await (await api()).enter(session)).toMatchObject({ protected: true });
    });

    it("explains the answer in its message", async () => {
      const session = await startTowerDefense();
      await set({ sector: 6 });
      expect(await (await api()).enter(session)).toMatchObject({
        message: "Not protected here: only where you could sleep, or on Wake Island.",
      });
      await set({ sector: 5 });
      expect(await (await api()).enter(session)).toMatchObject({
        message: "Protected from attacks.",
      });
      expect(
        await (await api()).enter({ game: "kessen", session: "missing-match" }),
      ).toMatchObject({ message: "This game session ended." });
    });

    it("protects on Wake Island, where nobody can sleep", async () => {
      const session = await startTowerDefense();
      await set({ sector: MAP_WAKE_ISLAND_SECTOR });
      expect(await (await api()).enter(session)).toMatchObject({ protected: true });
    });

    it("gives another status as its reason", async () => {
      const session = await startTowerDefense();
      for (const status of [
        "ASLEEP",
        "HOSPITALIZED",
        "TRAVEL",
        "QUEUED",
        "BATTLE",
      ] as const) {
        await set({ status });
        expect({ status, ...(await (await api()).enter(session)) }).toMatchObject({
          status,
          protected: false,
          reason: status,
          userPatch: { status },
        });
      }
    });

    it("ends for an inactive session or another player's token", async () => {
      const foreign = signRunToken({
        v: 1,
        userId: "someone-else",
        nonce: "n",
        seed: "s",
        startWave: 1,
        bestWave: 0,
        level: 1,
        dojo: {},
        issuedAt: Date.now(),
      });
      for (const session of [
        { game: "towerDefense" as const, session: foreign },
        { game: "towerDefense" as const, session: "not-a-token" },
        { game: "kessen" as const, session: "missing-match" },
        await insertMatch({ id: "old-rules", engineVersion: CARD_ENGINE_VERSION - 1 }),
      ])
        expect(await (await api()).enter(session)).toMatchObject({
          protected: false,
          ended: true,
        });
      expect((await row())?.status).toBe("AWAKE");
    });
  });

  describe("seen", () => {
    it("refreshes a live, eligible presence without touching updatedAt", async () => {
      const session = await startTowerDefense();
      await (await api()).enter(session);
      await ageBy(120);
      const before = await row();
      expect(await (await api()).seen(session)).toMatchObject({ protected: true });
      const after = await row();
      expect(after?.minigameSeenAt?.getTime()).toBeGreaterThan(
        before?.minigameSeenAt?.getTime() ?? 0,
      );
      expect(after?.updatedAt).toEqual(before?.updatedAt);
    });

    it("demotes a lapsed presence to paused, never reviving it", async () => {
      const session = await startTowerDefense();
      await (await api()).enter(session);
      await ageBy(10 * 60);
      events = [];
      expect(await (await api()).seen(session)).toEqual({
        success: false,
        message: "Protection paused.",
        protected: false,
        userPatch: { status: "AWAKE" },
      });
      expect((await row())?.status).toBe("AWAKE");
      expect(
        events.some(
          ([, , data]) => (data as { type?: string }).type === "minigameStatus",
        ),
      ).toBe(true);
    });

    it("demotes an ineligible player with the reason", async () => {
      const session = await startTowerDefense();
      await (await api()).enter(session);
      await set({ sector: 6 });
      expect(await (await api()).seen(session)).toMatchObject({
        protected: false,
        reason: "sleepLocation",
        userPatch: { status: "AWAKE" },
      });
      expect((await row())?.status).toBe("AWAKE");
    });

    it("leaves a fresh session's protection to a stale tab", async () => {
      const stale = await startTowerDefense();
      const fresh = await startTowerDefense();
      await (await api()).enter(fresh);
      await set({ sector: 6 });
      expect(await (await api()).seen(stale)).toMatchObject({
        protected: false,
        ended: true,
      });
      expect((await row())?.status).toBe("MINIGAME");
    });

    it("answers protected when a concurrent enter won the race", async () => {
      const session = await startTowerDefense();
      await (await api()).enter(session);
      // The stamp's first statement finds nothing to refresh only when another request
      // changed the row in between; a fresh MINIGAME row with an active session is protected.
      await ageBy(10 * 60);
      await (await api()).enter(session);
      expect(await (await api()).seen(session)).toMatchObject({ protected: true });
    });

    it("never turns an awake player into MINIGAME", async () => {
      const session = await startTowerDefense();
      expect(await (await api()).seen(session)).toMatchObject({
        protected: false,
        userPatch: { status: "AWAKE" },
      });
      expect((await row())?.status).toBe("AWAKE");
    });
  });

  it("leave writes the leave time, broadcasts and tells the other tabs", async () => {
    const session = await startTowerDefense();
    await (await api()).enter(session);
    await ageBy(30);
    events = [];
    expect(await (await api()).leave({ originSocketId: "socket-1" })).toMatchObject({
      success: true,
      message: "You left the minigame.",
      protected: false,
      userPatch: { status: "AWAKE" },
    });
    const left = await row();
    expect(left?.status).toBe("AWAKE");
    expect(Date.now() - (left?.minigameSeenAt?.getTime() ?? 0)).toBeLessThan(10_000);
    expect(events).toContainEqual([
      userId,
      "event",
      { type: "minigameStatus", originSocketId: "socket-1" },
    ]);
    expect(
      events.some(
        ([channel, , data]) =>
          channel === "5" && (data as { status?: string }).status === "AWAKE",
      ),
    ).toBe(true);
    // A second leave changes nothing, and answers the real status so a stale page catches up.
    events = [];
    expect(await (await api()).leave()).toMatchObject({
      success: false,
      message: "",
      userPatch: { status: "AWAKE" },
    });
    expect(events).toEqual([]);
    await set({ status: "ASLEEP" });
    expect(await (await api()).leave()).toMatchObject({
      userPatch: { status: "ASLEEP" },
    });
  });

  it("broadcasts the row's status as it stands after the write", async () => {
    await set({ status: "BATTLE" });
    await withAfterTasks({
      run: async () =>
        publishMinigameStatus(await getTestDatabase(), userId, "socket-9"),
    }).run();
    expect(events).toContainEqual([
      userId,
      "event",
      { type: "minigameStatus", originSocketId: "socket-9" },
    ]);
    expect(
      events.some(
        ([channel, , data]) =>
          channel === "5" && (data as { status?: string }).status === "BATTLE",
      ),
    ).toBe(true);
  });
});
