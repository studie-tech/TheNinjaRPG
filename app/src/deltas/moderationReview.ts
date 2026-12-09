import type { RouterOutputs } from "@/app/_trpc/client";
import type { moderationReview, moderationShadow } from "@/drizzle/schema";
import {
  moderationComparisonSignature,
  summarizeModerationEvaluation,
} from "@/libs/moderation/evaluation";
import { MODERATION_SHADOW_POLICY } from "@/validators/moderationReview";

type ReviewDetail = RouterOutputs["reports"]["getModerationReviewCase"];
type ReviewList = RouterOutputs["reports"]["getModerationReviewCases"];
export type ModerationReviewChange = {
  review?: typeof moderationReview.$inferSelect;
  shadow?: typeof moderationShadow.$inferSelect;
};

/** Apply a confirmed immutable label or finished attempt only to its matching evidence version. */
export const getSavedModerationReviewCase = (
  current: ReviewDetail,
  change: ModerationReviewChange,
): ReviewDetail | undefined => {
  const row = change.review ?? change.shadow;
  if (
    !current ||
    !row ||
    row.reportId !== current.id ||
    row.evidenceHash !== current.evidenceHash ||
    row.policyVersion !== MODERATION_SHADOW_POLICY
  )
    return undefined;
  if (change.review) {
    if (current.alreadyReviewed || current.labels.some((label) => label.id === row.id))
      return undefined;
    return {
      ...current,
      alreadyReviewed: true,
      labels: [change.review, ...current.labels],
    };
  }
  if (
    !change.shadow ||
    change.shadow.model !== current.shadowModel ||
    current.shadows.some(
      (shadow) =>
        shadow.policyVersion === row.policyVersion &&
        shadow.model === change.shadow?.model,
    )
  )
    return undefined;
  return { ...current, shadows: [change.shadow, ...current.shadows] };
};

/** Update one visible cohort row and its aggregate comparison without rebuilding report evidence. */
export const getSavedModerationReviewCases = (
  current: ReviewList,
  before: ReviewDetail | undefined,
  change: ModerationReviewChange,
  filters: { rule: string; category: string },
): ReviewList | undefined => {
  if (!before || current.policyVersion !== MODERATION_SHADOW_POLICY) return undefined;
  const after = getSavedModerationReviewCase(before, change);
  if (!after) return undefined;
  const previous = comparison(before);
  const next = comparison(after);
  const row = current.cases.find((entry) => entry.id === before.id);
  // Missing rows and concurrent labels/results require a fresh bounded cohort.
  if (
    !row ||
    row.evidenceHash !== before.evidenceHash ||
    row.labelCount !== previous.labels.length ||
    row.shadow?.state !== previous.shadow?.state ||
    row.comparisonSignature !== moderationComparisonSignature(previous)
  )
    return undefined;
  const selected = (entry: ReturnType<typeof comparison>) =>
    filters.rule === "all" ||
    entry.labels.some((label) => label.rule === filters.rule) ||
    entry.shadow?.rule === filters.rule;
  if (!selected(previous)) return undefined;
  const oldCounts = summarizeModerationEvaluation(selected(previous) ? [previous] : []);
  const newCounts = summarizeModerationEvaluation(selected(next) ? [next] : []);
  const evaluation = { ...current.evaluation };
  for (const key of Object.keys(evaluation) as (keyof typeof evaluation)[]) {
    evaluation[key] += newCounts[key] - oldCounts[key];
    if (evaluation[key] < 0) return undefined;
  }
  return {
    ...current,
    evaluation,
    cases: current.cases.flatMap((entry) =>
      entry.id !== before.id
        ? [entry]
        : !selected(next) || (filters.category === "unlabeled" && next.labels.length)
          ? []
          : [
              {
                ...entry,
                labelCount: next.labels.length,
                comparisonSignature: moderationComparisonSignature(next),
                shadow: next.shadow ? { state: next.shadow.state } : undefined,
              },
            ],
    ),
  };
};

/** Compare only the active policy and evidence model represented by the case detail. */
const comparison = (detail: NonNullable<ReviewDetail>) => ({
  evidenceHash: detail.evidenceHash,
  labels: detail.labels.filter(
    (label) => label.policyVersion === MODERATION_SHADOW_POLICY,
  ),
  shadow: detail.shadows.find(
    (shadow) =>
      shadow.policyVersion === MODERATION_SHADOW_POLICY &&
      shadow.model === detail.shadowModel,
  ),
});
