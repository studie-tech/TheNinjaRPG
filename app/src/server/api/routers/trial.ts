import { nanoid } from "nanoid";
import { z } from "zod";
import {
  IMG_AVATAR_DEFAULT,
  TRIAL_LEADERBOARD_LIMIT,
  TRIAL_MAX_LEVEL,
  TRIAL_MIN_BOSSES,
} from "@/drizzle/constants";
import type { Trial, UserTrialProgress } from "@/drizzle/schema";
import {
  deletedReason,
  editedReason,
  outdateProposalsFor,
} from "@/libs/contentReview/outdate";
import { postProcessRewards } from "@/libs/quest/rewards";
import { collapseRewards, withPermittedReputation } from "@/libs/rewards";
import {
  getUnclaimedTrialRewards,
  isTrialEnded,
  isTrialNotStarted,
  isTrialStageUnlocked,
} from "@/libs/trial";
import { fetchUser } from "@/queries/profile";
import {
  claimUserTrialLeaderboardRewardCas,
  claimUserTrialRewardsCas,
  deleteTrialById,
  demoteActiveTrialsExcept,
  fetchActiveTrial,
  fetchTrialById,
  fetchUserTrialProgress,
  hasAnyTrialProgress,
  insertTrial,
  insertTrialActionLog,
  listAllTrials,
  listTrialsByStatuses,
  listUserTrialProgressByTrialIds,
  selectTrialBossAis,
  selectTrialLeaderboard,
  selectUserTrialRankAhead,
  updateTrialById,
} from "@/queries/trial";
import { initiateBattle } from "@/routers/combat";
import {
  baseServerResponse,
  createTRPCRouter,
  errorResponse,
  protectedProcedure,
  publicProcedure,
} from "@/server/api/trpc";
import type { DrizzleClient } from "@/server/db";
import { retryOnDeadlock } from "@/server/utils/mysqlErrors";
import { nameGrantedRewards, updateRewards } from "@/server/utils/questRewards";
import { calculateContentDiff } from "@/utils/diff";
import {
  canChangeContent,
  canTestAnyTrialStage,
  getContentRole,
} from "@/utils/permissions";
import { idSchema } from "@/validators/misc";
import { hasReward } from "@/validators/rewards";
import {
  emptyTrialLeaderboardRewards,
  emptyTrialReward,
  TrialValidator,
  type TrialValidatorType,
} from "@/validators/trial";

const serializeProgress = (progress: UserTrialProgress | undefined) =>
  progress
    ? {
        unlockedBossIndex: progress.unlockedBossIndex,
        unlockedLevel: progress.unlockedLevel,
        clearedLevels: progress.clearedLevels ?? [],
        claimedLevels: progress.claimedLevels ?? [],
        completedAt: progress.completedAt,
        completionRewardClaimed: progress.completionRewardClaimed,
        bestFinalBossMs: progress.bestFinalBossMs,
        bestFinalBossAt: progress.bestFinalBossAt,
        leaderboardRewardClaimed: progress.leaderboardRewardClaimed,
      }
    : {
        unlockedBossIndex: 0,
        unlockedLevel: 1,
        clearedLevels: [] as string[],
        claimedLevels: [] as string[],
        completedAt: null,
        completionRewardClaimed: false,
        bestFinalBossMs: null,
        bestFinalBossAt: null,
        leaderboardRewardClaimed: false,
      };

const loadBossMap = async (client: DrizzleClient, trials: readonly Trial[]) => {
  const aiIds = Array.from(
    new Set(
      trials.flatMap((entry) => entry.bosses.map((boss) => boss.aiId)).filter(Boolean),
    ),
  );
  if (!aiIds.length)
    return new Map<
      string,
      {
        userId: string;
        username: string;
        avatar: string | null;
        level: number;
        rank: string;
      }
    >();
  const rows = await selectTrialBossAis(client, aiIds);
  return new Map(rows.map((row) => [row.userId, row]));
};

