import { nanoid } from "nanoid";
import { z } from "zod";
import { withMinigameRestorePatch } from "@/deltas/minigame";
import { getQuestChallengeUserUpdate } from "@/deltas/questChallenge";
import {
  getElusiveAttemptUserUpdate,
  getElusiveBountyUserUpdate,
  getShadowDenReportUserUpdate,
} from "@/deltas/silentBlade";
import { findQuestChallenge } from "@/libs/quest/challenge";
import { decodeSbActions } from "@/libs/silentBlade/actionLog";
import {
  SB_REGIONS,
  SB_STARS,
  SB_TRAINING,
  SB_TRAINING_INFO,
  SB_VILLAGE_POINTS,
  sbElusiveBounty,
  sbTrainingCost,
} from "@/libs/silentBlade/content";
import { type SbLevelRef, sbLevelKey } from "@/libs/silentBlade/level";
import {
  parseSbProgress,
  type SbProgress,
  sbContractOpen,
  sbHeatOpen,
  settleSbRun,
} from "@/libs/silentBlade/progress";
import { SB_SIM_VERSION, sbChallengeWon } from "@/libs/silentBlade/sim";
import { tdDailyReward } from "@/libs/towerDefense/balance";
import { restoreFromMinigame } from "@/queries/minigame";
import {
  findSilentBladeClaimant,
  findSilentBladeClaimReceipt,
  findSilentBladeProgress,
  findSilentBladeVillageWeek,
  insertSilentBladeClaimReceipt,
  listSilentBladeReceiptForGetLeaderboard,
  listSilentBladeVillageStandings,
  silentBladeRunIsActive,
  updateSilentBladeProgressForClaimRun,
  updateSilentBladeProgressForTrain,
  updateUserDataForSilentBladeBounty,
  updateUserDataForSilentBladeDuty,
  updateUserDataForSilentBladeElusive,
  upsertSilentBladeProgressForStartRun,
} from "@/queries/silentBlade";
import { incrementVillageTokens } from "@/queries/village";
import { fetchUpdatedUser, type UserWithRelations } from "@/routers/profile";
import {
  baseServerResponse,
  cdnCachedProcedure,
  createTRPCRouter,
  errorResponse,
  protectedProcedure,
  ratelimitMiddleware,
} from "@/server/api/trpc";
import type { DrizzleClient } from "@/server/db";
import {
  publishMinigameStatus,
  reportFailedMinigameRestore,
} from "@/server/utils/minigame";
import { recordQuestChallengeWin } from "@/server/utils/questChallenge";
import { signRunToken, verifyRunToken } from "@/server/utils/runTokens";
import {
  areSilentBladeClaimsEnabled,
  checkSilentBladeClaimTiming,
  reserveSilentBladeReplay,
  SILENT_BLADE_CLAIMS_PAUSED_MESSAGE,
  SILENT_BLADE_REPLAY_LIMIT_MESSAGE,
  silentBladeClaimKey,
  verifySilentBladeRun,
} from "@/server/utils/silentBladeClaims";
import { silentBladeWeekContracts } from "@/server/utils/silentBladeVillagePrize";
import { addDays, getUtcDayKey, getUtcWeekKey, periodStart } from "@/utils/time";
import {
  type QuestChallengeRequest,
  questChallengeRequestSchema,
} from "@/validators/questChallenge";
import {
  SB_MAX_ACTIONS,
  SB_MAX_LOG_CHARS,
  SB_MAX_TICKS,
  type SilentBladeRunToken,
  sbLevelRefSchema,
  sbRankedLevelSchema,
  silentBladeRunTokenSchema,
} from "@/validators/silentBlade";
import { userDeltaResponseSchema } from "@/validators/userCache";

const recordSchema = z.object({
  stars: z.array(z.enum(SB_STARS)),
  seconds: z.number(),
});

/** Ryo, prestige and village tokens a report or bounty paid. */
const rewardSchema = z.object({
  ryo: z.number(),
  prestige: z.number(),
  villageTokens: z.number(),
});

