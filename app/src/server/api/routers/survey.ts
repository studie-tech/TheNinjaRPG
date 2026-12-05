import { nanoid } from "nanoid";
import { z } from "zod";
import { getSurveySubmissionUserUpdate } from "@/deltas/survey";
import { fetchUser } from "@/queries/profile";
import {
  findSurvey,
  grantSurveyReward,
  insertSurvey,
  insertSurveyActionLog,
  insertSurveyResponse,
  listSurveyResponses,
  listSurveys,
  selectSurveySummary,
  selectUnansweredSurveys,
  setSurveyActive,
} from "@/queries/survey";
import {
  baseServerResponse,
  createTRPCRouter,
  errorResponse,
  protectedProcedure,
  serverError,
} from "@/server/api/trpc";
import { invalidateOpenSurveys } from "@/server/utils/caches/openSurveys";
import { isMysqlDuplicateKeyError, retryOnDeadlock } from "@/server/utils/mysqlErrors";
import { offsetPage } from "@/server/utils/pagination";
import { canManageSurveys } from "@/utils/permissions";
import { createSurveySchema, submitSurveySchema } from "@/validators/survey";
import { userDeltaResponseSchema } from "@/validators/userCache";

export const surveyRouter = createTRPCRouter({
  getSurveys: protectedProcedure
    .input(
      z.object({
        cursor: z.number().int().min(0).nullish(),
        limit: z.number().int().min(1).max(50).default(20),
      }),
    )
    .query(async ({ ctx, input }) => {
      const user = await fetchUser(ctx.drizzle, ctx.userId);
      const { skip, cursorAfter } = offsetPage(input);
      const data = await listSurveys(
        ctx.drizzle,
        ctx.userId,
        canManageSurveys(user.role),
        skip,
        input.limit,
      );
      return { data, nextCursor: cursorAfter(data) };
    }),
  create: protectedProcedure
    .input(createSurveySchema)
    .output(baseServerResponse)
    .mutation(async ({ ctx, input }) => {
      const user = await fetchUser(ctx.drizzle, ctx.userId);
      if (!canManageSurveys(user.role) || user.isBanned)
        return errorResponse("Only game owners can create surveys.");
      const id = nanoid();
      await insertSurvey(ctx.drizzle, id, input);
      const writes = await Promise.allSettled([
        invalidateOpenSurveys(),
        insertSurveyActionLog(ctx.drizzle, ctx.userId, id, "Created anonymous survey"),
      ]);
      const failed = writes.find((result) => result.status === "rejected");
      if (failed) throw failed.reason;
      return { success: true, message: "Survey created." };
    }),
  setActive: protectedProcedure
    .input(z.object({ id: z.string().min(1).max(191), isActive: z.boolean() }))
    .output(baseServerResponse)
    .mutation(async ({ ctx, input }) => {
      const user = await fetchUser(ctx.drizzle, ctx.userId);
      if (!canManageSurveys(user.role) || user.isBanned)
        return errorResponse("Only game owners can manage surveys.");
      const result = await setSurveyActive(ctx.drizzle, input.id, input.isActive);
      if (result.rowsAffected !== 1)
        return errorResponse("Survey not found or already in that state.");
      const writes = await Promise.allSettled([
        invalidateOpenSurveys(),
        insertSurveyActionLog(
          ctx.drizzle,
          ctx.userId,
          input.id,
          input.isActive ? "Reopened anonymous survey" : "Closed anonymous survey",
        ),
      ]);
      const failed = writes.find((result) => result.status === "rejected");
      if (failed) throw failed.reason;
      return {
        success: true,
        message: input.isActive ? "Survey reopened." : "Survey closed.",
      };
    }),
  submit: protectedProcedure
    .input(submitSurveySchema)
    .output(
      baseServerResponse
        .extend(userDeltaResponseSchema.shape)
        .extend({ hasUnansweredSurveys: z.boolean().optional() }),
    )
    .mutation(async ({ ctx, input }) => {
      const [user, prompt, remaining] = await Promise.all([
        fetchUser(ctx.drizzle, ctx.userId),
        findSurvey(ctx.drizzle, input.surveyId),
        selectUnansweredSurveys(ctx.drizzle, ctx.userId, input.surveyId),
      ]);
      if (user.isBanned)
        return errorResponse("You are banned and cannot answer surveys.");
      if (!prompt?.isActive)
        return errorResponse("This survey is closed or no longer available.");
      try {
        // A response INSERT and a balance UPDATE cannot share one statement. Rewarded
        // submissions commit both together; zero-reward responses need only the guarded INSERT.
        const saved = await retryOnDeadlock(() =>
          prompt.reputationReward === 0
            ? insertSurveyResponse(ctx.drizzle, ctx.userId, input).then(
                (result) => result.rowsAffected === 1,
              )
            : ctx.drizzle.transaction(async (tx) => {
                const response = await insertSurveyResponse(tx, ctx.userId, input);
                if (response.rowsAffected !== 1) return false;
                const credited = await grantSurveyReward(
                  tx,
                  ctx.userId,
                  prompt.reputationReward,
                );
                if (credited.rowsAffected !== 1)
                  throw new Error("Survey participant changed");
                return true;
              }),
        );
        if (!saved)
          return errorResponse("This survey is closed or no longer available.");
      } catch (error) {
        if (isMysqlDuplicateKeyError(error))
          return errorResponse("You have already answered this survey.");
        // Drizzle errors contain response text in SQL parameters. Do not send that text to telemetry.
        throw serverError(
          "INTERNAL_SERVER_ERROR",
          "Your survey response could not be saved. Please try again.",
        );
      }
      return {
        success: true,
        message: "Anonymous response submitted. Thank you!",
        ...getSurveySubmissionUserUpdate(prompt.reputationReward),
        hasUnansweredSurveys: remaining.length > 0,
      };
    }),
  getResponses: protectedProcedure
    .input(
      z.object({
        surveyId: z.string().min(1).max(191),
        cursor: z.number().int().min(0).nullish(),
        limit: z.number().int().min(1).max(50).default(20),
      }),
    )
    .query(async ({ ctx, input }) => {
      const user = await fetchUser(ctx.drizzle, ctx.userId);
      if (!canManageSurveys(user.role) || user.isBanned)
        throw serverError("FORBIDDEN", "Only game owners can read survey responses.");
      const { skip, cursorAfter } = offsetPage(input);
      const [data, summary] = await Promise.all([
        listSurveyResponses(ctx.drizzle, input.surveyId, skip, input.limit),
        selectSurveySummary(ctx.drizzle, input.surveyId),
      ]);
      return {
        data,
        nextCursor: cursorAfter(data),
        count: summary[0]?.count ?? 0,
        average: summary[0]?.average ?? null,
      };
    }),
});
