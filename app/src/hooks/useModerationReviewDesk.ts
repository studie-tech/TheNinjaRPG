import { api } from "@/app/_trpc/client";
import { useMutationFeedback } from "@/hooks/useMutationFeedback";
import type { MODERATION_REVIEW_RULES } from "@/validators/moderationReview";

/** Bind review reconciliation to the case and filters captured when the action starts. */
export const useModerationReviewDesk = (filters: ReviewFilters, id: string) => {
  const utils = api.useUtils();
  const feedback = useMutationFeedback();
  const reconcile = async (
    context: { filters: ReviewFilters; id: string } | undefined,
  ) => {
    if (!context) return;
    // New server-assigned review/attempt identities and eligibility require these bounded reads.
    await Promise.all([
      utils.reports.getModerationReviewCases.invalidate(context.filters),
      utils.reports.getModerationReviewCase.invalidate({ id: context.id }),
    ]);
  };
  const label = api.reports.labelModerationReviewCase.useMutation({
    onMutate: () => ({ filters, id }),
    onSuccess: async (result, _input, context) => {
      feedback.report(result);
      await reconcile(context);
    },
  });
  const shadow = api.reports.runModerationShadow.useMutation({
    onMutate: () => ({ filters, id }),
    onSuccess: async (result, _input, context) => {
      feedback.report(result);
      await reconcile(context);
    },
  });
  return { label, shadow, feedback: feedback.feedback };
};

type ReviewFilters = {
  rule: "all" | (typeof MODERATION_REVIEW_RULES)[number];
  days: 7 | 30 | 90;
  surface: "all" | "conversation" | "forum" | "profile" | "other";
  category: "all" | "disagreements" | "unlabeled";
};
