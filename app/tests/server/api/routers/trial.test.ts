import { beforeEach, expect, it } from "bun:test";
import { and, eq } from "drizzle-orm";
import {
  actionLog,
  battle,
  trial,
  trialClearReceipt,
  userData,
  userTrialProgress,
} from "@/drizzle/schema";
import { trialLevelKey } from "@/libs/trial";
import { upsertTrialVictoryProgress } from "@/queries/trial";
import { trialRouter } from "@/server/api/routers/trial";
import { ObjectiveReward } from "@/validators/rewards";
import { emptyTrialLeaderboardRewards } from "@/validators/trial";
import { insertUsers } from "../../../setup/factories";
import {
  callerFor,
  describeWithDatabase,
  getTestDatabase,
  resetTables,
} from "../../../setup/testDatabase";

const staffId = "trial-staff";
const playerId = "trial-player";
const rivalId = "trial-rival";
const bossIds = ["trial-ai-1", "trial-ai-2", "trial-ai-final"] as const;

const makeBossPayload = (aiId: string, isFinalBoss: boolean) => ({
  aiId,
  isFinalBoss,
});

describeWithDatabase("Trials router and progression", () => {
  beforeEach(async () => {
    await resetTables(
      actionLog,
      battle,
      trialClearReceipt,
      userTrialProgress,
      trial,
      userData,
    );
    await insertUsers([
      { userId: staffId, username: "TrialStaff", role: "CONTENT-ADMIN" },
      { userId: playerId, username: "TrialPlayer", role: "USER", money: 0 },
      { userId: rivalId, username: "TrialRival", role: "USER", money: 0 },
      { userId: bossIds[0], username: "Sub Boss One", isAi: true, level: 20 },
      { userId: bossIds[1], username: "Sub Boss Two", isAi: true, level: 30 },
      { userId: bossIds[2], username: "Main Boss", isAi: true, level: 50 },
    ]);
  });

  it("enforces editor permissions and single-ACTIVE Trial exclusivity", async () => {
    const playerCaller = await callerFor(trialRouter, playerId);
    const staffCaller = await callerFor(trialRouter, staffId);

    const denied = await playerCaller.create();
    expect(denied.success).toBe(false);

    const first = await staffCaller.create();
    expect(first.success).toBe(true);
    const second = await staffCaller.create();
    expect(second.success).toBe(true);

    const payload = {
      name: "First Trial",
      description: "First gauntlet",
      status: "ACTIVE" as const,
      statScalingPercent: 15,
      tagScalingPercent: 10,
      bosses: [
        makeBossPayload(bossIds[0], false),
        makeBossPayload(bossIds[1], false),
        makeBossPayload(bossIds[2], true),
      ],
      levelReward: ObjectiveReward.parse({ reward_money: 250 }),
      completionReward: ObjectiveReward.parse({ reward_money: 10_000 }),
    };

    const act1 = await staffCaller.update({ id: first.message, data: payload });
    expect(act1.success).toBe(true);

    const act2 = await staffCaller.update({
      id: second.message,
      data: { ...payload, name: "Second Trial" },
    });
    expect(act2.success).toBe(true);

    const db = await getTestDatabase();
    const rows = await db.query.trial.findMany();
    const row1 = rows.find((r) => r.id === first.message)!;
    const row2 = rows.find((r) => r.id === second.message)!;
    expect(row1.status).toBe("HISTORY");
    expect(row1.activeSlot).toBeNull();
    expect(row2.status).toBe("ACTIVE");
    expect(row2.activeSlot).toBe(1);

    const active = await playerCaller.getActive();
    expect(active?.trial.id).toBe(second.message);

    const history = await playerCaller.getHistory();
    expect(history.map((entry) => entry.trial.id)).toEqual([first.message]);
  });

  it("blocks hidden Trials and locked stages, and claims rewards atomically once", async () => {
    const staffCaller = await callerFor(trialRouter, staffId);
    const playerCaller = await callerFor(trialRouter, playerId);

    const created = await staffCaller.create();
    expect(created.success).toBe(true);
    const trialId = created.message;

    // Still HIDDEN -> player cannot start.
    const hiddenStart = await playerCaller.startBattle({
      trialId,
      bossIndex: 0,
      level: 1,
    });
    expect(hiddenStart.success).toBe(false);

    await staffCaller.update({
      id: trialId,
      data: {
        name: "Active Trial",
        description: "Test gauntlet",
        status: "ACTIVE",
        statScalingPercent: 20,
        tagScalingPercent: 10,
        bosses: [
          makeBossPayload(bossIds[0], false),
          makeBossPayload(bossIds[1], false),
          makeBossPayload(bossIds[2], true),
        ],
        levelReward: ObjectiveReward.parse({ reward_money: 500 }),
        completionReward: ObjectiveReward.parse({ reward_money: 5000 }),
      },
    });

    // Locked stage (level 2 before beating level 1) is rejected.
    const locked = await playerCaller.startBattle({
      trialId,
      bossIndex: 0,
      level: 2,
    });
    expect(locked.success).toBe(false);

    // Seed cleared progress for level 1 + completion and test concurrent claim idempotency.
    const db = await getTestDatabase();
    const now = new Date();
    await db.insert(userTrialProgress).values({
      trialId,
      userId: playerId,
      unlockedBossIndex: 2,
      unlockedLevel: 10,
      clearedLevels: ["0:1", "2:10"],
      claimedLevels: [],
      completedAt: now,
      completionRewardClaimed: false,
      bestFinalBossMs: 25_000,
      bestFinalBossAt: now,
      version: 1,
      updatedAt: now,
    });
    await db.insert(userTrialProgress).values({
      trialId,
      userId: rivalId,
      unlockedBossIndex: 2,
      unlockedLevel: 10,
      clearedLevels: ["2:10"],
      claimedLevels: [],
      completedAt: now,
      completionRewardClaimed: false,
      bestFinalBossMs: 18_500,
      bestFinalBossAt: now,
      version: 1,
      updatedAt: now,
    });

    const claims = await Promise.all([
      playerCaller.claimRewards({ trialId }),
      playerCaller.claimRewards({ trialId }),
    ]);
    expect(claims.filter((c) => c.success)).toHaveLength(1);

    const updatedPlayer = await db.query.userData.findFirst({
      where: eq(userData.userId, playerId),
    });
    // 500 * 2 (boss 0 lv 1 + boss 2 lv 10) + 5000 (completion) = 6000
    expect(updatedPlayer?.money).toBe(6000);

    // Leaderboard orders fastest final-boss clear first and reports playerRank.
    const board = await playerCaller.getLeaderboard({ trialId });
    expect(board.map((row) => row.userId)).toEqual([rivalId, playerId]);
    expect(board[0]?.bestFinalBossMs).toBe(18_500);
    const activeView = await playerCaller.getActive();
    expect(activeView?.playerRank).toBe(2);

    // Structural roster changes (adding/removing or reordering bosses) are rejected once progress exists.
    const structuralEdit = await staffCaller.update({
      id: trialId,
      data: {
        name: "Active Trial",
        description: "Test gauntlet",
        status: "ACTIVE",
        statScalingPercent: 20,
        tagScalingPercent: 10,
        bosses: [
          makeBossPayload(bossIds[0], false),
          makeBossPayload(bossIds[1], false),
          makeBossPayload(bossIds[0], false),
          makeBossPayload(bossIds[2], true),
        ],
        levelReward: ObjectiveReward.parse({ reward_money: 500 }),
        completionReward: ObjectiveReward.parse({ reward_money: 5000 }),
      },
    });
    expect(structuralEdit.success).toBe(false);

    const reorderEdit = await staffCaller.update({
      id: trialId,
      data: {
        name: "Active Trial",
        description: "Test gauntlet",
        status: "ACTIVE",
        statScalingPercent: 20,
        tagScalingPercent: 10,
        bosses: [
          makeBossPayload(bossIds[1], false),
          makeBossPayload(bossIds[0], false),
          makeBossPayload(bossIds[2], true),
        ],
        levelReward: ObjectiveReward.parse({ reward_money: 500 }),
        completionReward: ObjectiveReward.parse({ reward_money: 5000 }),
      },
    });
    expect(reorderEdit.success).toBe(false);
  });

  it("advances across boss 0 level 10 and updates fastest final-boss timestamp via upsertTrialVictoryProgress", async () => {
    const staffCaller = await callerFor(trialRouter, staffId);
    const created = await staffCaller.create();
    expect(created.success).toBe(true);
    const trialId = created.message;

    const db = await getTestDatabase();
    const t0 = new Date("2027-01-02T10:00:00.000Z");
    const t1 = new Date("2027-01-02T10:05:00.000Z");
    const t2 = new Date("2027-01-02T10:10:00.000Z");
    const t3 = new Date("2027-01-02T10:15:00.000Z");

    // Advance boss 0 through levels 1..10 via the upsert path.
    for (let lvl = 1; lvl <= 10; lvl++) {
      await upsertTrialVictoryProgress(db, {
        trialId,
        userId: playerId,
        bossIndex: 0,
        level: lvl,
        bossCount: 3,
        isFinalBoss: false,
        elapsedMs: 10_000,
        now: t0,
        levelKey: trialLevelKey(0, lvl),
      });
    }

    const afterBoss0 = await db.query.userTrialProgress.findFirst({
      where: and(
        eq(userTrialProgress.trialId, trialId),
        eq(userTrialProgress.userId, playerId),
      ),
    });
    expect(afterBoss0?.unlockedBossIndex).toBe(1);
    expect(afterBoss0?.unlockedLevel).toBe(1);
    expect(afterBoss0?.bestFinalBossMs).toBeNull();
    expect(afterBoss0?.bestFinalBossAt).toBeNull();

    // Advance boss 1 levels 1..10 and boss 2 levels 1..10.
    for (let lvl = 1; lvl <= 10; lvl++) {
      await upsertTrialVictoryProgress(db, {
        trialId,
        userId: playerId,
        bossIndex: 1,
        level: lvl,
        bossCount: 3,
        isFinalBoss: false,
        elapsedMs: 10_000,
        now: t0,
        levelKey: trialLevelKey(1, lvl),
      });
    }
    for (let lvl = 1; lvl <= 9; lvl++) {
      await upsertTrialVictoryProgress(db, {
        trialId,
        userId: playerId,
        bossIndex: 2,
        level: lvl,
        bossCount: 3,
        isFinalBoss: true,
        elapsedMs: 10_000,
        now: t0,
        levelKey: trialLevelKey(2, lvl),
      });
    }
    // First final-boss level 10 clear through the ON DUPLICATE KEY UPDATE path.
    await upsertTrialVictoryProgress(db, {
      trialId,
      userId: playerId,
      bossIndex: 2,
      level: 10,
      bossCount: 3,
      isFinalBoss: true,
      elapsedMs: 30_000,
      now: t1,
      levelKey: trialLevelKey(2, 10),
    });
    const firstClear = await db.query.userTrialProgress.findFirst({
      where: and(
        eq(userTrialProgress.trialId, trialId),
        eq(userTrialProgress.userId, playerId),
      ),
    });
    expect(firstClear?.bestFinalBossMs).toBe(30_000);
    expect(firstClear?.bestFinalBossAt).toEqual(t1);
    expect(firstClear?.completedAt).toEqual(t1);

    // Slower replay keeps previous best time & timestamp.
    await upsertTrialVictoryProgress(db, {
      trialId,
      userId: playerId,
      bossIndex: 2,
      level: 10,
      bossCount: 3,
      isFinalBoss: true,
      elapsedMs: 45_000,
      now: t2,
      levelKey: trialLevelKey(2, 10),
    });
    const afterSlower = await db.query.userTrialProgress.findFirst({
      where: and(
        eq(userTrialProgress.trialId, trialId),
        eq(userTrialProgress.userId, playerId),
      ),
    });
    expect(afterSlower?.bestFinalBossMs).toBe(30_000);
    expect(afterSlower?.bestFinalBossAt).toEqual(t1);

    // Faster replay updates both bestFinalBossMs and bestFinalBossAt.
    await upsertTrialVictoryProgress(db, {
      trialId,
      userId: playerId,
      bossIndex: 2,
      level: 10,
      bossCount: 3,
      isFinalBoss: true,
      elapsedMs: 19_500,
      now: t3,
      levelKey: trialLevelKey(2, 10),
    });
    const afterFaster = await db.query.userTrialProgress.findFirst({
      where: and(
        eq(userTrialProgress.trialId, trialId),
        eq(userTrialProgress.userId, playerId),
      ),
    });
    expect(afterFaster?.bestFinalBossMs).toBe(19_500);
    expect(afterFaster?.bestFinalBossAt).toEqual(t3);
  });

  it("pays rank-based leaderboard rewards only after endsAt and atomically once", async () => {
    const staffCaller = await callerFor(trialRouter, staffId);
    const playerCaller = await callerFor(trialRouter, playerId);
    const rivalCaller = await callerFor(trialRouter, rivalId);

    const created = await staffCaller.create();
    expect(created.success).toBe(true);
    const trialId = created.message;

    const lbRewards = emptyTrialLeaderboardRewards();
    lbRewards[0] = ObjectiveReward.parse({ reward_money: 20_000 });
    lbRewards[1] = ObjectiveReward.parse({ reward_money: 10_000 });

    const futureEnd = new Date(Date.now() + 3_600_000);
    await staffCaller.update({
      id: trialId,
      data: {
        name: "Timed Trial",
        description: "Leaderboard reward test",
        status: "ACTIVE",
        startsAt: new Date(Date.now() - 3_600_000),
        endsAt: futureEnd,
        statScalingPercent: 10,
        tagScalingPercent: 10,
        bosses: [
          makeBossPayload(bossIds[0], false),
          makeBossPayload(bossIds[1], false),
          makeBossPayload(bossIds[2], true),
        ],
        levelReward: ObjectiveReward.parse({ reward_money: 100 }),
        completionReward: ObjectiveReward.parse({ reward_money: 1000 }),
        leaderboardRewards: lbRewards,
      },
    });

    const db = await getTestDatabase();
    const now = new Date();
    await db.insert(userTrialProgress).values([
      {
        trialId,
        userId: rivalId,
        unlockedBossIndex: 2,
        unlockedLevel: 10,
        clearedLevels: ["2:10"],
        claimedLevels: ["2:10"],
        completedAt: now,
        completionRewardClaimed: true,
        bestFinalBossMs: 15_000,
        bestFinalBossAt: now,
        leaderboardRewardClaimed: false,
        version: 1,
        updatedAt: now,
      },
      {
        trialId,
        userId: playerId,
        unlockedBossIndex: 2,
        unlockedLevel: 10,
        clearedLevels: ["2:10"],
        claimedLevels: ["2:10"],
        completedAt: now,
        completionRewardClaimed: true,
        bestFinalBossMs: 25_000,
        bestFinalBossAt: now,
        leaderboardRewardClaimed: false,
        version: 1,
        updatedAt: now,
      },
    ]);

    // Before endsAt -> rejected.
    const earlyClaim = await rivalCaller.claimLeaderboardReward({ trialId });
    expect(earlyClaim.success).toBe(false);

    // Move endsAt into the past -> Rank #1 (rival) gets 20_000, Rank #2 (player) gets 10_000.
    await db
      .update(trial)
      .set({ endsAt: new Date(Date.now() - 1000) })
      .where(eq(trial.id, trialId));

    const rivalClaims = await Promise.all([
      rivalCaller.claimLeaderboardReward({ trialId }),
      rivalCaller.claimLeaderboardReward({ trialId }),
    ]);
    expect(rivalClaims.filter((c) => c.success)).toHaveLength(1);

    const playerClaim = await playerCaller.claimLeaderboardReward({ trialId });
    expect(playerClaim.success).toBe(true);

    const [rivalRow, playerRow] = await Promise.all([
      db.query.userData.findFirst({ where: eq(userData.userId, rivalId) }),
      db.query.userData.findFirst({ where: eq(userData.userId, playerId) }),
    ]);
    expect(rivalRow?.money).toBe(20_000);
    expect(playerRow?.money).toBe(10_000);
  });
});
