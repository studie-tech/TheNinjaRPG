import { TRIAL_MAX_LEVEL } from "@/drizzle/constants";
import type { ZodAllTags } from "@/validators/combat";
import type { ObjectiveRewardType } from "@/validators/rewards";

/** Battle extraState snapshot pinned at Trial battle initiation. */
export type TrialBattleSnapshot = {
  trialId: string;
  trialName: string;
  trialRevision: number;
  userId: string;
  bossIndex: number;
  bossCount: number;
  bossAiId: string;
  level: number;
  isFinalBoss: boolean;
  statScalingPercent: number;
  tagScalingPercent: number;
  /** ISO timestamp when competitive leaderboard ranking closes, or null if open-ended. */
  endsAt: string | null;
};

/** Progress projection for a player on a single Trial. */
export type TrialProgressState = {
  unlockedBossIndex: number;
  unlockedLevel: number;
  clearedLevels: string[];
  claimedLevels: string[];
  completedAt: Date | null;
  completionRewardClaimed: boolean;
  bestFinalBossMs: number | null;
  bestFinalBossAt: Date | null;
  leaderboardRewardClaimed?: boolean;
};

/** Whether a Trial's scheduled end date has passed (closing its leaderboard and unlocking rank rewards). */
export const isTrialEnded = (
  trial: { endsAt: Date | string | null | undefined },
  now = new Date(),
): boolean => {
  if (!trial.endsAt) return false;
  const end = trial.endsAt instanceof Date ? trial.endsAt : new Date(trial.endsAt);
  return now.getTime() >= end.getTime();
};

/** Whether a Trial has not yet reached its scheduled start date. */
export const isTrialNotStarted = (
  trial: { startsAt: Date | string | null | undefined },
  now = new Date(),
): boolean => {
  if (!trial.startsAt) return false;
  const start =
    trial.startsAt instanceof Date ? trial.startsAt : new Date(trial.startsAt);
  return now.getTime() < start.getTime();
};

/** Canonical key identifying a specific boss and level within a Trial. */
export const trialLevelKey = (bossIndex: number, level: number) =>
  `${bossIndex}:${level}`;

/**
 * Cumulative scaling multiplier from base, with level 1 unscaled:
 * `1 + (percent / 100) * (level - 1)`.
 */
export const getTrialScalingMultiplier = (level: number, percent: number): number => {
  const clampedLevel = Math.max(1, Math.min(TRIAL_MAX_LEVEL, Math.floor(level)));
  const safePercent = Math.max(0, percent);
  return 1 + (safePercent / 100) * (clampedLevel - 1);
};

const TRIAL_SCALED_POOLS = [
  "maxHealth",
  "curHealth",
  "maxChakra",
  "curChakra",
  "maxStamina",
  "curStamina",
] as const;

const TRIAL_SCALED_STATS = [
  "offence",
  "defence",
  "strength",
  "intelligence",
  "willpower",
  "speed",
] as const;

/**
 * Scale an AI's base pools and base stats cumulatively for a Trial level.
 * Level 1 is unscaled (multiplier 1). Returns a shallow-cloned object with scaled numbers.
 */
export const scaleTrialAiStats = <T extends Record<string, unknown>>(
  ai: T,
  level: number,
  statScalingPercent: number,
): T => {
  const multiplier = getTrialScalingMultiplier(level, statScalingPercent);
  if (multiplier === 1) return ai;
  const scaled = { ...ai } as Record<string, unknown>;
  for (const field of TRIAL_SCALED_POOLS) {
    const val = scaled[field];
    if (typeof val === "number" && Number.isFinite(val)) {
      scaled[field] = Math.max(1, Math.round(val * multiplier));
    }
  }
  for (const field of TRIAL_SCALED_STATS) {
    const val = scaled[field];
    if (typeof val === "number" && Number.isFinite(val)) {
      scaled[field] = Math.round(val * multiplier * 100) / 100;
    }
  }
  return scaled as T;
};

/**
 * Scale every AI tag attached to the AI (`user.effects`) cumulatively for a Trial level.
 * Level 1 is unscaled. Scales `power` and `powerPerLevel` (the numeric magnitude fields
 * shared across combat tags) while preserving non-magnitude fields such as IDs, booleans,
 * durations, and target selectors.
 */
export const scaleTrialAiTags = (
  tags: readonly ZodAllTags[] | null | undefined,
  level: number,
  tagScalingPercent: number,
): ZodAllTags[] => {
  if (!tags?.length) return [];
  const multiplier = getTrialScalingMultiplier(level, tagScalingPercent);
  if (multiplier === 1) return tags.map((tag) => ({ ...tag }));
  return tags.map((tag) => {
    const next = { ...tag } as Record<string, unknown>;
    if (typeof next.power === "number" && Number.isFinite(next.power)) {
      next.power = Math.round(next.power * multiplier * 1000) / 1000;
    }
    if (typeof next.powerPerLevel === "number" && Number.isFinite(next.powerPerLevel)) {
      next.powerPerLevel = Math.round(next.powerPerLevel * multiplier * 1000) / 1000;
    }
    return next as ZodAllTags;
  });
};

