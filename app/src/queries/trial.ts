/**
 * Database statements for Trials, per-player progress, leaderboard queries, and clear receipts.
 */
import {
  and,
  asc,
  count,
  desc,
  eq,
  inArray,
  isNotNull,
  lt,
  ne,
  or,
  sql,
} from "drizzle-orm";
import { TRIAL_LEADERBOARD_LIMIT, type TrialStatus } from "@/drizzle/constants";
import {
  actionLog,
  type InsertTrial,
  trial,
  trialClearReceipt,
  userData,
  userTrialProgress,
} from "@/drizzle/schema";
import type { DrizzleClient } from "@/server/db";

/** Fetch a single Trial by ID. */
export const fetchTrialById = (client: Pick<DrizzleClient, "query">, id: string) =>
  client.query.trial.findFirst({
    where: eq(trial.id, id),
  });

/** Fetch the currently ACTIVE Trial, if any. */
export const fetchActiveTrial = (client: Pick<DrizzleClient, "query">) =>
  client.query.trial.findFirst({
    where: eq(trial.status, "ACTIVE"),
  });

/** List Trials matching one or more statuses, newest first. */
export const listTrialsByStatuses = (
  client: Pick<DrizzleClient, "query">,
  statuses: readonly TrialStatus[],
) =>
  client.query.trial.findMany({
    where: inArray(trial.status, [...statuses]),
    orderBy: [desc(trial.updatedAt), desc(trial.createdAt)],
  });

/** List all Trials for staff management, newest first. */
export const listAllTrials = (client: Pick<DrizzleClient, "query">) =>
  client.query.trial.findMany({
    orderBy: [desc(trial.updatedAt), desc(trial.createdAt)],
  });

/** Check whether any player has recorded progress on a Trial (guards structural roster edits). */
export const hasAnyTrialProgress = (
  client: Pick<DrizzleClient, "query">,
  trialId: string,
) =>
  client.query.userTrialProgress.findFirst({
    columns: { userId: true },
    where: eq(userTrialProgress.trialId, trialId),
  });

/** Fetch a player's progress row for a single Trial. */
export const fetchUserTrialProgress = (
  client: Pick<DrizzleClient, "query">,
  trialId: string,
  userId: string,
) =>
  client.query.userTrialProgress.findFirst({
    where: and(
      eq(userTrialProgress.trialId, trialId),
      eq(userTrialProgress.userId, userId),
    ),
  });

/** Fetch a player's progress rows across multiple Trials. */
export const listUserTrialProgressByTrialIds = (
  client: Pick<DrizzleClient, "query">,
  userId: string,
  trialIds: string[],
) =>
  client.query.userTrialProgress.findMany({
    where: and(
      eq(userTrialProgress.userId, userId),
      inArray(userTrialProgress.trialId, trialIds),
    ),
  });

/** Fetch top-50 fastest final-boss clears for a Trial, with deterministic tie-breakers. */
export const selectTrialLeaderboard = (
  client: Pick<DrizzleClient, "select">,
  trialId: string,
  limit = TRIAL_LEADERBOARD_LIMIT,
) =>
  client
    .select({
      userId: userTrialProgress.userId,
      username: userData.username,
      avatar: userData.avatar,
      rank: userData.rank,
      level: userData.level,
      bestFinalBossMs: userTrialProgress.bestFinalBossMs,
      bestFinalBossAt: userTrialProgress.bestFinalBossAt,
    })
    .from(userTrialProgress)
    .innerJoin(userData, eq(userData.userId, userTrialProgress.userId))
    .where(
      and(
        eq(userTrialProgress.trialId, trialId),
        isNotNull(userTrialProgress.bestFinalBossMs),
      ),
    )
    .orderBy(
      asc(userTrialProgress.bestFinalBossMs),
      asc(userTrialProgress.bestFinalBossAt),
      asc(userTrialProgress.userId),
    )
    .limit(limit);

/** Count how many players rank strictly ahead of a player's fastest final-boss clear. */
export const selectUserTrialRankAhead = (
  client: Pick<DrizzleClient, "select">,
  params: {
    trialId: string;
    userId: string;
    bestFinalBossMs: number;
    bestFinalBossAt: Date;
  },
) =>
  client
    .select({ ahead: count() })
    .from(userTrialProgress)
    .where(
      and(
        eq(userTrialProgress.trialId, params.trialId),
        isNotNull(userTrialProgress.bestFinalBossMs),
        or(
          lt(userTrialProgress.bestFinalBossMs, params.bestFinalBossMs),
          and(
            eq(userTrialProgress.bestFinalBossMs, params.bestFinalBossMs),
            lt(userTrialProgress.bestFinalBossAt, params.bestFinalBossAt),
          ),
          and(
            eq(userTrialProgress.bestFinalBossMs, params.bestFinalBossMs),
            eq(userTrialProgress.bestFinalBossAt, params.bestFinalBossAt),
            lt(userTrialProgress.userId, params.userId),
          ),
        ),
      ),
    );

