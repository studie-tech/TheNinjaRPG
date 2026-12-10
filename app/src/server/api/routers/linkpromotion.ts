import { z } from "zod";
import { getPromotionUrlIssue } from "@/libs/linkPromotion";
import {
  closeOrphanedLinkPromotion,
  findLinkPromotionForReviewLinkPromotion,
  findLinkPromotionForSubmitLinkPromotion,
  insertLinkPromotionForSubmitLinkPromotion,
  listLinkPromotionForGetLinkPromotions,
  updateLinkPromotionForReviewLinkPromotion,
} from "@/queries/linkpromotion";
import { fetchUser } from "@/queries/profile";

import {
  baseServerResponse,
  createTRPCRouter,
  errorResponse,
  protectedProcedure,
} from "@/server/api/trpc";
import { offsetPage } from "@/server/utils/pagination";
import { prepareStaffAudit } from "@/server/utils/staffAudit";
import { canReviewLinkPromotions } from "@/utils/permissions";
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
      // Query 1
      const user = await fetchUser(ctx.drizzle, ctx.userId);
      // Query 2
      const { skip, cursorAfter } = offsetPage(input);
      const results = await listLinkPromotionForGetLinkPromotions(
        ctx.drizzle,
        user,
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
      const inserted = await insertLinkPromotionForSubmitLinkPromotion(
        ctx.drizzle,
        ctx,
        input,
      );
      if (!inserted.rowsAffected)
        return errorResponse("Account changed. Refresh and retry.");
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
      const receipt = await prepareStaffAudit(ctx.drizzle, {
        actorId: ctx.userId,
        actorRole: user.role,
        targetId: promotion.userId,
        kind: "LINK_PROMOTION_REWARD",
        sourceId: promotion.id,
        changes: [
          {
            field: "reputationPoints",
            effect: "delta",
            before: null,
            after: input.points,
          },
        ],
      });
      if (!receipt) {
        if (
          input.points === 0 &&
          (await closeOrphanedLinkPromotion(ctx.drizzle, input.id, ctx.userId))
            .rowsAffected
        )
          return { success: true, message: "Promotion closed without a reward" };
        return errorResponse("The account changed. Refresh and try again.");
      }
      // Claim review, credit and receipt together; no reward can outlive a failed review.
      const review = await updateLinkPromotionForReviewLinkPromotion(
        ctx.drizzle,
        input,
        ctx,
        receipt,
      );
      if (review.rowsAffected === 0)
        return errorResponse("Already reviewed or account changed");
      return { success: true, message: `Reward for ${promotion.url}` };
    }),
});
