import { hashKey } from "@tanstack/react-query";
import { getQueryKey } from "@trpc/react-query";
import { api, type RouterOutputs } from "@/app/_trpc/client";
import {
  getSavedModerationReviewCase,
  getSavedModerationReviewCases,
} from "@/deltas/moderationReview";
import { useMutationFeedback } from "@/hooks/useMutationFeedback";
import { useQueryCacheUpdate } from "@/hooks/useQueryCacheUpdate";
import type { MODERATION_REVIEW_RULES } from "@/validators/moderationReview";

/** Bind review reconciliation to the case, filters and settled revisions captured at action start. */
export const useModerationReviewDesk = (filters: ReviewFilters, id: string) => {
  const utils = api.useUtils();
  const feedback = useMutationFeedback();
  const list = useQueryCacheUpdate<
    RouterOutputs["reports"]["getModerationReviewCases"]
  >(getQueryKey(api.reports.getModerationReviewCases, filters, "query"));
  const detail = useQueryCacheUpdate<
    RouterOutputs["reports"]["getModerationReviewCase"]
  >(getQueryKey(api.reports.getModerationReviewCase, { id }, "query"));
  const prepare = () => {
    const detailSnapshot = detail.prepareUpdate();
    return {
      list: list.prepareUpdate(),
      detail: detailSnapshot,
      before:
        detailSnapshot.revision === undefined
          ? undefined
          : utils.reports.getModerationReviewCase.getData({ id }),
      filters,
    };
  };
  const reconcile = async (
    result: RouterOutputs["reports"]["labelModerationReviewCase"],
    context: ReturnType<typeof prepare> | undefined,
  ) => {
    feedback.report(result);
    if (!context || (!result.change && !result.reconcile && !result.success)) return;
    const change = result.change;
    const patchedKey = hashKey(context.list.key);
    await Promise.all([
      list.updateCache(
        change
          ? (current) =>
              getSavedModerationReviewCases(
                current,
                context.before,
                change,
                context.filters,
              )
          : undefined,
        context.list,
      ),
      detail.updateCache(
        change ? (current) => getSavedModerationReviewCase(current, change) : undefined,
        context.detail,
      ),
      utils.reports.getModerationReviewCases.invalidate(undefined, {
        predicate: (query) => hashKey(query.queryKey) !== patchedKey,
      }),
    ]);
  };
  const label = api.reports.labelModerationReviewCase.useMutation({
    onMutate: prepare,
    onSuccess: (result, _input, context) => reconcile(result, context),
    onError: (_error, _input, context) =>
      reconcile(
        {
          success: false,
          message: "Could not confirm the saved review. Reloading this case.",
          reconcile: true,
        },
        context,
      ),
  });
  const shadow = api.reports.runModerationShadow.useMutation({
    onMutate: prepare,
    onSuccess: (result, _input, context) => reconcile(result, context),
    onError: (_error, _input, context) =>
      reconcile(
        {
          success: false,
          message: "Could not confirm the shadow attempt. Reloading this case.",
          reconcile: true,
        },
        context,
      ),
  });
  return { label, shadow, feedback: feedback.feedback };
};

type ReviewFilters = {
  rule: "all" | (typeof MODERATION_REVIEW_RULES)[number];
  days: 7 | 30 | 90;
  surface: "all" | "conversation" | "forum" | "profile" | "other";
  category: "all" | "disagreements" | "unlabeled";
};