/** Fetch minimal AI display metadata (id, username, avatar, level) for Trial boss cards. */
export const selectTrialBossAis = (
  client: Pick<DrizzleClient, "select">,
  aiIds: string[],
) =>
  client
    .select({
      userId: userData.userId,
      username: userData.username,
      avatar: userData.avatar,
      level: userData.level,
      rank: userData.rank,
    })
    .from(userData)
    .where(and(inArray(userData.userId, aiIds), eq(userData.isAi, true)));

/** Demote any other ACTIVE Trial to HISTORY before activating a replacement Trial. */
export const demoteActiveTrialsExcept = (
  client: Pick<DrizzleClient, "update">,
  keepId: string | null,
  now: Date,
) =>
  client
    .update(trial)
    .set({
      status: "HISTORY",
      activeSlot: null,
      updatedAt: now,
    })
    .where(
      keepId
        ? and(eq(trial.status, "ACTIVE"), ne(trial.id, keepId))
        : eq(trial.status, "ACTIVE"),
    );

/** Insert a new Trial definition. */
export const insertTrial = (
  client: Pick<DrizzleClient, "insert">,
  values: InsertTrial,
) => client.insert(trial).values(values);

/** Update an existing Trial definition and increment its revision. */
export const updateTrialById = (
  client: Pick<DrizzleClient, "update">,
  id: string,
  values: Omit<InsertTrial, "id" | "createdAt" | "revision">,
) =>
  client
    .update(trial)
    .set({
      ...values,
      revision: sql`${trial.revision} + 1`,
    })
    .where(eq(trial.id, id));

/** Record an audit ActionLog row for a Trial editor mutation. */
export const insertTrialActionLog = (
  client: Pick<DrizzleClient, "insert">,
  values: typeof actionLog.$inferInsert,
) => client.insert(actionLog).values(values);

/** Delete a Trial definition by ID. */
export const deleteTrialById = (client: Pick<DrizzleClient, "delete">, id: string) =>
  client.delete(trial).where(eq(trial.id, id));

/** Insert an immutable Trial victory receipt keyed by battleId. */
export const insertTrialClearReceipt = (
  client: Pick<DrizzleClient, "insert">,
  values: typeof trialClearReceipt.$inferInsert,
) => client.insert(trialClearReceipt).values(values);

/**
 * Insert or update a player's Trial progress after a confirmed victory.
 * Parameterized raw SQL guarantees explicit left-to-right MySQL assignment order
 * (`unlockedLevel` before `unlockedBossIndex`, `bestFinalBossAt` before `bestFinalBossMs`),
 * avoiding Drizzle's schema-column-order emission on `ON DUPLICATE KEY UPDATE`.
 */
