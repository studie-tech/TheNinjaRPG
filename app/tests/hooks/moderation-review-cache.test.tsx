import { afterEach, beforeEach, expect, it, vi } from "bun:test";
import { QueryClient, QueryObserver } from "@tanstack/react-query";
import { act, cleanup, renderHook, waitFor } from "@testing-library/react";
import { getQueryKey } from "@trpc/react-query";
import type { RouterOutputs } from "@/app/_trpc/client";
import * as appClient from "@/app/_trpc/client";
import type { ModerationReviewChange } from "@/deltas/moderationReview";
import { useModerationReviewDesk } from "@/hooks/useModerationReviewDesk";
import {
  moderationComparisonSignature,
  summarizeModerationEvaluation,
} from "@/libs/moderation/evaluation";
import { MODERATION_SHADOW_POLICY } from "@/validators/moderationReview";
import { fakeTrpcClient, TrpcTestProviders, testApi } from "../setup/trpc";

type Detail = NonNullable<RouterOutputs["reports"]["getModerationReviewCase"]>;
type List = RouterOutputs["reports"]["getModerationReviewCases"];
const filters = { category: "all", rule: "all", days: 30, surface: "all" } as const;
const otherFilters = { ...filters, category: "unlabeled" } as const;
const hash = "a".repeat(64);
const before: Detail = {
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
const list = (): List => ({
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
const clients: QueryClient[] = [];
const stops: (() => void)[] = [];
beforeEach(() => {
  Object.assign(vi.spyOn(appClient, "api" as never), {
    reports: testApi.reports,
    useUtils: testApi.useUtils,
  });
});
afterEach(() => {
  cleanup();
  stops.splice(0).forEach((stop) => stop());
  clients.splice(0).forEach((client) => client.clear());
  vi.restoreAllMocks();
});

for (const [action, active] of [
  ["label", false],
  ["label", true],
  ["shadow", false],
  ["shadow", true],
] as const) {
  it(`reconciles ${action} with an ${active ? "active" : "inactive"} alternate cohort without rereading captured data`, async () => {
    const client = new QueryClient({
      defaultOptions: { queries: { retry: false, staleTime: Infinity } },
    });
    clients.push(client);
    const listKey = getQueryKey(
      testApi.reports.getModerationReviewCases,
      filters,
      "query",
    );
    const otherKey = getQueryKey(
      testApi.reports.getModerationReviewCases,
      otherFilters,
      "query",
    );
    const detailKey = getQueryKey(
      testApi.reports.getModerationReviewCase,
      { id: "case" },
      "query",
    );
    const additionalKey = getQueryKey(
      testApi.reports.getModerationReviewCases,
      { ...filters, days: 7 },
      "query",
    );
    const unrelatedDetailKey = getQueryKey(
      testApi.reports.getModerationReviewCase,
      { id: "other" },
      "query",
    );
    client.setQueryData(listKey, list());
    client.setQueryData(otherKey, list());
    client.setQueryData(detailKey, before);
    client.setQueryData(additionalKey, list());
    client.setQueryData(unrelatedDetailKey, { ...before, id: "other" });
    const capturedReads = vi.fn(async () => list());
    const detailReads = vi.fn(async () => before);
    stops.push(
      new QueryObserver(client, {
        queryKey: listKey,
        queryFn: capturedReads,
      }).subscribe(() => {}),
    );
    stops.push(
      new QueryObserver(client, {
        queryKey: detailKey,
        queryFn: detailReads,
      }).subscribe(() => {}),
    );
    const authoritative = list();
    authoritative.cases =
      action === "label"
        ? []
        : [{ ...authoritative.cases[0]!, shadow: { state: "COMPLETE" } }];
    authoritative.evaluation = summarizeModerationEvaluation([
      {
        evidenceHash: hash,
        labels: action === "label" ? [review] : [],
        shadow: action === "shadow" ? shadow : undefined,
      },
    ]);
    const alternateReads = vi.fn(async () => authoritative);
    const alternate = new QueryObserver(client, {
      queryKey: otherKey,
      queryFn: alternateReads,
    });
    const leave = alternate.subscribe(() => {});
    if (active) stops.push(leave);
    else leave();
    let finish: (value: unknown) => void = () => {};
    const response = new Promise((resolve) => {
      finish = resolve;
    });
    const transport = vi.fn(() => response);
    const trpcClient = fakeTrpcClient(transport);
    const view = renderHook(
      ({ selected }) => useModerationReviewDesk(selected, "case"),
      {
        initialProps: {
          selected: filters as Parameters<typeof useModerationReviewDesk>[0],
        },
        wrapper: ({ children }) => (
          <TrpcTestProviders client={trpcClient} queryClient={client}>
            {children}
          </TrpcTestProviders>
        ),
      },
    );
    let completion: Promise<unknown>;
    act(() => {
      completion =
        action === "label"
          ? view.result.current.label.mutateAsync({
              id: "case",
              evidenceHash: hash,
              outcome: review.outcome,
              rule: review.rule,
              rationale: review.rationale,
            })
          : view.result.current.shadow.mutateAsync({ id: "case", evidenceHash: hash });
    });
    await waitFor(() => expect(transport).toHaveBeenCalledTimes(1));
    // Completion must exclude the captured key even if the selected filter changes in flight.
    view.rerender({ selected: otherFilters });
    await act(async () => {
      finish({
        success: true,
        message: "Saved",
        change: action === "label" ? { review } : { shadow },
      });
      await completion;
    });
    expect(capturedReads).not.toHaveBeenCalled();
    expect(detailReads).not.toHaveBeenCalled();
    expect(client.getQueryState(listKey)?.isInvalidated).toBe(false);
    expect(client.getQueryData<List>(listKey)?.cases[0]).toMatchObject(
      action === "label" ? { labelCount: 1 } : { shadow: { state: "COMPLETE" } },
    );
    expect(client.getQueryData<Detail>(detailKey)).toMatchObject(
      action === "label"
        ? { alreadyReviewed: true, labels: [review] }
        : { shadows: [shadow] },
    );
    expect(client.getQueryState(additionalKey)?.isInvalidated).toBe(true);
    expect(client.getQueryState(unrelatedDetailKey)?.isInvalidated).toBe(false);
    expect(alternateReads).toHaveBeenCalledTimes(active ? 1 : 0);
    if (!active) {
      expect(client.getQueryState(otherKey)?.isInvalidated).toBe(true);
      stops.push(alternate.subscribe(() => {}));
      await waitFor(() =>
        expect(alternate.getCurrentResult().data).toEqual(authoritative),
      );
      expect(alternateReads).toHaveBeenCalledTimes(1);
    }
    expect(client.getQueryData(otherKey)).toEqual(authoritative);
  });
}
