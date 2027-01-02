import { describe, expect, it } from "bun:test";
import { MySqlDialect } from "drizzle-orm/mysql-core";
import {
  AutoCombatBattleTypes,
  BossFightBattleTypes,
  ManualStartBattleTypes,
  NO_AUTO_COMBAT_BATTLE_TYPES,
  NO_REWARD_BATTLE_TYPES,
} from "@/drizzle/constants";
import { ARENA_MODES, arenaModeFromHash } from "@/libs/battleArena";
import { fitsBattleUsage } from "@/libs/combat/participants";
import {
  applyTrialVictoryProgress,
  formatTrialDuration,
  getNextTrialStage,
  getTrialScalingMultiplier,
  getUnclaimedTrialRewards,
  isTrialEnded,
  isTrialNotStarted,
  isTrialStageUnlocked,
  scaleTrialAiStats,
  scaleTrialAiTags,
  trialLevelKey,
} from "@/libs/trial";
import { upsertTrialVictoryProgress } from "@/queries/trial";
import { canTestAnyTrialStage } from "@/utils/permissions";
import { DamageTag, IncreaseStatTag } from "@/validators/combat";
import { ObjectiveReward } from "@/validators/rewards";
import {
  emptyTrialLeaderboardRewards,
  emptyTrialReward,
  TrialValidator,
} from "@/validators/trial";

const makeBoss = (aiId: string, isFinalBoss: boolean) => ({
  aiId,
  isFinalBoss,
});

