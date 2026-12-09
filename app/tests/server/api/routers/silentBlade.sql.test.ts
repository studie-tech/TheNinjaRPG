import { afterEach, beforeEach, expect, it, setSystemTime, vi } from "bun:test";
import { eq } from "drizzle-orm";
import { VILLAGE_SYNDICATE_ID } from "@/drizzle/constants";
import {
  quest,
  questHistory,
  silentBladeClaimReceipt,
  silentBladeProgress,
  userData,
  village,
} from "@/drizzle/schema";
import { env } from "@/env/server.mjs";
import { encodeSbActions } from "@/libs/silentBlade/actionLog";
import {
  SB_TRAINING,
  SB_TRAINING_INFO,
  SB_VILLAGE_POINTS,
  sbElusiveBounty,
  sbNoTraining,
} from "@/libs/silentBlade/content";
import type { SbLevelRef } from "@/libs/silentBlade/level";
import { SB_SIM_VERSION } from "@/libs/silentBlade/sim";
import { silentBladeRouter } from "@/server/api/routers/silentBlade";
import { getUtcDayKey, getUtcWeekKey } from "@/utils/time";
import { type QuestTrackerType, WinSilentBlade } from "@/validators/objectives";
import { ObjectiveReward } from "@/validators/rewards";
import { playSbBot } from "../../../libs/silentBlade/bot";
import {
  insertQuestHistory,
  insertQuests,
  insertUsers,
} from "../../../setup/factories";
import { stubRateLimitTransport } from "../../../setup/rateLimit";
import {
  callerFor,
  describeWithDatabase,
  getTestDatabase,
  resetTables,
} from "../../../setup/testDatabase";

const userId = "sb-infiltrator";
const spot = { sector: 12, longitude: 4, latitude: 6 };
const request = { questId: "sb-quest", objectiveId: "sb-goal" };
const first: SbLevelRef = { kind: "contract", region: "horizon", index: 0 };

type Caller = ReturnType<typeof silentBladeRouter.createCaller>;

/** Play a started contract with the test bot, quitting at once when asked, and claim it. */
const playAndClaim = async (
  api: Caller,
  started: Awaited<ReturnType<Caller["startRun"]>>,
  quit = false,
) => {
  if (!started.token || !started.level) throw new Error("Contract did not start");
  const run = playSbBot(started.level, {
    training: { ...sbNoTraining(), ...started.training },
    maxSeconds: quit ? 0 : 240,
  });
  vi.spyOn(Date, "now").mockReturnValue(Date.now() + run.state.tick * 50 + 60_000);
  return {
    run,
    claim: () =>
      api.claimRun({
        token: started.token ?? "",
        actions: encodeSbActions(run.log),
        endTick: run.state.tick,
        simVersion: SB_SIM_VERSION,
      }),
  };
};

const progressRow = async () => {
  const database = await getTestDatabase();
  const [row] = await database
    .select({
      marks: silentBladeProgress.marks,
      contracts: silentBladeProgress.contracts,
      elusiveTally: silentBladeProgress.elusiveTally,
      activeRun: silentBladeProgress.activeRun,
    })
    .from(silentBladeProgress)
    .where(eq(silentBladeProgress.userId, userId));
  return row;
};