/** Silent Blade: progress, signed runs and their verified claims, the Shadow Den, leaderboards and village standings. */
export const silentBladeRouter = createTRPCRouter({
  /** The caller's marks, Shadow Den techniques and contract records. */
  getProgress: protectedProcedure
    .meta({
      mcp: { description: "Get Silent Blade marks, techniques and contract records" },
    })
    .use(ratelimitMiddleware)
    .query(async ({ ctx }) =>
      progressFrom(await findSilentBladeProgress(ctx.drizzle, ctx)),
    ),

  /**
   * Sign a new run of an open contract or heat level, today's daily contract or this
   * week's elusive contract with the caller's techniques, or a quest challenge run for an
   * active `win_silent_blade` objective whose location the caller stands on. Starting the
   * elusive contract spends the week's one attempt. A challenge takes its contract from
   * the objective, never from the request, and its contract does not need to be open.
   */
  startRun: protectedProcedure
    .meta({ mcp: { description: "Start a Silent Blade contract" } })
    .use(ratelimitMiddleware)
    .input(
      z.object({
        level: sbLevelRefSchema,
        challenge: questChallengeRequestSchema.optional(),
      }),
    )
    .output(
      userDeltaResponseSchema.extend({
        token: z.string().optional(),
        level: sbLevelRefSchema.optional(),
        training: z.record(z.enum(SB_TRAINING), z.number()).optional(),
        challenge: silentBladeRunTokenSchema.shape.challenge,
      }),
    )
    .mutation(async ({ ctx, input }) => {
      // A challenge's contract is never elusive. Every refusal of an elusive start needs
      // only the request, so it runs first and the week's attempt joins the reads below.
      const elusive =
        !input.challenge && input.level.kind === "elusive" ? input.level : null;
      if (elusive) {
        if (elusive.week !== getUtcWeekKey())
          return errorResponse("A new elusive contract is out. Reload to take it.");
        // The week's one attempt is not spent on a run whose claim would be refused.
        if (!areSilentBladeClaimsEnabled())
          return errorResponse(SILENT_BLADE_CLAIMS_PAUSED_MESSAGE);
      }
      const attemptAt = new Date();
      const [row, questUser, elusiveAttempt] = await Promise.all([
        findSilentBladeProgress(ctx.drizzle, ctx),
        input.challenge
          ? fetchUpdatedUser({
              client: ctx.drizzle,
              userId: ctx.userId,
              rejectIsolatedPyramid: true,
            })
          : undefined,
        elusive
          ? updateUserDataForSilentBladeElusive(ctx.drizzle, ctx, {
              at: attemptAt,
              weekStart: periodStart("weekly", attemptAt),
            })
          : undefined,
      ]);
      const progress = progressFrom(row);
      const quest = input.challenge
        ? findBladeChallenge(questUser?.user, input.challenge)
        : null;
      if (quest?.message) return errorResponse(quest.message);
      const level: SbLevelRef = quest?.level ?? input.level;
      if (!quest) {
        if (level.kind === "daily" && level.day !== getUtcDayKey())
          return errorResponse("A new daily contract is out. Reload to take it.");
        if (
          level.kind === "contract" &&
          !sbContractOpen(progress, level.region, level.index)
        )
          return errorResponse("That contract is not open yet.");
        if (level.kind === "heat" && !sbHeatOpen(progress, level.region, level.heat))
          return errorResponse("That heat level is not open yet.");
      }
      if (elusiveAttempt?.rowsAffected === 0)
        return errorResponse(
          "You already took this week's elusive contract. A new target arrives on Monday.",
        );
      const nonce = nanoid();
      // Only the latest run can be claimed, so runs are never played side by side.
      await upsertSilentBladeProgressForStartRun(ctx.drizzle, ctx, nonce);
      const payload: SilentBladeRunToken = {
        game: "silentBlade",
        v: 1,
        userId: ctx.userId,
        nonce,
        level,
        training: progress.training,
        issuedAt: Date.now(),
        challenge: quest?.challenge,
      };
      return {
        success: true,
        message: "Contract started",
        token: signRunToken(payload),
        level,
        training: progress.training,
        challenge: quest?.challenge,
        ...(level.kind === "elusive" ? getElusiveAttemptUserUpdate(attemptAt) : {}),
      };
    }),

  /**
   * Claim a finished run. The server replays the signed run with the submitted action log
   * and pays out what the replay earned: marks, the contract's record, once per UTC day
   * the Shadow Den report for clearing the daily contract, and the bounty for taking the
   * week's elusive target, whose contract can start once a week. Everything that can refuse
   * a claim without the replay runs first, and replays have their own tighter limit. Only
   * the caller's latest run can be claimed, and the payout retires it, so each run pays
   * out once; its receipt then answers a retry whose response was lost. `permanent` marks
   * refusals that claiming the same run again can only repeat.
   */
  claimRun: protectedProcedure
    .meta({ mcp: { description: "Claim a finished Silent Blade contract" } })
    .use(ratelimitMiddleware)
    .input(
      z.object({
        token: z.string().min(1).max(4000),
        // The compact encoding of `libs/silentBlade/actionLog`.
        actions: z.string().max(SB_MAX_LOG_CHARS),
        endTick: z.int().min(0).max(SB_MAX_TICKS),
        /** `SB_SIM_VERSION` of the page that played the run. */
        simVersion: z.int(),
        /** The claiming page's socket, which learns a minigame restore from this response. */
        originSocketId: z.string().max(128).optional(),
      }),
    )
    .output(
      userDeltaResponseSchema.extend({
        permanent: z.boolean().optional(),
        reloadRequired: z.boolean().optional(),
        alreadyClaimed: z.boolean().optional(),
        marksEarned: z.number().optional(),
        record: recordSchema.nullable().optional(),
        unlocked: z.enum(SB_REGIONS).optional(),
        dailyReward: rewardSchema.optional(),
        bounty: rewardSchema.optional(),
      }),
    )
    .mutation(async ({ ctx, input }) => {
      if (!areSilentBladeClaimsEnabled())
        return errorResponse(SILENT_BLADE_CLAIMS_PAUSED_MESSAGE);
      // A page on older rules played a run this replay would not reproduce.
      if (input.simVersion !== SB_SIM_VERSION) {
        // A reload loses the run from page memory, so it no longer holds minigame
        // protection; the token is verified as the caller's before that.
        const stale = verifyRunToken(input.token, silentBladeRunTokenSchema);
        const restored =
          stale && stale.userId === ctx.userId
            ? await restoreFromMinigame(ctx.drizzle, ctx.userId, {
                game: "silentBlade",
                id: stale.nonce,
              })
            : undefined;
        if ((restored?.rowsAffected ?? 0) > 0)
          publishMinigameStatus(ctx.drizzle, ctx.userId, input.originSocketId);
        return withMinigameRestorePatch(
          {
            ...errorResponse(
              "Silent Blade was updated during your contract, so it cannot be verified. Reload the page for the new version.",
            ),
            permanent: true,
            reloadRequired: true,
          },
          (restored?.rowsAffected ?? 0) > 0,
        );
      }
      const token = verifyRunToken(input.token, silentBladeRunTokenSchema);
      if (!token) return refusedForGood("This contract's token is invalid.");
      if (token.userId !== ctx.userId)
        return refusedForGood("This contract belongs to another player.");
      const refused = checkSilentBladeClaimTiming({
        token,
        endTick: input.endTick,
        now: Date.now(),
      });
      const session = { game: "silentBlade", id: token.nonce } as const;
      if (refused) {
        if (!refused.permanent) return errorResponse(refused.message);
        // The run can never be claimed, so it no longer holds minigame protection.
        const restored = await restoreFromMinigame(ctx.drizzle, ctx.userId, session);
        if (restored.rowsAffected > 0)
          publishMinigameStatus(ctx.drizzle, ctx.userId, input.originSocketId);
        return withMinigameRestorePatch(
          refusedForGood(refused.message),
          restored.rowsAffected > 0,
        );
      }
      const claimKey = silentBladeClaimKey(token.nonce);
      // The replay is reserved alongside the lookups to keep one round trip. A retry of a
      // run already paid spends a reservation it does not use, which only happens when a
      // claim's response is lost. The run's minigame protection ends in the same round
      // trip, so everything after it (a quest challenge's follow-up battle among them)
      // sees the player awake.
      const [receipt, canReplay, row, claimant, restored] = await Promise.all([
        findSilentBladeClaimReceipt(ctx.drizzle, claimKey),
        reserveSilentBladeReplay(ctx.userId),
        findSilentBladeProgress(ctx.drizzle, ctx),
        findSilentBladeClaimant(ctx.drizzle, ctx),
        // A failed restore must not fail the claim or waste its replay; the presence then
        // lapses within 8 minutes.
        restoreFromMinigame(ctx.drizzle, ctx.userId, session).catch(
          reportFailedMinigameRestore,
        ),
      ]);
      if (restored.rowsAffected > 0)
        publishMinigameStatus(ctx.drizzle, ctx.userId, input.originSocketId);
      const response = await (async () => {
        if (receipt)
          return {
            ...errorResponse("This contract has already been claimed."),
            alreadyClaimed: true,
            marksEarned: receipt.marksEarned,
          };
        if (!claimant || !row) return errorResponse("User not found.");
        if (row.activeRun !== token.nonce) return refusedForGood(REPLACED_RUN_MESSAGE);
        if (!canReplay) return errorResponse(SILENT_BLADE_REPLAY_LIMIT_MESSAGE);
        const actions = decodeSbActions(input.actions, SB_MAX_ACTIONS);
        if (!actions)
          return refusedForGood("This contract's record could not be read.");
        const result = await verifySilentBladeRun({
          token,
          actions,
          endTick: input.endTick,
        });
        // The replay is deterministic, so a refused log stays refused.
        if (!result.ok) return refusedForGood(result.message);
        const { run } = result;
        const receiptOf = (marks: number) => ({
          claimKey,
          villageId: claimant.villageId,
          contract: run.key,
          won: run.won,
          stars: run.stars.length,
          ticks: result.ticks,
          takedowns: run.takedowns,
          alarms: run.alarms,
          marks,
        });
        if (token.challenge)
          return await settleBladeChallenge(ctx, {
            nonce: token.nonce,
            challenge: token.challenge,
            won: sbChallengeWon(run.won, run.alarms, token.challenge),
            receipt: receiptOf(0),
            contracts: progressFrom(row).contracts,
          });
        const previous = progressFrom(row);
        const settled = settleSbRun(previous, run);
        const paid = await updateSilentBladeProgressForClaimRun(ctx.drizzle, ctx, {
          nonce: token.nonce,
          marks: settled.marks,
          elusiveTargets: settled.progress.elusiveTally - previous.elusiveTally,
          contracts: settled.progress.contracts,
        });
        // A simultaneous claim of this run paid it, or a newer run replaced it meanwhile.
        if (paid.rowsAffected === 0) return refusedForGood(REPLACED_RUN_MESSAGE);
        const paidAt = new Date();
        const dutyReward =
          token.level.kind === "daily" && run.won
            ? tdDailyReward(claimant.level)
            : null;
        // The elusive run could start only once this week and has just retired, so its
        // bounty pays once.
        const bounty =
          token.level.kind === "elusive" && run.won
            ? sbElusiveBounty(claimant.level)
            : null;
        const [duty] = await Promise.all([
          dutyReward
            ? updateUserDataForSilentBladeDuty(ctx.drizzle, ctx, {
                ryo: dutyReward.ryo,
                prestige: dutyReward.prestige,
                paidAt,
                dayStart: periodStart("daily", paidAt),
              })
            : undefined,
          bounty
            ? updateUserDataForSilentBladeBounty(ctx.drizzle, ctx, bounty)
            : undefined,
          bounty && bounty.villageTokens > 0 && claimant.villageId
            ? incrementVillageTokens(
                ctx.drizzle,
                bounty.villageTokens,
                claimant.villageId,
              )
            : undefined,
          insertSilentBladeClaimReceipt(ctx.drizzle, ctx, receiptOf(settled.marks)),
        ]);
        // The report pays only when no payout has happened yet this UTC day.
        const reward = duty && duty.rowsAffected > 0 ? dutyReward : null;
        if (reward && reward.villageTokens > 0 && claimant.villageId)
          await incrementVillageTokens(
            ctx.drizzle,
            reward.villageTokens,
            claimant.villageId,
          );
        const summary = run.won
          ? `Contract cleared: +${settled.marks.toLocaleString()} marks.`
          : token.level.kind === "elusive"
            ? "The elusive target slipped away. A new one arrives on Monday."
            : "Contract failed. Slip away and try again.";
        const update = bounty
          ? getElusiveBountyUserUpdate({ bounty, villageId: claimant.villageId })
          : getShadowDenReportUserUpdate({
              reward,
              villageId: claimant.villageId,
              paidAt,
            });
        const paidOut = reward ?? bounty;
        return {
          success: true,
          message: paidOut
            ? `${summary} ${reward ? "Daily Shadow Den report delivered" : "Elusive bounty paid"}: +${paidOut.ryo.toLocaleString()} ryo, +${paidOut.prestige} prestige${claimant.villageId ? ` and +${paidOut.villageTokens} tokens for your village` : ""}.`
            : summary,
          marksEarned: settled.marks,
          record: settled.isBest ? (settled.progress.contracts[run.key] ?? null) : null,
          unlocked: settled.unlocked,
          dailyReward: reward ?? undefined,
          bounty: bounty ?? undefined,
          userDelta: update.userDelta,
          userPatch: update.userPatch,
        };
      })();
      return withMinigameRestorePatch(response, restored.rowsAffected > 0);
    }),

  /** Buy the next level of a Shadow Den technique with marks. */
  train: protectedProcedure
    .meta({ mcp: { description: "Buy a Silent Blade Shadow Den technique" } })
    .use(ratelimitMiddleware)
    .input(z.object({ id: z.enum(SB_TRAINING) }))
    .output(
      baseServerResponse.extend({
        level: z.number().optional(),
        marksSpent: z.number().optional(),
      }),
    )
    .mutation(async ({ ctx, input }) => {
      const row = await findSilentBladeProgress(ctx.drizzle, ctx);
      const progress = progressFrom(row);
      const cost = sbTrainingCost(input.id, progress.training);
      if (cost === null) return errorResponse("That technique is already mastered.");
      if (!row || progress.marks < cost) return errorResponse("Not enough marks.");
      const level = progress.training[input.id] + 1;
      // The levels come from the snapshot above, so of two concurrent purchases by the
      // same account both pay while the later write keeps only its own level. The cost
      // stays on that account's own marks and support can restore it, so this stays a
      // readable check-then-write.
      const result = await updateSilentBladeProgressForTrain(ctx.drizzle, ctx, {
        cost,
        training: { ...progress.training, [input.id]: level },
      });
      if (result.rowsAffected === 0) return errorResponse("Not enough marks.");
      return {
        success: true,
        message: `${SB_TRAINING_INFO[input.id].name} is now level ${level}.`,
        level,
        marksSpent: cost,
      };
    }),

  /** The best verified clears of a daily or elusive contract, one per player. */
  getLeaderboard: cdnCachedProcedure
    .meta({
      mcp: { description: "Get a Silent Blade daily or elusive contract leaderboard" },
    })
    .input(
      z.object({
        level: sbRankedLevelSchema,
        limit: z.int().min(1).max(100).prefault(50),
      }),
    )
    .query(async ({ ctx, input }) =>
      listSilentBladeReceiptForGetLeaderboard(ctx.drizzle, {
        limit: input.limit,
        contract: sbLevelKey(input.level),
      }),
    ),

  /**
   * A week's village standings: every member's best clear of each daily contract scores
   * its stars for their village, and the elusive contract's stars count double. Also the
   * week before's settlement, naming the villages that won its prize.
   */
  getVillageStandings: cdnCachedProcedure
    .meta({ mcp: { description: "Get the Silent Blade weekly village standings" } })
    .input(
      z.object({
        week: z.iso
          .date()
          .refine(
            (week) => getUtcWeekKey(new Date(`${week}T00:00:00.000Z`)) === week,
            "A week is named by its Monday.",
          ),
      }),
    )
    .query(async ({ ctx, input }) => {
      const before = getUtcDayKey(addDays(new Date(`${input.week}T00:00:00.000Z`), -7));
      const [villages, previous] = await Promise.all([
        listSilentBladeVillageStandings(ctx.drizzle, {
          ...silentBladeWeekContracts(input.week),
          points: SB_VILLAGE_POINTS,
        }),
        findSilentBladeVillageWeek(ctx.drizzle, before),
      ]);
      return { villages, previous: previous ?? null };
    }),
});