describe("Trials scaling, progression, rewards, and validation", () => {
  it("computes cumulative scaling with level 1 unscaled", () => {
    expect(getTrialScalingMultiplier(1, 25)).toBe(1);
    expect(getTrialScalingMultiplier(2, 25)).toBe(1.25);
    expect(getTrialScalingMultiplier(5, 25)).toBe(2);
    expect(getTrialScalingMultiplier(10, 25)).toBe(3.25);
    expect(getTrialScalingMultiplier(10, 0)).toBe(1);
  });

  it("scales AI base pools and stats cumulatively above level 1", () => {
    const ai = {
      maxHealth: 1000,
      curHealth: 1000,
      maxChakra: 500,
      curChakra: 500,
      maxStamina: 500,
      curStamina: 500,
      offence: 200,
      defence: 300,
      strength: 100,
      intelligence: 80,
      willpower: 90,
      speed: 70,
      username: "Boss",
    };
    expect(scaleTrialAiStats(ai, 1, 20)).toBe(ai);

    const lvl5 = scaleTrialAiStats(ai, 5, 25); // 1 + 0.25 * 4 = 2.0
    expect(lvl5.maxHealth).toBe(2000);
    expect(lvl5.curHealth).toBe(2000);
    expect(lvl5.maxChakra).toBe(1000);
    expect(lvl5.offence).toBe(400);
    expect(lvl5.defence).toBe(600);
    expect(lvl5.strength).toBe(200);
    expect(lvl5.intelligence).toBe(160);
    expect(lvl5.willpower).toBe(180);
    expect(lvl5.speed).toBe(140);
    expect(lvl5.username).toBe("Boss");
  });

  it("emits upsertTrialVictoryProgress assignments in safe MySQL evaluation order", () => {
    let capturedSql = "";
    const fakeClient = {
      execute: (query: Parameters<MySqlDialect["sqlToQuery"]>[0]) => {
        capturedSql = new MySqlDialect().sqlToQuery(query).sql;
        return Promise.resolve({ rowsAffected: 1 });
      },
    };
    void upsertTrialVictoryProgress(fakeClient as never, {
      trialId: "t1",
      userId: "u1",
      bossIndex: 0,
      level: 10,
      bossCount: 3,
      isFinalBoss: false,
      elapsedMs: 12_000,
      now: new Date("2027-01-02T00:00:00Z"),
      levelKey: "0:10",
    });
    const updateClause = capturedSql.split("ON DUPLICATE KEY UPDATE")[1] ?? "";
    expect(updateClause.indexOf("`unlockedLevel` =")).toBeGreaterThan(-1);
    expect(updateClause.indexOf("`unlockedBossIndex` =")).toBeGreaterThan(
      updateClause.indexOf("`unlockedLevel` ="),
    );
    expect(updateClause.indexOf("`bestFinalBossAt` =")).toBeGreaterThan(-1);
    expect(updateClause.indexOf("`bestFinalBossMs` =")).toBeGreaterThan(
      updateClause.indexOf("`bestFinalBossAt` ="),
    );
  });

  it("scales attached AI tag magnitudes while preserving non-magnitude fields", () => {
    const tags = [
      IncreaseStatTag.parse({
        power: 20,
        powerPerLevel: 0.5,
        rounds: 3,
        statTypes: ["Ninjutsu"],
      }),
      DamageTag.parse({
        power: 50,
        powerPerLevel: 0,
      }),
    ];
    const lvl1 = scaleTrialAiTags(tags, 1, 50);
    expect(lvl1[0]?.power).toBe(20);
    expect(lvl1[1]?.power).toBe(50);

    const lvl3 = scaleTrialAiTags(tags, 3, 25); // 1 + 0.25 * 2 = 1.5
    expect(lvl3[0]?.power).toBe(30);
    expect(lvl3[0]?.powerPerLevel).toBe(0.75);
    expect(lvl3[0]?.rounds).toBe(3);
    expect(lvl3[1]?.power).toBe(75);
  });

  it("enforces sequential level 1-10 unlock progression across bosses", () => {
    expect(isTrialStageUnlocked(null, 0, 1, 3)).toBe(true);
    expect(isTrialStageUnlocked(null, 0, 2, 3)).toBe(false);
    expect(isTrialStageUnlocked(null, 1, 1, 3)).toBe(false);

    const atBoss1Lvl4 = {
      unlockedBossIndex: 1,
      unlockedLevel: 4,
      completedAt: null,
    };
    expect(isTrialStageUnlocked(atBoss1Lvl4, 0, 10, 3)).toBe(true);
    expect(isTrialStageUnlocked(atBoss1Lvl4, 1, 4, 3)).toBe(true);
    expect(isTrialStageUnlocked(atBoss1Lvl4, 1, 5, 3)).toBe(false);
    expect(isTrialStageUnlocked(atBoss1Lvl4, 2, 1, 3)).toBe(false);

    const completed = {
      unlockedBossIndex: 2,
      unlockedLevel: 10,
      completedAt: new Date(),
    };
    expect(isTrialStageUnlocked(completed, 2, 10, 3)).toBe(true);
    expect(isTrialStageUnlocked(completed, 0, 1, 3)).toBe(true);
  });

  it("advances progress and records fastest final-boss clear only for final boss level 10", () => {
    const t1 = new Date("2027-01-02T10:00:00.000Z");
    let progress = applyTrialVictoryProgress(null, 0, 1, 3, false, 15_000, t1);
    expect(progress.unlockedBossIndex).toBe(0);
    expect(progress.unlockedLevel).toBe(2);
    expect(progress.clearedLevels).toEqual([trialLevelKey(0, 1)]);
    expect(progress.bestFinalBossMs).toBeNull();
    expect(progress.completedAt).toBeNull();

    // Advance from boss 0 level 10 to boss 1 level 1.
    progress = applyTrialVictoryProgress(
      { ...progress, unlockedBossIndex: 0, unlockedLevel: 10 },
      0,
      10,
      3,
      false,
      20_000,
      t1,
    );
    expect(progress.unlockedBossIndex).toBe(1);
    expect(progress.unlockedLevel).toBe(1);
    expect(progress.bestFinalBossMs).toBeNull();

    // Final boss level 10 records completion and fastest time.
    const t2 = new Date("2027-01-02T10:05:00.000Z");
    progress = applyTrialVictoryProgress(
      { ...progress, unlockedBossIndex: 2, unlockedLevel: 10 },
      2,
      10,
      3,
      true,
      42_500,
      t2,
    );
    expect(progress.completedAt).toEqual(t2);
    expect(progress.bestFinalBossMs).toBe(42_500);
    expect(progress.bestFinalBossAt).toEqual(t2);

    // Slower replay keeps the faster clear.
    const t3 = new Date("2027-01-02T10:10:00.000Z");
    progress = applyTrialVictoryProgress(progress, 2, 10, 3, true, 50_000, t3);
    expect(progress.bestFinalBossMs).toBe(42_500);
    expect(progress.bestFinalBossAt).toEqual(t2);

    // Faster replay updates bestFinalBossMs and bestFinalBossAt.
    const t4 = new Date("2027-01-02T10:15:00.000Z");
    progress = applyTrialVictoryProgress(progress, 2, 10, 3, true, 31_200, t4);
    expect(progress.bestFinalBossMs).toBe(31_200);
    expect(progress.bestFinalBossAt).toEqual(t4);
  });

  it("collects only unclaimed level rewards and once-per-character completion reward", () => {
    const levelReward = ObjectiveReward.parse({ reward_money: 250 });
    const completionReward = ObjectiveReward.parse({ reward_money: 5000 });
    const progress = {
      clearedLevels: ["0:1", "0:2", "2:10"],
      claimedLevels: ["0:1"],
      completedAt: new Date(),
      completionRewardClaimed: false,
    };
    const unclaimed = getUnclaimedTrialRewards(progress, levelReward, completionReward);
    expect(unclaimed.unclaimedLevelKeys).toEqual(["0:2", "2:10"]);
    expect(unclaimed.includeCompletionReward).toBe(true);
    expect(unclaimed.rewards).toHaveLength(3);

    const alreadyClaimed = getUnclaimedTrialRewards(
      {
        ...progress,
        claimedLevels: ["0:1", "0:2", "2:10"],
        completionRewardClaimed: true,
      },
      levelReward,
      completionReward,
    );
    expect(alreadyClaimed.unclaimedLevelKeys).toEqual([]);
    expect(alreadyClaimed.includeCompletionReward).toBe(false);

    // Next stage progression helper for Challenge Next Level.
    expect(getNextTrialStage(0, 1, 3)).toEqual({ bossIndex: 0, level: 2 });
    expect(getNextTrialStage(0, 10, 3)).toEqual({ bossIndex: 1, level: 1 });
    expect(getNextTrialStage(2, 10, 3)).toBeNull();
  });

  it("validates Trial boss counts (2-4 sub-bosses + 1 final boss at the end)", () => {
    const base = {
      name: "Trial of Flames",
      description: "Defeat the elemental guardians.",
      status: "HIDDEN" as const,
      statScalingPercent: 15,
      tagScalingPercent: 10,
      levelReward: emptyTrialReward(),
      completionReward: emptyTrialReward(),
    };

    // Valid: 2 sub-bosses + 1 final boss
    expect(
      TrialValidator.safeParse({
        ...base,
        bosses: [
          makeBoss("sub-1", false),
          makeBoss("sub-2", false),
          makeBoss("final", true),
        ],
      }).success,
    ).toBe(true);

    // Invalid: only 1 sub-boss + 1 final boss
    expect(
      TrialValidator.safeParse({
        ...base,
        bosses: [makeBoss("sub-1", false), makeBoss("final", true)],
      }).success,
    ).toBe(false);

    // Invalid: 5 sub-bosses + 1 final boss
    expect(
      TrialValidator.safeParse({
        ...base,
        bosses: [
          makeBoss("sub-1", false),
          makeBoss("sub-2", false),
          makeBoss("sub-3", false),
          makeBoss("sub-4", false),
          makeBoss("sub-5", false),
          makeBoss("final", true),
        ],
      }).success,
    ).toBe(false);

    // Invalid: final boss not last
    expect(
      TrialValidator.safeParse({
        ...base,
        bosses: [
          makeBoss("final", true),
          makeBoss("sub-1", false),
          makeBoss("sub-2", false),
        ],
      }).success,
    ).toBe(false);

    // Invalid: endsAt before or equal to startsAt
    expect(
      TrialValidator.safeParse({
        ...base,
        startsAt: new Date("2027-02-10T00:00:00Z"),
        endsAt: new Date("2027-02-01T00:00:00Z"),
        leaderboardRewards: emptyTrialLeaderboardRewards(),
        bosses: [
          makeBoss("sub-1", false),
          makeBoss("sub-2", false),
          makeBoss("final", true),
        ],
      }).success,
    ).toBe(false);

    // Schedule helpers
    const now = new Date("2027-02-05T12:00:00Z");
    expect(isTrialNotStarted({ startsAt: new Date("2027-02-06T00:00:00Z") }, now)).toBe(
      true,
    );
    expect(isTrialNotStarted({ startsAt: new Date("2027-02-01T00:00:00Z") }, now)).toBe(
      false,
    );
    expect(isTrialEnded({ endsAt: new Date("2027-02-05T00:00:00Z") }, now)).toBe(true);
    expect(isTrialEnded({ endsAt: new Date("2027-02-06T00:00:00Z") }, now)).toBe(false);
  });

  it("wires TRIAL combat rules and Battle Arena hash routing properly", () => {
    expect(ManualStartBattleTypes).toContain("TRIAL");
    expect(NO_AUTO_COMBAT_BATTLE_TYPES).toContain("TRIAL");
    expect(AutoCombatBattleTypes).not.toContain("TRIAL");
    expect(NO_REWARD_BATTLE_TYPES).toContain("TRIAL");
    expect(BossFightBattleTypes).toContain("TRIAL");
    expect(fitsBattleUsage("TRIAL", "PVE")).toBe(true);
    expect(ARENA_MODES).toContain("Trials");
    expect(arenaModeFromHash("#Trials")).toBe("Trials");
    expect(formatTrialDuration(65_400)).toBe("01:05.4");
    expect(formatTrialDuration(3_661_900)).toBe("1:01:01.9");
    expect(canTestAnyTrialStage("CONTENT-ADMIN")).toBe(true);
    expect(canTestAnyTrialStage("CONTENT")).toBe(true);
    expect(canTestAnyTrialStage("HEAD_CONTENT")).toBe(true);
    expect(canTestAnyTrialStage("CODER")).toBe(true);
    expect(canTestAnyTrialStage("CODING-ADMIN")).toBe(true);
    expect(canTestAnyTrialStage("USER")).toBe(false);
    expect(canTestAnyTrialStage("MODERATOR")).toBe(false);
  });
});
