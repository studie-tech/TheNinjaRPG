import { z } from "zod";
import { getPromotionUrlIssue } from "@/libs/linkPromotion";
import {
  findLinkPromotionForReviewLinkPromotion,
  findLinkPromotionForSubmitLinkPromotion,
  insertLinkPromotionForSubmitLinkPromotion,
  listLinkPromotionForGetLinkPromotions,
  updateLinkPromotionForReviewLinkPromotion,
  updateUserDataForReviewLinkPromotion,
} from "@/queries/linkpromotion";
import { fetchUser, findUserRoleById } from "@/queries/profile";
import {
  baseServerResponse,
  createTRPCRouter,
  errorResponse,
  protectedProcedure,
  serverError,
} from "@/server/api/trpc";
import { offsetPage } from "@/server/utils/pagination";
import { missingUserMessage } from "@/server/utils/sentry";
import { canReviewLinkPromotions, getContentRole } from "@/utils/permissions";
import {
  linkPromotionReviewSchema,
  linkPromotionSchema,
} from "@/validators/linkPromotion";

export const linkPromotionRouter = createTRPCRouter({
  getLinkPromotions: protectedProcedure
    .input(
      z.object({
        cursor: z.number().nullish(),
        limit: z.number().min(1).max(500),
      }),
    )
    .query(async ({ ctx, input }) => {
      const user = await findUserRoleById(ctx.drizzle, ctx.userId);
      if (!user) throw serverError("NOT_FOUND", missingUserMessage(ctx.userId));
      const { skip, cursorAfter } = offsetPage(input);
      const results = await listLinkPromotionForGetLinkPromotions(
        ctx.drizzle,
        { role: getContentRole(user) },
        { userId: ctx.userId, limit: input.limit },
        skip,
      );
      const nextCursor = cursorAfter(results);
      return { data: results, nextCursor };
    }),

  submitLinkPromotion: protectedProcedure
    .input(linkPromotionSchema)
    .output(baseServerResponse)
    .mutation(async ({ ctx, input }) => {
      const issue = getPromotionUrlIssue(input.url);
      if (issue) return errorResponse(issue);
      // Query
      const result = await findLinkPromotionForSubmitLinkPromotion(ctx.drizzle, input);
      // Guard
      if (result) return errorResponse("URL already submitted");
      // Mutate
      await insertLinkPromotionForSubmitLinkPromotion(ctx.drizzle, ctx, input);
      return { success: true, message: "Submitted promotion for review" };
    }),

  reviewLinkPromotion: protectedProcedure
    .input(linkPromotionReviewSchema)
    .output(baseServerResponse)
    .mutation(async ({ ctx, input }) => {
      // Query
      const [user, promotion] = await Promise.all([
        fetchUser(ctx.drizzle, ctx.userId),
        findLinkPromotionForReviewLinkPromotion(ctx.drizzle, input),
      ]);
      // Guard
      if (!promotion) return errorResponse("Could not find link");
      if (promotion.reviewed) return errorResponse("Already reviewed");
      if (!canReviewLinkPromotions(user.role)) {
        return errorResponse("Cannot review promotion links");
      }
      // Mutate: claim the review first so the reward is granted once
      const review = await updateLinkPromotionForReviewLinkPromotion(
        ctx.drizzle,
        input,
        ctx,
      );
      if (review.rowsAffected !== 1) return errorResponse("Already reviewed");
      if (input.points > 0) {
        await updateUserDataForReviewLinkPromotion(ctx.drizzle, input, promotion);
      }
      return { success: true, message: `Reward for ${promotion.url}` };
    }),
});
