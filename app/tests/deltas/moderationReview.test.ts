import { describe, expect, it } from "bun:test";
import { QueryClient } from "@tanstack/react-query";
import type { RouterOutputs } from "@/app/_trpc/client";
import {
  getSavedModerationReviewCase,
  getSavedModerationReviewCases,
  type ModerationReviewChange,
} from "@/deltas/moderationReview";
import {
  moderationComparisonSignature,
  summarizeModerationEvaluation,
} from "@/libs/moderation/evaluation";
import { prepareQueryUpdate, updateQueryCache } from "@/utils/queryCache";
import { MODERATION_SHADOW_POLICY } from "@/validators/moderationReview";

const hash = "a".repeat(64);
const before: NonNullable<RouterOutputs["reports"]["getModerationReviewCase"]> = {
  id: "case",
  status: "REPORT_CLEARED",
  system: "conversation_comment",
  evidence: {
    surface: "conversation_comment",
    visibility: "public",
    sourceId: "case",
    reportedAuthorId: "subject",
    target: { content: "Target text" },
    reporterAllegation: undefined,
    conversation: [],
    linkDestinations: [],
    evidenceLimitations: [],
  },
  evidenceHash: hash,
  shadowModel: "model",
  eligible: true,
  canRunShadow: true,
  labels: [],
  shadows: [],
  alreadyReviewed: false,
  enabled: true,
  originalPrediction: {
    status: "OFFICIAL_WARNING",
    model: "original",
    promptVersion: "v1",
  },
};
const review: NonNullable<ModerationReviewChange["review"]> = {
  id: "review",
  reportId: "case",
  reviewerId: "staff",
  evidenceHash: hash,
  policyVersion: MODERATION_SHADOW_POLICY,
  outcome: "VIOLATION",
  rule: "HARASSMENT",
  rationale: "Attributable targeted harassment",
  createdAt: new Date(),
};
const shadow: NonNullable<ModerationReviewChange["shadow"]> = {
  id: "attempt",
  reportId: "case",
  requestedById: "staff",
  evidenceHash: hash,
  policyVersion: MODERATION_SHADOW_POLICY,
  model: "model",
  state: "COMPLETE",
  disposition: "REVIEW",
  rule: "HARASSMENT",
  reasoning: "Attributable targeted harassment",
  createdAt: new Date(),
  completedAt: new Date(),
};
const list = (): RouterOutputs["reports"]["getModerationReviewCases"] => ({
  cases: [
    {
      id: "case",
      status: "REPORT_CLEARED",
      system: "conversation_comment",
      createdAt: new Date(),
      predictedStatus: "OFFICIAL_WARNING",
      promptVersion: "v1",
      disagreement: true,
      evidenceHash: hash,
      labelCount: 0,
      comparisonSignature: moderationComparisonSignature({ labels: [] }),
      shadow: undefined,
    },
  ],
  evaluation: summarizeModerationEvaluation([
    { evidenceHash: hash, labels: [], shadow: undefined },
  ]),
  policyVersion: MODERATION_SHADOW_POLICY,
  enabled: true,
  truncated: false,
});
const filters = { category: "all", rule: "all" };