/** Why a run that is no longer the caller's active one cannot be claimed. */
const REPLACED_RUN_MESSAGE =
  "This contract was already claimed or replaced by a newer one, so it can no longer be claimed.";

/** A refusal the same claim can never overcome; the client discards the run. */
const refusedForGood = (message: string) => ({
  ...errorResponse(message),
  permanent: true,
});

/**
 * The contract of an active `win_silent_blade` objective the player stands on, or why it
 * cannot start. The objective's location is the one rolled for this player.
 */
const findBladeChallenge = (
  user: UserWithRelations | undefined,
  request: QuestChallengeRequest,
) => {
  if (!user) return { message: "User not found." };
  const found = findQuestChallenge(user, request, "win_silent_blade");
  if (!found || found.done || !found.available)
    return { message: "This contract is not an open objective of your active quests." };
  const { objective } = found;
  if (!found.atLocation)
    return {
      message: objective.hideLocation
        ? "You are not at this position."
        : `Travel to sector ${objective.sector} at [${objective.longitude}, ${objective.latitude}] to take this contract.`,
    };
  return {
    level: {
      kind: "contract" as const,
      region: objective.region,
      index: objective.contract - 1,
    },
    challenge: { ...request, ghost: objective.ghost },
  };
};

/**
 * Settle a replayed quest challenge run. A win records its objective in the player's
 * quest trackers; win or lose, the run then retires without paying marks, setting a
 * record or delivering the daily report, and its receipt answers a retry. The objective
 * is recorded before the run retires, so a claim that fails in between is retried in full.
 */