export const upsertTrialVictoryProgress = (
  client: Pick<DrizzleClient, "execute">,
  params: {
    trialId: string;
    userId: string;
    bossIndex: number;
    level: number;
    bossCount: number;
    isFinalBoss: boolean;
    recordLeaderboard?: boolean;
    elapsedMs: number;
    now: Date;
    levelKey: string;
  },
) => {
  const {
    trialId,
    userId,
    bossIndex,
    level,
    bossCount,
    isFinalBoss,
    elapsedMs,
    now,
    levelKey,
  } = params;
  const isFinalClear = isFinalBoss && level === 10;
  const shouldRecordLeaderboard = params.recordLeaderboard ?? isFinalClear;
  const advancesBoss = level === 10 && bossIndex < bossCount - 1;
  const initUnlockedBoss = bossIndex === 0 && level === 1 ? (advancesBoss ? 1 : 0) : 0;
  const initUnlockedLevel =
    bossIndex === 0 && level === 1 ? (level < 10 ? 2 : advancesBoss ? 1 : 10) : 1;

  const unlockedLevelExpr =
    level < 10
      ? sql`CASE WHEN ${userTrialProgress.unlockedBossIndex} = ${bossIndex} AND ${userTrialProgress.unlockedLevel} = ${level} THEN ${level + 1} ELSE ${userTrialProgress.unlockedLevel} END`
      : advancesBoss
        ? sql`CASE WHEN ${userTrialProgress.completedAt} IS NULL AND ${userTrialProgress.unlockedBossIndex} = ${bossIndex} AND ${userTrialProgress.unlockedLevel} = 10 THEN 1 ELSE ${userTrialProgress.unlockedLevel} END`
        : sql`${userTrialProgress.unlockedLevel}`;

  const unlockedBossExpr = advancesBoss
    ? sql`CASE WHEN ${userTrialProgress.completedAt} IS NULL AND ${userTrialProgress.unlockedBossIndex} = ${bossIndex} AND ${userTrialProgress.unlockedLevel} = 1 THEN ${bossIndex + 1} ELSE ${userTrialProgress.unlockedBossIndex} END`
    : sql`${userTrialProgress.unlockedBossIndex}`;

  const completedAtExpr = isFinalClear
    ? sql`COALESCE(${userTrialProgress.completedAt}, ${now})`
    : sql`${userTrialProgress.completedAt}`;

  const bestFinalBossAtExpr = shouldRecordLeaderboard
    ? sql`CASE WHEN ${userTrialProgress.bestFinalBossMs} IS NULL OR ${elapsedMs} < ${userTrialProgress.bestFinalBossMs} THEN ${now} ELSE ${userTrialProgress.bestFinalBossAt} END`
    : sql`${userTrialProgress.bestFinalBossAt}`;

  const bestFinalBossMsExpr = shouldRecordLeaderboard
    ? sql`CASE WHEN ${userTrialProgress.bestFinalBossMs} IS NULL OR ${elapsedMs} < ${userTrialProgress.bestFinalBossMs} THEN ${elapsedMs} ELSE ${userTrialProgress.bestFinalBossMs} END`
    : sql`${userTrialProgress.bestFinalBossMs}`;

  return client.execute(sql`
    INSERT INTO ${userTrialProgress} (
      trialId,
      userId,
      unlockedBossIndex,
      unlockedLevel,
      clearedLevels,
      claimedLevels,
      completedAt,
      completionRewardClaimed,
      bestFinalBossMs,
      bestFinalBossAt,
      leaderboardRewardClaimed,
      version,
      updatedAt
    ) VALUES (
      ${trialId},
      ${userId},
      ${initUnlockedBoss},
      ${initUnlockedLevel},
      ${JSON.stringify([levelKey])},
      ${JSON.stringify([])},
      ${isFinalClear ? now : null},
      ${false},
      ${shouldRecordLeaderboard ? elapsedMs : null},
      ${shouldRecordLeaderboard ? now : null},
      ${false},
      ${1},
      ${now}
    )
    ON DUPLICATE KEY UPDATE
      ${userTrialProgress.unlockedLevel} = ${unlockedLevelExpr},
      ${userTrialProgress.unlockedBossIndex} = ${unlockedBossExpr},
      ${userTrialProgress.clearedLevels} = CASE WHEN JSON_CONTAINS(${userTrialProgress.clearedLevels}, JSON_QUOTE(${levelKey})) THEN ${userTrialProgress.clearedLevels} ELSE JSON_ARRAY_APPEND(${userTrialProgress.clearedLevels}, '$', ${levelKey}) END,
      ${userTrialProgress.completedAt} = ${completedAtExpr},
      ${userTrialProgress.bestFinalBossAt} = ${bestFinalBossAtExpr},
      ${userTrialProgress.bestFinalBossMs} = ${bestFinalBossMsExpr},
      ${userTrialProgress.version} = ${userTrialProgress.version} + 1,
      ${userTrialProgress.updatedAt} = ${now}
  `);
};

/**
 * Atomically claim pending Trial rewards using a CAS version guard on `userTrialProgress`.
 * Callers must check `rowsAffected === 1` before invoking `updateRewards`.
 */
/**
 * Atomically claim a Trial's post-end leaderboard reward using a CAS version guard.
 * Callers must check `rowsAffected === 1` before invoking `updateRewards`.
 */
export const claimUserTrialLeaderboardRewardCas = (
  client: Pick<DrizzleClient, "update">,
  params: {
    trialId: string;
    userId: string;
    expectedVersion: number;
    now: Date;
  },
) =>
  client
    .update(userTrialProgress)
    .set({
      leaderboardRewardClaimed: true,
      version: sql`${userTrialProgress.version} + 1`,
      updatedAt: params.now,
    })
    .where(
      and(
        eq(userTrialProgress.trialId, params.trialId),
        eq(userTrialProgress.userId, params.userId),
        eq(userTrialProgress.version, params.expectedVersion),
        eq(userTrialProgress.leaderboardRewardClaimed, false),
      ),
    );

/**
 * Atomically claim pending Trial rewards using a CAS version guard on `userTrialProgress`.
 * Callers must check `rowsAffected === 1` before invoking `updateRewards`.
 */
export const claimUserTrialRewardsCas = (
  client: Pick<DrizzleClient, "update">,
  params: {
    trialId: string;
    userId: string;
    expectedVersion: number;
    nextClaimedLevels: string[];
    completionRewardClaimed: boolean;
    now: Date;
  },
) =>
  client
    .update(userTrialProgress)
    .set({
      claimedLevels: params.nextClaimedLevels,
      completionRewardClaimed: params.completionRewardClaimed,
      version: sql`${userTrialProgress.version} + 1`,
      updatedAt: params.now,
    })
    .where(
      and(
        eq(userTrialProgress.trialId, params.trialId),
        eq(userTrialProgress.userId, params.userId),
        eq(userTrialProgress.version, params.expectedVersion),
      ),
    );