describe("confirmed moderation review cache changes", () => {
  it("applies a saved label to settled list/detail keys without a read", async () => {
    const client = new QueryClient();
    const listKey = ["cases", filters];
    const detailKey = ["case", "case"];
    client.setQueryData(listKey, list());
    client.setQueryData(detailKey, before);
    const invalidations = { count: 0 };
    const unsubscribe = client.getQueryCache().subscribe((event) => {
      if (event.type === "updated" && event.action.type === "invalidate")
        invalidations.count++;
    });
    await Promise.all([
      updateQueryCache(
        client,
        listKey,
        (current: ReturnType<typeof list>) =>
          getSavedModerationReviewCases(current, before, { review }, filters),
        { revision: prepareQueryUpdate(client, listKey) },
      ),
      updateQueryCache(
        client,
        detailKey,
        (current: typeof before | null) =>
          getSavedModerationReviewCase(current, { review }),
        { revision: prepareQueryUpdate(client, detailKey) },
      ),
    ]);
    expect(client.getQueryData<typeof before>(detailKey)).toMatchObject({
      alreadyReviewed: true,
      labels: [review],
    });
    expect(client.getQueryData<ReturnType<typeof list>>(listKey)).toMatchObject({
      cases: [{ labelCount: 1 }],
      evaluation: { labeled: 1, stale: 1, excluded: 0 },
    });
    expect(invalidations.count).toBe(0);
    unsubscribe();
    client.clear();
  });
  it("removes a newly labeled row from unlabeled cases but retains its cohort comparison", () => {
    expect(
      getSavedModerationReviewCases(
        list(),
        before,
        { review },
        { ...filters, category: "unlabeled" },
      ),
    ).toMatchObject({ cases: [], evaluation: { cases: 1, labeled: 1, stale: 1 } });
  });
  it("compares a confirmed shadow against the captured independent labels", () => {
    const detail = { ...before, labels: [review], alreadyReviewed: true };
    const current = list();
    current.cases[0]!.labelCount = 1;
    current.cases[0]!.comparisonSignature = moderationComparisonSignature({
      labels: [review],
    });
    current.evaluation = summarizeModerationEvaluation([
      { evidenceHash: hash, labels: [review], shadow: undefined },
    ]);
    expect(
      getSavedModerationReviewCases(current, detail, { shadow }, filters),
    ).toMatchObject({
      cases: [{ shadow: { state: "COMPLETE" } }],
      evaluation: { evaluated: 1, supportedReview: 1, stale: 0 },
    });
    expect(getSavedModerationReviewCase(detail, { shadow })?.shadows).toEqual([shadow]);
  });
  it("retains failed shadow attempts locally without inferring a clear outcome", () => {
    const failed = {
      ...shadow,
      state: "ERROR",
      disposition: null,
      rule: null,
    } as const;
    expect(
      getSavedModerationReviewCases(list(), before, { shadow: failed }, filters),
    ).toMatchObject({
      cases: [{ shadow: { state: "ERROR" } }],
      evaluation: { evaluated: 0, excluded: 1 },
    });
    expect(getSavedModerationReviewCase(before, { shadow: failed })?.shadows).toEqual([
      failed,
    ]);
  });
  it("adjusts the rule-selected comparison when a matching shadow rule becomes available", () => {
    const detail = { ...before, labels: [review], alreadyReviewed: true };
    const current = list();
    current.cases[0]!.labelCount = 1;
    current.cases[0]!.comparisonSignature = moderationComparisonSignature({
      labels: [review],
    });
    current.evaluation = summarizeModerationEvaluation([
      { evidenceHash: hash, labels: [review], shadow: undefined },
    ]);
    expect(
      getSavedModerationReviewCases(
        current,
        detail,
        { shadow },
        { ...filters, rule: "HARASSMENT" },
      ),
    ).toMatchObject({ evaluation: { cases: 1, evaluated: 1, supportedReview: 1 } });
  });
  it("requests reconciliation for changed evidence, missing rows and concurrent labels", () => {
    expect(
      getSavedModerationReviewCase(
        { ...before, evidenceHash: "b".repeat(64) },
        { review },
      ),
    ).toBeUndefined();
    expect(
      getSavedModerationReviewCases(
        { ...list(), cases: [] },
        before,
        { review },
        filters,
      ),
    ).toBeUndefined();
    const changed = list();
    changed.cases[0]!.labelCount = 1;
    expect(
      getSavedModerationReviewCases(changed, before, { review }, filters),
    ).toBeUndefined();
  });
});

it("reconciles equal-count label replacements even when unrelated cases keep counters positive", () => {
  const clear = { ...shadow, disposition: "CLEAR" as const, rule: "NONE" as const };
  const cachedLabels = [review];
  const freshLabels = [
    {
      ...review,
      id: "replacement",
      outcome: "NO_VIOLATION" as const,
      rule: "NONE" as const,
    },
  ];
  const current = list();
  current.cases[0] = {
    ...current.cases[0]!,
    labelCount: 1,
    shadow: { state: "COMPLETE" },
    comparisonSignature: moderationComparisonSignature({
      labels: cachedLabels,
      shadow: clear,
    }),
  };
  current.evaluation = summarizeModerationEvaluation([
    { evidenceHash: hash, labels: cachedLabels, shadow: clear },
    { evidenceHash: hash, labels: freshLabels, shadow: clear },
  ]);
  expect(
    getSavedModerationReviewCases(
      current,
      { ...before, labels: freshLabels, shadows: [clear] },
      { review: { ...review, id: "new-review" } },
      filters,
    ),
  ).toBeUndefined();
});

it("reconciles same-state replacement shadows and records the next comparison identity", () => {
  const current = list();
  current.cases[0] = {
    ...current.cases[0]!,
    shadow: { state: "COMPLETE" },
    comparisonSignature: moderationComparisonSignature({ labels: [], shadow }),
  };
  expect(
    getSavedModerationReviewCases(
      current,
      { ...before, shadows: [{ ...shadow, id: "replacement", disposition: "CLEAR" }] },
      { review },
      filters,
    ),
  ).toBeUndefined();
  const saved = getSavedModerationReviewCases(list(), before, { review }, filters)!;
  expect(saved.cases[0]!.comparisonSignature).toBe(
    moderationComparisonSignature({ labels: [review] }),
  );
});
