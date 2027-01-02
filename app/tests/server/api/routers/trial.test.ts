import { beforeEach, expect, it } from "bun:test";
import { eq } from "drizzle-orm";
import {
  actionLog,
  battle,
  trial,
  trialClearReceipt,
  userData,
  userTrialProgress,
} from "@/drizzle/schema";
import { trialRouter } from "@/server/api/routers/trial";
import { ObjectiveReward } from "@/validators/rewards";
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

const makeBossPayload = (aiId: string, isFinalBoss: boolean, money = 250) => ({
  aiId,
  isFinalBoss,
  levelRewards: Array.from({ length: 10 }, () =>
    ObjectiveReward.parse({ reward_money: money }),
  ),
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
          makeBossPayload(bossIds[0], false, 500),
          makeBossPayload(bossIds[1], false, 500),
          makeBossPayload(bossIds[2], true, 1000),
        ],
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
    // 500 (boss 0 lv 1) + 1000 (boss 2 lv 10) + 5000 (completion) = 6500
    expect(updatedPlayer?.money).toBe(6500);

    // Leaderboard orders fastest final-boss clear first.
    const board = await playerCaller.getLeaderboard({ trialId });
    expect(board.map((row) => row.userId)).toEqual([rivalId, playerId]);
    expect(board[0]?.bestFinalBossMs).toBe(18_500);
  });
});
