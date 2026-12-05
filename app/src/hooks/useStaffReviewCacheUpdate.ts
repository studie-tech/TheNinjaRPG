import { getQueryKey } from "@trpc/react-query";
import { api, type RouterOutputs } from "@/app/_trpc/client";
import { getSavedStaffReview } from "@/deltas/staffReviews";
import { useQueryCacheUpdate } from "@/hooks/useQueryCacheUpdate";
import type { UserReviewSchema } from "@/validators/reports";

/** Reconcile the player's exact review list and refresh owner analytics after a saved rating. */
export const useStaffReviewCacheUpdate = () => {
  const utils = api.useUtils();
  const reviews = useQueryCacheUpdate<RouterOutputs["reports"]["getUserStaffReviews"]>(
    getQueryKey(api.reports.getUserStaffReviews, undefined, "query"),
  );
  const updateReview = async (
    input: UserReviewSchema,
    snapshot: ReturnType<typeof reviews.prepareUpdate> | undefined,
  ) => {
    await Promise.all([
      snapshot
        ? reviews.updateCache(
            (current) => getSavedStaffReview(current, input),
            snapshot,
          )
        : utils.reports.getUserStaffReviews.invalidate(),
      utils.reports.getStaffReviewOverview.invalidate(),
      utils.reports.getStaffReviewFeedback.invalidate(),
    ]);
  };
  return { prepareReviewUpdate: reviews.prepareUpdate, updateReview };
};

/** Refresh both the owner's rating summaries and the selected staff member's feedback. */
export const useStaffReviewDeskRefresh = () => {
  const utils = api.useUtils();
  return () =>
    Promise.all([
      utils.reports.getStaffReviewOverview.invalidate(),
      utils.reports.getStaffReviewFeedback.invalidate(),
    ]);
};