const attachBossMeta = (
  entry: Trial,
  bossMap: Map<
    string,
    {
      userId: string;
      username: string;
      avatar: string | null;
      level: number;
      rank: string;
    }
  >,
) => ({
  ...entry,
  bossDetails: entry.bosses.map((boss) => {
    const ai = bossMap.get(boss.aiId);
    return {
      ...boss,
      aiName: ai?.username ?? "Unknown Boss",
      aiAvatar: ai?.avatar ?? IMG_AVATAR_DEFAULT,
      aiLevel: ai?.level ?? 1,
      aiRank: ai?.rank ?? "NONE",
    };
  }),
});

const sanitizeReputationForRole = (
  role: Parameters<typeof withPermittedReputation>[0],
  data: TrialValidatorType,
  existing?: Trial,
): TrialValidatorType => ({
  ...data,
  levelReward: withPermittedReputation(
    role,
    data.levelReward,
    existing?.levelReward?.reward_reputation ?? 0,
  ),
  completionReward: withPermittedReputation(
    role,
    data.completionReward,
    existing?.completionReward?.reward_reputation ?? 0,
  ),
  leaderboardRewards: data.leaderboardRewards.map((reward, idx) =>
    withPermittedReputation(
      role,
      reward,
      existing?.leaderboardRewards?.[idx]?.reward_reputation ?? 0,
    ),
  ),
});

const resolvePlayerRank = async (
  client: DrizzleClient,
  trialId: string,
  userId: string,
  progress: UserTrialProgress | undefined,
): Promise<number | null> => {
  if (
    !progress ||
    progress.bestFinalBossMs === null ||
    progress.bestFinalBossAt === null
  ) {
    return null;
  }
  const rows = await selectUserTrialRankAhead(client, {
    trialId,
    userId,
    bestFinalBossMs: progress.bestFinalBossMs,
    bestFinalBossAt: progress.bestFinalBossAt,
  });
  return (rows[0]?.ahead ?? 0) + 1;
};

