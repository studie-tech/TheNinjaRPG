import type { RouterOutputs } from "@/app/_trpc/client";
import type { UserReviewSchema } from "@/validators/reports";

/** Replace one staff rating after a confirmed save, preserving every other submission. */
export const getSavedStaffReview = (
  current: RouterOutputs["reports"]["getUserStaffReviews"],
  input: UserReviewSchema,
) => [
  ...current.filter((review) => review.targetUserId !== input.staffUserId),
  { targetUserId: input.staffUserId, positive: input.positive, review: input.review },
];
