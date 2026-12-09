import { nanoid } from "nanoid";
import { z } from "zod";
import { OPENAI_MODERATION_MODEL } from "@/drizzle/constants";
import { env } from "@/env/server.mjs";
import {
  constrainShadowDecision,
  moderationReviewSnapshot,
  shadowEvidenceGate,
  summarizeModerationEvaluation,
} from "@/libs/moderation/review";
import { moderationSurface } from "@/libs/moderation/stats";
import { generateShadowModerationDecision } from "@/libs/moderator";
import {
  claimModerationShadow,
  findModerationReviewReport,
  finishModerationShadow,
  insertModerationReview,
  listModerationDecisionMakers,
  listModerationLabels,
  listModerationReviewCases,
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
      const ids = readable.map((report) => report.id);
      const [labels, shadows] = ids.length
        ? await Promise.all([
            listModerationLabels(ctx.drizzle, ids),
            listModerationShadows(ctx.drizzle, ids),
          ])
        : [[], []];
      const cases = readable.map((report) => {
        const snapshot = moderationReviewSnapshot(report);
        const { evidenceHash } = snapshot;
        const shadowModel = shadowEvidenceGate(snapshot.evidence)
          ? "deterministic-evidence-gate"
          : OPENAI_MODERATION_MODEL;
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
          .map(({ labels: _, evidenceHash: __, ...row }) => row),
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
    .output(baseServerResponse)
    .mutation(async ({ ctx, input }) => {
      const user = await fetchUser(ctx.drizzle, ctx.userId);
      if (user.isBanned || !canBanUsers(user))
        return errorResponse("Only moderation staff can label evaluation cases");
      const [report, makers] = await Promise.all([
        findModerationReviewReport(ctx.drizzle, input.id),
        listModerationDecisionMakers(ctx.drizzle, input.id),
      ]);
      if (
        !report ||
        !canSeeReport(user, report) ||
        !canEvaluateModerationCase(user, report)
      )
        return errorResponse("Case is unavailable for independent review");
      if (
        report.reporterUserId === user.userId ||
        report.reportedUserId === user.userId ||
        makers.some((row) => row.userId === user.userId)
      )
        return errorResponse(
          "The reporter, subject and prior decision makers must recuse themselves",
        );
      if (moderationReviewSnapshot(report).evidenceHash !== input.evidenceHash)
        return errorResponse("Evidence changed. Reload this case before reviewing.");
      try {
        const result = await retryOnDeadlock(() =>
          insertModerationReview(ctx.drizzle, report, {
            id: nanoid(),
            reportId: report.id,
            reviewerId: user.userId,
            evidenceHash: input.evidenceHash,
            policyVersion: MODERATION_SHADOW_POLICY,
            outcome: input.outcome,
            rule: input.rule,
            rationale: input.rationale,
          }),
        );
        if (!result.rowsAffected)
          return errorResponse("Case or review eligibility changed. Reload and retry.");
      } catch (error) {
        if (isMysqlDuplicateKeyError(error))
          return errorResponse(
            "You already reviewed this evidence version. Your original label is retained.",
          );
        throw error;
      }
      return {
        success: true,
        message: "Independent review recorded. No player action was taken.",
      };
    }),
  runModerationShadow: protectedProcedure
    .input(
      z.object({
        id: z.string().min(1).max(191),
        evidenceHash: z.string().regex(/^[a-f0-9]{64}$/),
      }),
    )
    .output(baseServerResponse)
    .mutation(async ({ ctx, input }) => {
      const user = await fetchUser(ctx.drizzle, ctx.userId);
      if (user.isBanned || !canBanUsers(user))
        return errorResponse("Only moderation staff can run shadow evaluation");
      if (env.MODERATION_SHADOW_ENABLED !== "true")
        return errorResponse("Shadow evaluation is disabled by the operator");
      const report = await findModerationReviewReport(ctx.drizzle, input.id);
      if (
        !report ||
        !canSeeReport(user, report) ||
        !canEvaluateModerationCase(user, report)
      )
        return errorResponse("Case is unavailable for shadow evaluation");
      const snapshot = moderationReviewSnapshot(report);
      if (snapshot.evidenceHash !== input.evidenceHash)
        return errorResponse("Evidence changed. Reload this case before evaluating.");
      if (!(await claimModerationShadowBudget(user.userId)))
        return errorResponse("Shadow evaluation limit reached. Try again later.");
      const gate = shadowEvidenceGate(snapshot.evidence);
      const id = nanoid();
      try {
        const claim = await retryOnDeadlock(() =>
          claimModerationShadow(ctx.drizzle, report, {
            id,
            reportId: report.id,
            requestedById: user.userId,
            evidenceHash: snapshot.evidenceHash,
            policyVersion: MODERATION_SHADOW_POLICY,
            model: gate ? "deterministic-evidence-gate" : OPENAI_MODERATION_MODEL,
          }),
        );
        if (!claim.rowsAffected)
          return errorResponse("Case or account changed. Reload and retry.");
      } catch (error) {
        if (isMysqlDuplicateKeyError(error))
          return errorResponse(
            "This evidence and policy already have a shadow attempt. Refresh to see its result.",
          );
        throw error;
      }
      try {
        const decision =
          gate ??
          constrainShadowDecision(
            report.system,
            await generateShadowModerationDecision(snapshot.evidence),
          );
        await finishModerationShadow(ctx.drizzle, id, {
          state: "COMPLETE",
          ...decision,
        });
        return {
          success: true,
          message: "Shadow result recorded. No player action was taken.",
        };
      } catch {
        await finishModerationShadow(ctx.drizzle, id, {
          state: "ERROR",
          disposition: null,
          rule: null,
          reasoning:
            "Evaluation failed. Independent staff review remains available. The attempt is retained to prevent duplicate charges.",
        });
        return errorResponse(
          "Shadow evaluation failed. Refresh to see the retained attempt; no player action was taken.",
        );
      }
    }),
};