export const trialRouter = createTRPCRouter({
  /** Fetch the currently active Trial, the signed-in player's progress, top-10 leaderboard, and player rank. */
  getActive: protectedProcedure.query(async ({ ctx }) => {
    const active = await fetchActiveTrial(ctx.drizzle);
    if (!active) return null;
    const [progress, leaderboard, bossMap] = await Promise.all([
      fetchUserTrialProgress(ctx.drizzle, active.id, ctx.userId),
      selectTrialLeaderboard(ctx.drizzle, active.id, TRIAL_LEADERBOARD_LIMIT),
      loadBossMap(ctx.drizzle, [active]),
    ]);
    const playerRank = await resolvePlayerRank(
      ctx.drizzle,
      active.id,
      ctx.userId,
      progress,
    );
    return {
      trial: attachBossMeta(active, bossMap),
      progress: serializeProgress(progress),
      leaderboard,
      playerRank,
    };
  }),

  /** Fetch inactive Trials in Trial History (plus HIDDEN Trials for content/coding testers). */
  getHistory: protectedProcedure.query(async ({ ctx }) => {
    const user = await fetchUser(ctx.drizzle, ctx.userId);
    const canTestStages = canTestAnyTrialStage(getContentRole(user));
    const historyTrials = await listTrialsByStatuses(
      ctx.drizzle,
      canTestStages ? ["HISTORY", "HIDDEN"] : ["HISTORY"],
    );
    if (!historyTrials.length) return [];
    const [progressRows, bossMap] = await Promise.all([
      listUserTrialProgressByTrialIds(
        ctx.drizzle,
        ctx.userId,
        historyTrials.map((entry) => entry.id),
      ),
      loadBossMap(ctx.drizzle, historyTrials),
    ]);
    const progressByTrial = new Map(progressRows.map((row) => [row.trialId, row]));
    return historyTrials.map((entry) => ({
      trial: attachBossMeta(entry, bossMap),
      progress: serializeProgress(progressByTrial.get(entry.id)),
    }));
  }),

  /** Fetch a single Trial by ID, with player progress, top-10 leaderboard, and player rank. */
  get: protectedProcedure.input(idSchema).query(async ({ ctx, input }) => {
    const [user, entry] = await Promise.all([
      fetchUser(ctx.drizzle, ctx.userId),
      fetchTrialById(ctx.drizzle, input.id),
    ]);
    if (!entry) return null;
    if (entry.status === "HIDDEN" && !canChangeContent(user.role)) return null;
    const [progress, leaderboard, bossMap] = await Promise.all([
      fetchUserTrialProgress(ctx.drizzle, entry.id, ctx.userId),
      selectTrialLeaderboard(ctx.drizzle, entry.id, TRIAL_LEADERBOARD_LIMIT),
      loadBossMap(ctx.drizzle, [entry]),
    ]);
    const playerRank = await resolvePlayerRank(
      ctx.drizzle,
      entry.id,
      ctx.userId,
      progress,
    );
    return {
      trial: attachBossMeta(entry, bossMap),
      progress: serializeProgress(progress),
      leaderboard,
      playerRank,
    };
  }),

  /** Publicly fetch the top-50 fastest final-boss leaderboard for a non-hidden Trial. */
  getLeaderboard: publicProcedure
    .input(z.object({ trialId: z.string().min(1).max(191) }))
    .query(async ({ ctx, input }) => {
      const entry = await fetchTrialById(ctx.drizzle, input.trialId);
      if (!entry || entry.status === "HIDDEN") return [];
      return await selectTrialLeaderboard(
        ctx.drizzle,
        input.trialId,
        TRIAL_LEADERBOARD_LIMIT,
      );
    }),

  /** Staff list of all Trials (ACTIVE, HISTORY, HIDDEN) for /manual/trial. */
  listAll: protectedProcedure.query(async ({ ctx }) => {
    const [user, entries] = await Promise.all([
      fetchUser(ctx.drizzle, ctx.userId),
      listAllTrials(ctx.drizzle),
    ]);
    if (!canChangeContent(user.role)) return [];
    const bossMap = await loadBossMap(ctx.drizzle, entries);
    return entries.map((entry) => attachBossMeta(entry, bossMap));
  }),

  /** Create a new draft Trial (HIDDEN) and return its ID in `message`. */
  create: protectedProcedure.output(baseServerResponse).mutation(async ({ ctx }) => {
    const user = await fetchUser(ctx.drizzle, ctx.userId);
    if (!canChangeContent(user.role)) {
      return errorResponse("You are not allowed to create Trials");
    }
    const id = nanoid();
    const now = new Date();
    const defaultBosses = Array.from({ length: TRIAL_MIN_BOSSES }, (_, idx) => ({
      aiId: "",
      isFinalBoss: idx === TRIAL_MIN_BOSSES - 1,
    }));
    await Promise.all([
      insertTrial(ctx.drizzle, {
        id,
        name: `New Trial - ${id.slice(0, 6)}`,
        description: "A new Trial gauntlet.",
        image: IMG_AVATAR_DEFAULT,
        status: "HIDDEN",
        activeSlot: null,
        startsAt: null,
        endsAt: null,
        statScalingPercent: 10,
        tagScalingPercent: 10,
        bosses: defaultBosses,
        levelReward: emptyTrialReward(),
        completionReward: emptyTrialReward(),
        leaderboardRewards: emptyTrialLeaderboardRewards(),
        revision: 1,
        createdAt: now,
        updatedAt: now,
      }),
      insertTrialActionLog(ctx.drizzle, {
        id: nanoid(),
        userId: ctx.userId,
        tableName: "trial",
        changes: [`Created Trial ${id}`],
        relatedId: id,
        relatedMsg: `Create: ${id}`,
        relatedImage: IMG_AVATAR_DEFAULT,
      }),
    ]);
    return { success: true, message: id };
  }),

  /** Update a Trial definition with guarded ACTIVE exclusivity and content-review outdating. */
  update: protectedProcedure
    .input(z.object({ id: z.string().min(1).max(191), data: TrialValidator }))
    .output(baseServerResponse)
    .mutation(async ({ ctx, input }) => {
      const [user, existing, existingProgress] = await Promise.all([
        fetchUser(ctx.drizzle, ctx.userId),
        fetchTrialById(ctx.drizzle, input.id),
        hasAnyTrialProgress(ctx.drizzle, input.id),
      ]);
      if (!canChangeContent(user.role)) {
        return errorResponse("You are not allowed to edit Trials");
      }
      if (!existing) {
        return errorResponse("Trial not found");
      }
      const rosterChanged =
        input.data.bosses.length !== existing.bosses.length ||
        input.data.bosses.some(
          (boss, idx) =>
            boss.aiId !== existing.bosses[idx]?.aiId ||
            boss.isFinalBoss !== existing.bosses[idx]?.isFinalBoss,
        );
      if (existingProgress && rosterChanged) {
        return errorResponse(
          "Cannot add, remove, or reorder bosses after players have recorded progress on this Trial",
        );
      }
      const bossAiIds = Array.from(new Set(input.data.bosses.map((boss) => boss.aiId)));
      const validAis = await selectTrialBossAis(ctx.drizzle, bossAiIds);
      const validAiSet = new Set(validAis.map((row) => row.userId));
      const missingAi = bossAiIds.find((aiId) => !validAiSet.has(aiId));
      if (missingAi) {
        return errorResponse(`Selected boss AI (${missingAi}) does not exist`);
      }

      const sanitized = sanitizeReputationForRole(user.role, input.data, existing);
      const now = new Date();
      const nextValues = {
        name: sanitized.name,
        description: sanitized.description,
        image: sanitized.image,
        status: sanitized.status,
        activeSlot: sanitized.status === "ACTIVE" ? 1 : null,
        startsAt: sanitized.startsAt,
        endsAt: sanitized.endsAt,
        statScalingPercent: sanitized.statScalingPercent,
        tagScalingPercent: sanitized.tagScalingPercent,
        bosses: sanitized.bosses,
        levelReward: sanitized.levelReward,
        completionReward: sanitized.completionReward,
        leaderboardRewards: sanitized.leaderboardRewards,
        updatedAt: now,
      };

      // Demoting the previous ACTIVE trial and setting activeSlot=1 on the new one must commit
      // atomically so Trial_activeSlot_key never rejects a valid swap or leaves two active rows.
      if (sanitized.status === "ACTIVE") {
        await retryOnDeadlock(() =>
          ctx.drizzle.transaction(async (tx) => {
            await demoteActiveTrialsExcept(tx, input.id, now);
            await updateTrialById(tx, input.id, nextValues);
          }),
        );
      } else {
        await updateTrialById(ctx.drizzle, input.id, nextValues);
      }

      const diff = calculateContentDiff(existing, {
        id: existing.id,
        revision: existing.revision + 1,
        createdAt: existing.createdAt,
        ...nextValues,
      });

      await Promise.all([
        outdateProposalsFor(
          ctx.drizzle,
          "TRIAL",
          [input.id],
          editedReason("TRIAL", existing.name, user.username),
        ),
        diff.length > 0
          ? insertTrialActionLog(ctx.drizzle, {
              id: nanoid(),
              userId: ctx.userId,
              tableName: "trial",
              changes: diff,
              relatedId: existing.id,
              relatedMsg: `Update: ${existing.name}`,
              relatedImage: sanitized.image,
            })
          : undefined,
      ]);

      return { success: true, message: `Updated Trial: ${sanitized.name}` };
    }),

  /** Delete a Trial definition and outdate open content-review proposals. */
  delete: protectedProcedure
    .input(idSchema)
    .output(baseServerResponse)
    .mutation(async ({ ctx, input }) => {
      const [user, existing] = await Promise.all([
        fetchUser(ctx.drizzle, ctx.userId),
        fetchTrialById(ctx.drizzle, input.id),
      ]);
      if (!canChangeContent(user.role)) {
        return errorResponse("You are not allowed to delete Trials");
      }
      if (!existing) {
        return errorResponse("Trial not found");
      }
      await deleteTrialById(ctx.drizzle, input.id);
      await Promise.all([
        outdateProposalsFor(
          ctx.drizzle,
          "TRIAL",
          [input.id],
          deletedReason("TRIAL", existing.name, user.username),
        ),
        insertTrialActionLog(ctx.drizzle, {
          id: nanoid(),
          userId: ctx.userId,
          tableName: "trial",
          changes: [`Deleted Trial ${existing.name}`],
          relatedId: existing.id,
          relatedMsg: `Delete: ${existing.name}`,
          relatedImage: existing.image,
        }),
      ]);
      return { success: true, message: `Deleted Trial: ${existing.name}` };
    }),

  /** Start a Trial battle against an unlocked boss and level (1..10). */
  startBattle: protectedProcedure
    .input(
      z.object({
        trialId: z.string().min(1).max(191),
        bossIndex: z.number().int().min(0).max(4),
        level: z.number().int().min(1).max(TRIAL_MAX_LEVEL),
      }),
    )
    .output(baseServerResponse.extend({ battleId: z.string().optional() }))
    .mutation(async ({ ctx, input }) => {
      const [user, entry, progress] = await Promise.all([
        fetchUser(ctx.drizzle, ctx.userId),
        fetchTrialById(ctx.drizzle, input.trialId),
        fetchUserTrialProgress(ctx.drizzle, input.trialId, ctx.userId),
      ]);
      const canTestStages = canTestAnyTrialStage(getContentRole(user));
      if (!entry || (entry.status === "HIDDEN" && !canTestStages)) {
        return errorResponse("This Trial is not available");
      }
      const now = new Date();
      if (!canTestStages && isTrialNotStarted(entry, now)) {
        return errorResponse("This Trial has not started yet");
      }
      if (!canTestStages && entry.status === "ACTIVE" && isTrialEnded(entry, now)) {
        return errorResponse(
          "This Trial has ended. Claim any leaderboard rewards or replay it from Trial History once archived.",
        );
      }
      if (user.status !== "AWAKE" || user.battleId) {
        return errorResponse("You must be awake and out of combat to start a Trial");
      }
      const boss = entry.bosses[input.bossIndex];
      if (!boss?.aiId) {
        return errorResponse("Invalid Trial boss selected");
      }
      if (
        !canTestStages &&
        !isTrialStageUnlocked(
          progress,
          input.bossIndex,
          input.level,
          entry.bosses.length,
        )
      ) {
        return errorResponse(
          "You must clear the previous levels before challenging this stage",
        );
      }

      const result = await initiateBattle(
        {
          sector: user.sector,
          userIds: [user.userId],
          targetIds: [boss.aiId],
          client: ctx.drizzle,
          biome: "arena",
          forceKeepPools: true,
          givePools: 100,
          trial: {
            trialId: entry.id,
            trialName: entry.name,
            trialRevision: entry.revision,
            userId: user.userId,
            bossIndex: input.bossIndex,
            bossCount: entry.bosses.length,
            bossAiId: boss.aiId,
            level: input.level,
            isFinalBoss: boss.isFinalBoss,
            statScalingPercent: entry.statScalingPercent,
            tagScalingPercent: entry.tagScalingPercent,
            endsAt: entry.endsAt ? entry.endsAt.toISOString() : null,
          },
        },
        "TRIAL",
      );

      if (result.success) {
        return {
          success: true,
          message: `Entered ${entry.name} (Level ${input.level})`,
          battleId: result.battleId,
        };
      }
      return result;
    }),

  /** Atomically claim all earned but unclaimed per-level and completion rewards for a Trial. */
  claimRewards: protectedProcedure
    .input(z.object({ trialId: z.string().min(1).max(191) }))
    .mutation(async ({ ctx, input }) => {
      const [user, entry, progress] = await Promise.all([
        fetchUser(ctx.drizzle, ctx.userId),
        fetchTrialById(ctx.drizzle, input.trialId),
        fetchUserTrialProgress(ctx.drizzle, input.trialId, ctx.userId),
      ]);
      if (!entry || entry.status === "HIDDEN") {
        return errorResponse("This Trial is not available");
      }
      if (!progress) {
        return errorResponse("No Trial progress found");
      }
      const { unclaimedLevelKeys, includeCompletionReward, rewards } =
        getUnclaimedTrialRewards(progress, entry.levelReward, entry.completionReward);
      if (unclaimedLevelKeys.length === 0 && !includeCompletionReward) {
        return errorResponse("No unclaimed Trial rewards");
      }

      const now = new Date();
      const nextClaimedLevels = Array.from(
        new Set([...(progress.claimedLevels ?? []), ...unclaimedLevelKeys]),
      ).sort();
      const collapsed = collapseRewards(rewards);
      const processed = postProcessRewards(collapsed, user);

      // Claiming progress markers and granting rewards share one transaction so a failed
      // reward grant rolls back the claimed markers and leaves the payout retryable.
      // Clone processed rewards per attempt so deadlock retries never reuse a mutated object.
      const settled = await retryOnDeadlock(() =>
        ctx.drizzle.transaction(async (tx) => {
          const claim = await claimUserTrialRewardsCas(tx, {
            trialId: entry.id,
            userId: ctx.userId,
            expectedVersion: progress.version,
            nextClaimedLevels,
            completionRewardClaimed:
              progress.completionRewardClaimed || includeCompletionReward,
            now,
          });
          if (claim.rowsAffected !== 1) return null;
          const attemptRewards = structuredClone(processed);
          const granted = await updateRewards({
            inTransaction: true,
            client: tx,
            user,
            reason: `Trial: ${entry.name}`,
            rewards: attemptRewards,
            referenceId: entry.id,
            persistQuestData: false,
          });
          return { granted, attemptRewards };
        }),
      );
      if (!settled) {
        return errorResponse(
          "Your Trial rewards were already claimed or updated. Please refresh.",
        );
      }

      const named = nameGrantedRewards(settled.attemptRewards, settled.granted);
      return {
        success: true,
        message: includeCompletionReward
          ? `Claimed Trial completion and ${unclaimedLevelKeys.length} level reward(s)!`
          : `Claimed ${unclaimedLevelKeys.length} Trial level reward(s)!`,
        rewards: named,
        claimedLevels: nextClaimedLevels,
        completionRewardClaimed:
          progress.completionRewardClaimed || includeCompletionReward,
      };
    }),

  /** Atomically claim the rank-based leaderboard reward (1-10) after a Trial's end date. */
  claimLeaderboardReward: protectedProcedure
    .input(z.object({ trialId: z.string().min(1).max(191) }))
    .mutation(async ({ ctx, input }) => {
      const [user, entry, progress] = await Promise.all([
        fetchUser(ctx.drizzle, ctx.userId),
        fetchTrialById(ctx.drizzle, input.trialId),
        fetchUserTrialProgress(ctx.drizzle, input.trialId, ctx.userId),
      ]);
      if (!entry || entry.status === "HIDDEN") {
        return errorResponse("This Trial is not available");
      }
      const now = new Date();
      if (!isTrialEnded(entry, now)) {
        return errorResponse(
          "Leaderboard rewards can only be claimed after the Trial has ended",
        );
      }
      if (!progress) {
        return errorResponse("No Trial progress found");
      }
      if (progress.leaderboardRewardClaimed) {
        return errorResponse(
          "You have already claimed this Trial's leaderboard reward",
        );
      }
      const rank = await resolvePlayerRank(ctx.drizzle, entry.id, ctx.userId, progress);
      if (rank === null || rank < 1 || rank > TRIAL_LEADERBOARD_LIMIT) {
        return errorResponse(
          `Only Top ${TRIAL_LEADERBOARD_LIMIT} players qualify for leaderboard rewards`,
        );
      }
      const rankReward = entry.leaderboardRewards[rank - 1];
      if (!rankReward || !hasReward(rankReward)) {
        return errorResponse(`No leaderboard reward is configured for Rank #${rank}`);
      }

      const processed = postProcessRewards(rankReward, user);
      // Claiming leaderboardRewardClaimed and granting rewards share one transaction so a
      // failed grant rolls back the claim flag and leaves the reward retryable.
      const settled = await retryOnDeadlock(() =>
        ctx.drizzle.transaction(async (tx) => {
          const claim = await claimUserTrialLeaderboardRewardCas(tx, {
            trialId: entry.id,
            userId: ctx.userId,
            expectedVersion: progress.version,
            now,
          });
          if (claim.rowsAffected !== 1) return null;
          const attemptRewards = structuredClone(processed);
          const granted = await updateRewards({
            inTransaction: true,
            client: tx,
            user,
            reason: `Trial Leaderboard #${rank}: ${entry.name}`,
            rewards: attemptRewards,
            referenceId: `${entry.id}:rank:${rank}`,
            persistQuestData: false,
          });
          return { granted, attemptRewards };
        }),
      );
      if (!settled) {
        return errorResponse(
          "Your leaderboard reward was already claimed or updated. Please refresh.",
        );
      }

      const named = nameGrantedRewards(settled.attemptRewards, settled.granted);
      return {
        success: true,
        message: `Claimed Rank #${rank} leaderboard reward!`,
        rewards: named,
        rank,
        leaderboardRewardClaimed: true,
      };
    }),
});