/** Whether the player is allowed to start a battle for `(bossIndex, level)`. */
export const isTrialStageUnlocked = (
  progress:
    | Pick<TrialProgressState, "unlockedBossIndex" | "unlockedLevel" | "completedAt">
    | null
    | undefined,
  bossIndex: number,
  level: number,
  bossCount: number,
): boolean => {
  if (bossIndex < 0 || bossIndex >= bossCount) return false;
  if (level < 1 || level > TRIAL_MAX_LEVEL) return false;
  if (progress?.completedAt) return true;
  const unlockedBoss = progress?.unlockedBossIndex ?? 0;
  const unlockedLvl = progress?.unlockedLevel ?? 1;
  if (bossIndex < unlockedBoss) return true;
  if (bossIndex === unlockedBoss && level <= unlockedLvl) return true;
  return false;
};

/** Compute the updated Trial progress after a confirmed victory at `(bossIndex, level)`. */
export const applyTrialVictoryProgress = (
  current: TrialProgressState | null | undefined,
  bossIndex: number,
  level: number,
  bossCount: number,
  isFinalBoss: boolean,
  elapsedMs: number,
  completedAt: Date,
): TrialProgressState => {
  const prev: TrialProgressState = current ?? {
    unlockedBossIndex: 0,
    unlockedLevel: 1,
    clearedLevels: [],
    claimedLevels: [],
    completedAt: null,
    completionRewardClaimed: false,
    bestFinalBossMs: null,
    bestFinalBossAt: null,
  };
  const key = trialLevelKey(bossIndex, level);
  const clearedSet = new Set(prev.clearedLevels);
  clearedSet.add(key);

  let nextBossIndex = prev.unlockedBossIndex;
  let nextLevel = prev.unlockedLevel;
  let trialCompletedAt = prev.completedAt;

  if (bossIndex === prev.unlockedBossIndex && level === prev.unlockedLevel) {
    if (level < TRIAL_MAX_LEVEL) {
      nextLevel = level + 1;
    } else if (bossIndex < bossCount - 1) {
      nextBossIndex = bossIndex + 1;
      nextLevel = 1;
    } else {
      trialCompletedAt = trialCompletedAt ?? completedAt;
    }
  }
  if (isFinalBoss && level === TRIAL_MAX_LEVEL && !trialCompletedAt) {
    trialCompletedAt = completedAt;
  }

  let bestFinalBossMs = prev.bestFinalBossMs;
  let bestFinalBossAt = prev.bestFinalBossAt;
  if (isFinalBoss && level === TRIAL_MAX_LEVEL) {
    const safeElapsed = Math.max(0, Math.round(elapsedMs));
    if (bestFinalBossMs === null || safeElapsed < bestFinalBossMs) {
      bestFinalBossMs = safeElapsed;
      bestFinalBossAt = completedAt;
    }
  }

  return {
    unlockedBossIndex: nextBossIndex,
    unlockedLevel: nextLevel,
    clearedLevels: Array.from(clearedSet).sort(),
    claimedLevels: [...prev.claimedLevels],
    completedAt: trialCompletedAt,
    completionRewardClaimed: prev.completionRewardClaimed,
    bestFinalBossMs,
    bestFinalBossAt,
  };
};

/** Next sequential Trial stage after `(bossIndex, level)`, or null after Final Boss Level 10. */
export const getNextTrialStage = (
  bossIndex: number,
  level: number,
  bossCount: number,
): { bossIndex: number; level: number } | null => {
  if (level < TRIAL_MAX_LEVEL) {
    return { bossIndex, level: level + 1 };
  }
  if (bossIndex < bossCount - 1) {
    return { bossIndex: bossIndex + 1, level: 1 };
  }
  return null;
};

/** Return all cleared-but-unclaimed level keys and whether completion reward is unclaimed. */
export const getUnclaimedTrialRewards = (
  progress:
    | Pick<
        TrialProgressState,
        "clearedLevels" | "claimedLevels" | "completedAt" | "completionRewardClaimed"
      >
    | null
    | undefined,
  levelReward: ObjectiveRewardType,
  completionReward: ObjectiveRewardType,
): {
  unclaimedLevelKeys: string[];
  includeCompletionReward: boolean;
  rewards: ObjectiveRewardType[];
} => {
  if (!progress) {
    return {
      unclaimedLevelKeys: [],
      includeCompletionReward: false,
      rewards: [],
    };
  }
  const claimedSet = new Set(progress.claimedLevels);
  const unclaimedLevelKeys: string[] = [];
  const rewards: ObjectiveRewardType[] = [];

  for (const key of progress.clearedLevels) {
    if (claimedSet.has(key)) continue;
    unclaimedLevelKeys.push(key);
    rewards.push(levelReward);
  }

  const includeCompletionReward =
    progress.completedAt !== null && !progress.completionRewardClaimed;
  if (includeCompletionReward) {
    rewards.push(completionReward);
  }

  return { unclaimedLevelKeys, includeCompletionReward, rewards };
};

/** Format milliseconds as mm:ss.S (or hh:mm:ss.S for >= 1 hour) for the leaderboard. */
export const formatTrialDuration = (ms: number): string => {
  const safe = Math.max(0, Math.round(ms));
  const totalSeconds = Math.floor(safe / 1000);
  const tenths = Math.floor((safe % 1000) / 100);
  const hours = Math.floor(totalSeconds / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const seconds = totalSeconds % 60;
  const pad = (n: number) => String(n).padStart(2, "0");
  if (hours > 0) {
    return `${hours}:${pad(minutes)}:${pad(seconds)}.${tenths}`;
  }
  return `${pad(minutes)}:${pad(seconds)}.${tenths}`;
};
