import { nanoid } from "nanoid";
import { z } from "zod";
import type { ModerationReviewChange } from "@/deltas/moderationReview";
import { OPENAI_MODERATION_MODEL } from "@/drizzle/constants";
import type { moderationReview, moderationShadow } from "@/drizzle/schema";
import { env } from "@/env/server.mjs";
import {
  moderationComparisonSignature,
  summarizeModerationEvaluation,
} from "@/libs/moderation/evaluation";
import {
  constrainShadowDecision,
  moderationReviewSnapshot,
  shadowEvidenceGate,
} from "@/libs/moderation/review";
import { moderationSurface } from "@/libs/moderation/stats";
import { generateShadowModerationDecision } from "@/libs/moderator";
import {
  claimModerationShadow,
  findModerationReviewReport,
  finishModerationShadow,
  insertModerationReview,
  listModerationDecisionMakers,
  listModerationLabelSummaries,
  listModerationLabels,
  listModerationReviewCases,
  listModerationShadowSummaries,
  listModerationShadows,
} from "@/queries/moderationReview";
import { fetchUser } from "@/queries/profile";
import {
  baseServerResponse,
  errorResponse,
  protectedProcedure,
  serverError,
} from "@/server/api/trpc";
import { claimModerationShadowBudget } from "@/server/utils/moderationShadow";
import { isMysqlDuplicateKeyError, retryOnDeadlock } from "@/server/utils/mysqlErrors";
import {
  canBanUsers,
  canEvaluateModerationCase,
  canSeeReport,
} from "@/utils/permissions";
import { withRetry } from "@/utils/retry";
import { getUtcDayWindowStart } from "@/utils/time";
import {
  MODERATION_REVIEW_OUTCOMES,
  MODERATION_REVIEW_RULES,
  MODERATION_SHADOW_POLICY,
} from "@/validators/moderationReview";