const settleBladeChallenge = async (
  ctx: { drizzle: DrizzleClient; userId: string },
  input: {
    nonce: string;
    challenge: QuestChallengeRequest & { ghost: boolean };
    won: boolean;
    receipt: Parameters<typeof insertSilentBladeClaimReceipt>[2];
    contracts: SbProgress["contracts"];
  },
) => {
  const { nonce, challenge, won } = input;
  const recorded = won
    ? await recordQuestChallengeWin({
        client: ctx.drizzle,
        userId: ctx.userId,
        challenge,
        task: "win_silent_blade",
        runIsActive: silentBladeRunIsActive(ctx.drizzle, ctx, nonce),
      })
    : { ok: true as const };
  if (!recorded.ok) return errorResponse(recorded.message);
  const { completedFor, battle } = recorded;
  const settled = await updateSilentBladeProgressForClaimRun(ctx.drizzle, ctx, {
    nonce,
    marks: 0,
    elusiveTargets: 0,
    contracts: input.contracts,
  });
  // A simultaneous claim of this run settled it; the objective it completed stays done.
  if (settled.rowsAffected === 0 && !completedFor)
    return refusedForGood(REPLACED_RUN_MESSAGE);
  if (settled.rowsAffected > 0)
    await insertSilentBladeClaimReceipt(ctx.drizzle, ctx, input.receipt);
  return {
    success: true,
    message: !won
      ? challenge.ghost && input.receipt.won
        ? "The camp saw you. This contract must be cleared without raising the alarm."
        : "The contract failed. Return to the position when you are ready."
      : completedFor
        ? "The contract is done. Continue the quest in your logbook."
        : "You cleared the camp, but this quest objective is no longer open.",
    marksEarned: 0,
    ...getQuestChallengeUserUpdate(completedFor, battle),
  };
};

/** Stored progress read through the same validation as the device's own. */
const progressFrom = (
  row:
    | { marks: number; training: unknown; contracts: unknown; elusiveTally: number }
    | undefined,
): SbProgress =>
  row
    ? parseSbProgress(
        JSON.stringify({
          marks: row.marks,
          training: row.training,
          contracts: row.contracts,
          elusiveTally: row.elusiveTally,
        }),
      )
    : parseSbProgress(null);