describeWithDatabase("silent blade contracts", () => {
  const configured = env.SILENT_BLADE_CLAIMS_ENABLED;
  beforeEach(async () => {
    env.SILENT_BLADE_CLAIMS_ENABLED = "true";
    await resetTables(
      silentBladeClaimReceipt,
      silentBladeProgress,
      questHistory,
      quest,
      userData,
      village,
    );
    await insertUsers([
      {
        userId,
        username: userId,
        status: "AWAKE",
        level: 20,
        sector: 3,
        longitude: 1,
        latitude: 1,
      },
    ]);
    stubRateLimitTransport();
  });
  afterEach(() => {
    Object.assign(env, { SILENT_BLADE_CLAIMS_ENABLED: configured });
    vi.restoreAllMocks();
    setSystemTime();
  });

  it("pays a cleared contract once and opens the next", async () => {
    const api = await callerFor(silentBladeRouter, userId);
    const locked = await api.startRun({
      level: { kind: "contract", region: "horizon", index: 1 },
    });
    expect(locked.success).toBe(false);
    const started = await api.startRun({ level: first });
    const { run, claim } = await playAndClaim(api, started);
    expect(run.state.won).toBe(true);
    const paid = await claim();
    expect(paid.success).toBe(true);
    expect(paid.marksEarned).toBeGreaterThan(0);
    expect(paid.record?.stars).toContain("cleared");
    expect(await progressRow()).toMatchObject({
      marks: paid.marksEarned,
      activeRun: null,
    });
    expect(await claim()).toMatchObject({ success: false, alreadyClaimed: true });
    expect(
      (await api.startRun({ level: { kind: "contract", region: "horizon", index: 1 } }))
        .success,
    ).toBe(true);
  });

  it("pays nothing for a contract given up, and retires it", async () => {
    const api = await callerFor(silentBladeRouter, userId);
    const started = await api.startRun({ level: first });
    const { run, claim } = await playAndClaim(api, started, true);
    expect(run.state.won).toBe(false);
    expect(await claim()).toMatchObject({ success: true, marksEarned: 0 });
    expect(await progressRow()).toMatchObject({
      marks: 0,
      contracts: {},
      activeRun: null,
    });
  });

  it("delivers the daily report once a day and ranks the daily clear", async () => {
    const api = await callerFor(silentBladeRouter, userId);
    const day = getUtcDayKey();
    expect(
      (await api.startRun({ level: { kind: "daily", day: "2020-01-01" } })).success,
    ).toBe(false);
    const daily: SbLevelRef = { kind: "daily", day };
    const firstRun = await playAndClaim(api, await api.startRun({ level: daily }));
    expect(firstRun.run.state.won).toBe(true);
    const paid = await firstRun.claim();
    expect(paid.dailyReward).toMatchObject({ prestige: 150, villageTokens: 200 });
    expect(paid.userPatch).toMatchObject({ silentBladeDutyAt: expect.any(Date) });
    const again = await playAndClaim(api, await api.startRun({ level: daily }));
    expect((await again.claim()).dailyReward).toBeUndefined();
    const board = await api.getLeaderboard({ level: daily, limit: 10 });
    expect(board).toHaveLength(1);
    expect(board[0]?.user.username).toBe(userId);
  });

  it("plays a quest's contract only at its position and completes the objective", async () => {
    await insertQuests([
      {
        id: "sb-quest",
        questType: "mission",
        content: {
          objectives: [
            WinSilentBlade.parse({
              id: "sb-goal",
              task: "win_silent_blade",
              ...spot,
              region: "horizon",
              contract: 3,
              ghost: true,
            }),
          ],
          reward: ObjectiveReward.parse({}),
          sceneBackground: "",
          sceneCharacters: [],
        },
      },
    ]);
    await insertQuestHistory([{ userId, questId: "sb-quest", questType: "mission" }]);
    const api = await callerFor(silentBladeRouter, userId);
    const away = await api.startRun({ level: first, challenge: request });
    expect(away.success).toBe(false);
    expect(away.message).toContain("sector 12");
    const database = await getTestDatabase();
    await database.update(userData).set(spot).where(eq(userData.userId, userId));
    // The objective decides the contract, even one not open yet.
    const started = await api.startRun({ level: first, challenge: request });
    expect(started.level).toEqual({ kind: "contract", region: "horizon", index: 2 });
    const givenUp = await playAndClaim(api, started, true);
    expect((await givenUp.claim()).message).toStartWith("The contract failed.");
    const { run, claim } = await playAndClaim(
      api,
      await api.startRun({ level: first, challenge: request }),
    );
    expect(run.state.won).toBe(true);
    const result = await claim();
    expect(result).toMatchObject({ success: true, marksEarned: 0 });
    const [row] = await database
      .select({ questData: userData.questData })
      .from(userData)
      .where(eq(userData.userId, userId));
    const goal = (row?.questData as QuestTrackerType[] | null)
      ?.find((tracker) => tracker.id === "sb-quest")
      ?.goals.find((entry) => entry.id === "sb-goal");
    expect(goal?.done).toBe(true);
    expect(await progressRow()).toMatchObject({ marks: 0, contracts: {} });
  });

  it("opens a region's heat levels only after its captain, one after another", async () => {
    const api = await callerFor(silentBladeRouter, userId);
    const heat: SbLevelRef = { kind: "heat", region: "horizon", heat: 1 };
    expect((await api.startRun({ level: heat })).success).toBe(false);
    const database = await getTestDatabase();
    await database.insert(silentBladeProgress).values({
      userId,
      training: {},
      contracts: { "horizon-7": { stars: ["cleared"], seconds: 30 } },
    });
    const started = await api.startRun({ level: heat });
    expect(started.success).toBe(true);
    expect(
      (await api.startRun({ level: { kind: "heat", region: "horizon", heat: 2 } }))
        .success,
    ).toBe(false);
    const { run, claim } = await playAndClaim(api, started);
    expect(run.state.won).toBe(true);
    const paid = await claim();
    expect(paid.marksEarned).toBeGreaterThan(0);
    expect(
      (await api.startRun({ level: { kind: "heat", region: "horizon", heat: 2 } }))
        .success,
    ).toBe(true);
  });

  it("takes the week's elusive contract once, pays its bounty and scores for the village", async () => {
    // A Monday whose elusive camp the planning bot clears with every technique.
    setSystemTime(new Date("2026-11-30T12:00:00.000Z"));
    const database = await getTestDatabase();
    await database.insert(village).values([
      { id: "v-akasumi", name: "Akasumi", sector: 1, kageId: "k", joinable: true },
      { id: "v-horizon", name: "Horizon", sector: 2, kageId: "k", joinable: false },
      {
        id: VILLAGE_SYNDICATE_ID,
        name: "Syndicate",
        sector: 3,
        kageId: "k",
        joinable: false,
      },
    ]);
    await database
      .update(userData)
      .set({ villageId: "v-akasumi", money: 0 })
      .where(eq(userData.userId, userId));
    const mastered = sbNoTraining();
    for (const id of SB_TRAINING) mastered[id] = SB_TRAINING_INFO[id].max;
    await database
      .insert(silentBladeProgress)
      .values({ userId, training: mastered, contracts: {} });
    const api = await callerFor(silentBladeRouter, userId);
    const week = getUtcWeekKey();
    expect(week).toBe("2026-11-30");
    expect(
      (await api.startRun({ level: { kind: "elusive", week: "2026-11-23" } })).success,
    ).toBe(false);
    const elusive: SbLevelRef = { kind: "elusive", week };
    // While claims are paused the start is refused without spending the attempt.
    env.SILENT_BLADE_CLAIMS_ENABLED = "false";
    expect((await api.startRun({ level: elusive })).success).toBe(false);
    env.SILENT_BLADE_CLAIMS_ENABLED = "true";
    const started = await api.startRun({ level: elusive });
    expect(started.userPatch).toMatchObject({ silentBladeElusiveAt: expect.any(Date) });
    // The week's one attempt is spent, and the started run stays the claimable one.
    const again = await api.startRun({ level: elusive });
    expect(again).toMatchObject({ success: false });
    const { run, claim } = await playAndClaim(api, started);
    expect(run.state.won).toBe(true);
    const paid = await claim();
    const bounty = sbElusiveBounty(20);
    expect(paid.bounty).toEqual(bounty);
    expect(paid.userDelta).toMatchObject({
      money: bounty.ryo,
      village: { id: "v-akasumi", tokens: bounty.villageTokens },
    });
    expect(await progressRow()).toMatchObject({ elusiveTally: 1, activeRun: null });
    const [user] = await database
      .select({ money: userData.money })
      .from(userData)
      .where(eq(userData.userId, userId));
    expect(user?.money).toBe(bounty.ryo);
    const [home] = await database
      .select({ tokens: village.tokens })
      .from(village)
      .where(eq(village.id, "v-akasumi"));
    expect(home?.tokens).toBe(bounty.villageTokens);
    expect(await api.getLeaderboard({ level: elusive, limit: 10 })).toHaveLength(1);
    const { villages: standings, previous } = await api.getVillageStandings({ week });
    expect(previous).toBeNull();
    expect(standings.map((entry) => entry.id)).toEqual([
      "v-akasumi",
      VILLAGE_SYNDICATE_ID,
    ]);
    expect(standings[0]).toMatchObject({
      points: (paid.record?.stars.length ?? 0) * SB_VILLAGE_POINTS.elusive,
      agents: 1,
    });
    expect(standings[1]).toMatchObject({ points: 0, agents: 0 });
  });

  it("ends minigame protection on a claim and on the sim-version refusal", async () => {
    const api = await callerFor(silentBladeRouter, userId);
    const database = await getTestDatabase();
    const protect = () =>
      database
        .update(userData)
        .set({ status: "MINIGAME", minigameSeenAt: new Date() })
        .where(eq(userData.userId, userId));
    const status = async () =>
      (
        await database
          .select({ status: userData.status })
          .from(userData)
          .where(eq(userData.userId, userId))
      )[0]?.status;
    const started = await api.startRun({ level: first });
    const { claim } = await playAndClaim(api, started);
    await protect();
    expect(await claim()).toMatchObject({
      success: true,
      userPatch: { status: "AWAKE" },
    });
    expect(await status()).toBe("AWAKE");
    const next = await api.startRun({ level: first });
    await protect();
    const stale = {
      token: next.token ?? "",
      actions: "",
      endTick: 0,
      simVersion: SB_SIM_VERSION - 1,
    };
    expect(await api.claimRun({ ...stale, token: `${stale.token}x` })).toMatchObject({
      permanent: true,
    });
    expect(await status()).toBe("MINIGAME");
    expect(await api.claimRun(stale)).toMatchObject({
      permanent: true,
      reloadRequired: true,
      userPatch: { status: "AWAKE" },
    });
    expect(await status()).toBe("AWAKE");
  });
});