export const moderationReviewProcedures = {
  getModerationReviewCases: protectedProcedure
    .input(
      z.object({
        days: z.union([z.literal(7), z.literal(30), z.literal(90)]).default(30),
        surface: z
          .enum(["all", "conversation", "forum", "profile", "other"])
          .default("all"),
        rule: z.enum(["all", ...MODERATION_REVIEW_RULES]).default("all"),
        category: z
          .enum(["all", "disagreements", "unlabeled"])
          .default("disagreements"),
      }),
    )
    .query(async ({ ctx, input }) => {
      const user = await fetchUser(ctx.drizzle, ctx.userId);
      if (user.isBanned || !canBanUsers(user))
        throw serverError(
          "FORBIDDEN",
          "Only moderation staff can review evaluation cases",
        );
      const now = new Date();
      const reports = await listModerationReviewCases(
        ctx.drizzle,
        getUtcDayWindowStart(input.days, now),
        now,
        input.surface,
      );
      const readable = reports.filter(
        (report) =>
          canSeeReport(user, report) &&
          (input.surface === "all" ||
            moderationSurface(report.system) === input.surface),
      );
      const snapshots = readable.map((report) => {
        const snapshot = moderationReviewSnapshot(report);
        return {
          report,
          id: report.id,
          evidenceHash: snapshot.evidenceHash,
          shadowModel: shadowEvidenceGate(snapshot.evidence)
            ? "deterministic-evidence-gate"
            : OPENAI_MODERATION_MODEL,
        };
      });
      const [labels, shadows] = snapshots.length
        ? await Promise.all([
            listModerationLabelSummaries(ctx.drizzle, snapshots),
            listModerationShadowSummaries(ctx.drizzle, snapshots),
          ])
        : [[], []];
      const cases = snapshots.map(({ report, evidenceHash, shadowModel }) => {
        const currentLabels = labels.filter(
          (row) =>
            row.reportId === report.id &&
            row.evidenceHash === evidenceHash &&
            row.policyVersion === MODERATION_SHADOW_POLICY,
        );
        const shadow = shadows.find(
          (row) =>
            row.reportId === report.id &&
            row.evidenceHash === evidenceHash &&
            row.policyVersion === MODERATION_SHADOW_POLICY &&
            row.model === shadowModel,
        );
        const disagreement =
          report.status !== "UNVIEWED" &&
          !!report.predictedAt &&
          !!report.promptVersion &&
          !!report.predictedStatus &&
          report.predictedStatus !== "UNVIEWED" &&
          (report.predictedStatus === "REPORT_CLEARED") !==
            (report.status === "REPORT_CLEARED");
        return {
          id: report.id,
          system: report.system,
          status: report.status,
          createdAt: report.createdAt,
          predictedStatus: report.predictedStatus,
          promptVersion: report.promptVersion,
          disagreement,
          evidenceHash,
          labelCount: currentLabels.length,
          comparisonSignature: moderationComparisonSignature({
            labels: currentLabels,
            shadow,
          }),
          labels: currentLabels.map((row) => ({
            evidenceHash: row.evidenceHash,
            outcome: row.outcome,
            rule: row.rule,
          })),
          shadow,
        };
      });
      const selectedCases = cases.filter(
        (row) =>
          input.rule === "all" ||
          row.labels.some((label) => label.rule === input.rule) ||
          row.shadow?.rule === input.rule,
      );
      return {
        cases: selectedCases
          .filter(
            (row) =>
              input.category === "all" ||
              (input.category === "disagreements" ? row.disagreement : !row.labelCount),
          )
          .map(({ labels: _, shadow, ...row }) => ({
            ...row,
            shadow: shadow ? { state: shadow.state } : undefined,
          })),
        evaluation: summarizeModerationEvaluation(selectedCases),
        policyVersion: MODERATION_SHADOW_POLICY,
        enabled: env.MODERATION_SHADOW_ENABLED === "true",
        truncated: reports.length === 200,
      };
    }),
  getModerationReviewCase: protectedProcedure
    .input(z.object({ id: z.string().min(1).max(191) }))
    .query(async ({ ctx, input }) => {
      const user = await fetchUser(ctx.drizzle, ctx.userId);
      if (user.isBanned || !canBanUsers(user))
        throw serverError(
          "FORBIDDEN",
          "Only moderation staff can review evaluation cases",
        );
      const report = await findModerationReviewReport(ctx.drizzle, input.id);
      if (!report || !canSeeReport(user, report)) return null;
      const [makers, labels, shadows] = await Promise.all([
        listModerationDecisionMakers(ctx.drizzle, report.id),
        listModerationLabels(ctx.drizzle, [report.id]),
        listModerationShadows(ctx.drizzle, [report.id]),
      ]);
      const snapshot = moderationReviewSnapshot(report);
      const canRunShadow = canEvaluateModerationCase(user, report);
      const eligible =
        canRunShadow &&
        report.reporterUserId !== user.userId &&
        report.reportedUserId !== user.userId &&
        !makers.some((row) => row.userId === user.userId);
      return {
        id: report.id,
        status: report.status,
        system: report.system,
        ...snapshot,
        shadowModel: shadowEvidenceGate(snapshot.evidence)
          ? "deterministic-evidence-gate"
          : OPENAI_MODERATION_MODEL,
        eligible,
        canRunShadow,
        labels: labels.filter((row) => row.evidenceHash === snapshot.evidenceHash),
        shadows: shadows.filter((row) => row.evidenceHash === snapshot.evidenceHash),
        alreadyReviewed: labels.some(
          (row) =>
            row.evidenceHash === snapshot.evidenceHash &&
            row.reviewerId === user.userId &&
            row.policyVersion === MODERATION_SHADOW_POLICY,
        ),
        originalPrediction: {
          status: report.predictedStatus,
          model: report.predictionModel,
          promptVersion: report.promptVersion,
        },
        enabled: env.MODERATION_SHADOW_ENABLED === "true",
      };
    }),
  labelModerationReviewCase: protectedProcedure
    .input(
      z
        .object({
          id: z.string().min(1).max(191),
          evidenceHash: z.string().regex(/^[a-f0-9]{64}$/),
          outcome: z.enum(MODERATION_REVIEW_OUTCOMES),
          rule: z.enum(MODERATION_REVIEW_RULES),
          rationale: z.string().trim().min(20).max(4000),
        })
        .refine((value) => value.outcome !== "VIOLATION" || value.rule !== "NONE", {
          message: "Select the violated rule.",
        }),
    )
    .output(
      baseServerResponse.extend({
        change: z.custom<ModerationReviewChange>().optional(),
        reconcile: z.boolean().optional(),
      }),
    )
    .mutation(async ({ ctx, input }) => {
      const [user, report, makers] = await Promise.all([
        fetchUser(ctx.drizzle, ctx.userId),
        findModerationReviewReport(ctx.drizzle, input.id),
        listModerationDecisionMakers(ctx.drizzle, input.id),
      ]);
      if (user.isBanned || !canBanUsers(user))
        return {
          ...errorResponse("Only moderation staff can label evaluation cases"),
          reconcile: true,
        };
      if (
        !report ||
        !canSeeReport(user, report) ||
        !canEvaluateModerationCase(user, report)
      )
        return {
          ...errorResponse("Case is unavailable for independent review"),
          reconcile: true,
        };
      if (
        report.reporterUserId === user.userId ||
        report.reportedUserId === user.userId ||
        makers.some((row) => row.userId === user.userId)
      )
        return {
          ...errorResponse(
            "The reporter, subject and prior decision makers must recuse themselves",
          ),
          reconcile: true,
        };
      if (moderationReviewSnapshot(report).evidenceHash !== input.evidenceHash)
        return {
          ...errorResponse("Evidence changed. Reload this case before reviewing."),
          reconcile: true,
        };
      const review: typeof moderationReview.$inferSelect = {
        id: nanoid(),
        reportId: report.id,
        reviewerId: user.userId,
        evidenceHash: input.evidenceHash,
        policyVersion: MODERATION_SHADOW_POLICY,
        outcome: input.outcome,
        rule: input.rule,
        rationale: input.rationale,
        createdAt: new Date(),
      };
      try {
        const result = await retryOnDeadlock(() =>
          insertModerationReview(ctx.drizzle, report, review),
        );
        if (!result.rowsAffected)
          return {
            ...errorResponse("Case or review eligibility changed. Reload and retry."),
            reconcile: true,
          };
      } catch (error) {
        if (isMysqlDuplicateKeyError(error))
          return {
            ...errorResponse(
              "You already reviewed this evidence version. Your original label is retained.",
            ),
            reconcile: true,
          };
        throw error;
      }
      return {
        success: true,
        message: "Independent review recorded. No player action was taken.",
        change: { review },
      };
    }),
  runModerationShadow: protectedProcedure
    .input(
      z.object({
        id: z.string().min(1).max(191),
        evidenceHash: z.string().regex(/^[a-f0-9]{64}$/),
      }),
    )
    .output(
      baseServerResponse.extend({
        change: z.custom<ModerationReviewChange>().optional(),
        reconcile: z.boolean().optional(),
      }),
    )
    .mutation(async ({ ctx, input }) => {
      if (env.MODERATION_SHADOW_ENABLED !== "true")
        return errorResponse("Shadow evaluation is disabled by the operator");
      const [user, report] = await Promise.all([
        fetchUser(ctx.drizzle, ctx.userId),
        findModerationReviewReport(ctx.drizzle, input.id),
      ]);
      if (user.isBanned || !canBanUsers(user))
        return {
          ...errorResponse("Only moderation staff can run shadow evaluation"),
          reconcile: true,
        };
      if (
        !report ||
        !canSeeReport(user, report) ||
        !canEvaluateModerationCase(user, report)
      )
        return {
          ...errorResponse("Case is unavailable for shadow evaluation"),
          reconcile: true,
        };
      const snapshot = moderationReviewSnapshot(report);
      if (snapshot.evidenceHash !== input.evidenceHash)
        return {
          ...errorResponse("Evidence changed. Reload this case before evaluating."),
          reconcile: true,
        };
      if (!(await claimModerationShadowBudget(user.userId)))
        return errorResponse("Shadow evaluation limit reached. Try again later.");
      const gate = shadowEvidenceGate(snapshot.evidence);
      const id = nanoid();
      const shadow: typeof moderationShadow.$inferSelect = {
        id,
        reportId: report.id,
        requestedById: user.userId,
        evidenceHash: snapshot.evidenceHash,
        policyVersion: MODERATION_SHADOW_POLICY,
        model: gate ? "deterministic-evidence-gate" : OPENAI_MODERATION_MODEL,
        state: "PENDING",
        disposition: null,
        rule: null,
        reasoning: null,
        createdAt: new Date(),
        completedAt: null,
      };
      try {
        const claim = await retryOnDeadlock(() =>
          claimModerationShadow(ctx.drizzle, report, shadow),
        );
        if (!claim.rowsAffected)
          return {
            ...errorResponse("Case or account changed. Reload and retry."),
            reconcile: true,
          };
      } catch (error) {
        if (isMysqlDuplicateKeyError(error))
          return {
            ...errorResponse(
              "This evidence and policy already have a shadow attempt. Refresh to see its result.",
            ),
            reconcile: true,
          };
        throw error;
      }
      try {
        const decision =
          gate ??
          constrainShadowDecision(
            report.system,
            await generateShadowModerationDecision(snapshot.evidence),
          );
        Object.assign(shadow, {
          state: "COMPLETE",
          ...decision,
          completedAt: new Date(),
        });
      } catch {
        Object.assign(shadow, {
          state: "ERROR",
          disposition: null,
          rule: null,
          reasoning:
            "Evaluation failed. Independent staff review remains available. The attempt is retained to prevent duplicate charges.",
          completedAt: new Date(),
        });
      }
      try {
        // The attempt/state guard makes retries safe even when the first response was lost.
        const finished = await withRetry(() =>
          finishModerationShadow(ctx.drizzle, id, shadow),
        );
        if (!finished.rowsAffected)
          return {
            ...errorResponse("Shadow attempt changed. Reload to see its result."),
            reconcile: true,
          };
        return {
          success: shadow.state === "COMPLETE",
          message:
            shadow.state === "COMPLETE"
              ? "Shadow result recorded. No player action was taken."
              : "Shadow evaluation failed. The attempt is retained; no player action was taken.",
          change: { shadow },
          reconcile: false,
        };
      } catch {
        return {
          ...errorResponse(
            "Could not confirm the shadow result. Refresh this case to check the retained attempt.",
          ),
          reconcile: true,
        };
      }
    }),
};
