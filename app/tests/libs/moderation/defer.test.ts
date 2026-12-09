import { afterEach, beforeEach, describe, expect, it, vi } from "bun:test";
import * as Sentry from "@sentry/nextjs";
import * as next from "next/server";
import * as accountContext from "@/libs/moderation/accountContext";
import { deferModeration, deferReportPrediction } from "@/libs/moderation/defer";
import type { ModerationEvidence } from "@/libs/moderation/evidence";
import * as moderator from "@/libs/moderator";
import * as reportQueries from "@/queries/reports";
import type { DrizzleClient } from "@/server/db";
import { deferred } from "../../setup/deferred";

const callbacks: Array<() => unknown> = [];
const client = {} as DrizzleClient;
const info = {
  content: "A normal game conversation",
  userId: "poster",
  relationId: "post",
  relationType: "comment" as const,
  contextId: "conversation",
};

beforeEach(() => {
  callbacks.length = 0;
  vi.spyOn(next, "after").mockImplementation((callback) => {
    callbacks.push(callback as () => unknown);
  });
});
afterEach(() => vi.restoreAllMocks());

describe("deferred moderation", () => {
  it("retains pending provider work until the after callback finishes", async () => {
    const { promise: provider, resolve: finish } = deferred<void>();
    const moderate = vi.spyOn(moderator, "moderateContent").mockReturnValue(provider);
    const before = Date.now();
    expect(deferModeration(client, info)).toBeUndefined();
    expect(moderate).not.toHaveBeenCalled();
    expect(callbacks).toHaveLength(1);
    let completed = false;
    const running = Promise.resolve(callbacks[0]!()).then(() => {
      completed = true;
    });
    await Promise.resolve();
    expect(completed).toBe(false);
    const captured = moderate.mock.calls[0]![1];
    expect(captured).toMatchObject(info);
    expect(captured.createdAt!.getTime()).toBeGreaterThanOrEqual(before);
    expect(captured.createdAt!.getTime()).toBeLessThanOrEqual(Date.now());
    finish();
    await running;
    expect(completed).toBe(true);
  });

  it("preserves an edited post's original context timestamp", async () => {
    const moderate = vi
      .spyOn(moderator, "moderateContent")
      .mockResolvedValue(undefined);
    const createdAt = new Date("2026-01-01T00:00:00Z");
    deferModeration(client, { ...info, createdAt });
    await callbacks[0]!();
    expect(moderate).toHaveBeenCalledWith(
      client,
      expect.objectContaining({ ...info, createdAt, observedAt: expect.any(Date) }),
    );
  });

  it("retains failure reporting until flushing completes without rejecting the background task", async () => {
    const failure = new Error("Moderation unavailable");
    vi.spyOn(moderator, "moderateContent").mockRejectedValue(failure);
    const capture = vi.spyOn(Sentry, "captureException").mockReturnValue("event");
    let release!: (result: boolean) => void;
    const flush = vi.spyOn(Sentry, "flush").mockReturnValue(
      new Promise<boolean>((resolve) => {
        release = resolve;
      }),
    );
    deferModeration(client, info);
    let settled = false;
    const callback = Promise.resolve(callbacks[0]!()).finally(() => {
      settled = true;
    });
    await new Promise<void>((resolve) => {
      setImmediate(resolve);
    });
    expect(capture).toHaveBeenCalledWith(failure, {
      tags: { source: "deferredModeration", relationType: "comment" },
      extra: { relationId: "post" },
    });
    expect(flush).toHaveBeenCalledWith(5000);
    expect(settled).toBe(false);
    release(true);
    await expect(callback).resolves.toBeUndefined();
    expect(settled).toBe(true);
  });
});

describe("deferred report prediction", () => {
  const evidence = { surface: "forum_comment" } as ModerationEvidence;
  beforeEach(() => {
    vi.spyOn(accountContext, "enrichModerationEvidence").mockResolvedValue(evidence);
  });
  const prediction = {
    decision: {
      outcome: "REPORT_CLEARED" as const,
      missingEvidence: [],
      reasoning: "Ordinary",
    },
    aiInterpretation: "Summary",
  };

  it("predicts and stores only once the after callback runs", async () => {
    const decide = vi
      .spyOn(moderator, "generateModerationDecision")
      .mockResolvedValue(prediction);
    const store = vi
      .spyOn(reportQueries, "updateUserReportForCreate")
      .mockReturnValue(Promise.resolve() as never);
    expect(deferReportPrediction(client, evidence, "report")).toBeUndefined();
    expect(decide).not.toHaveBeenCalled();
    expect(callbacks).toHaveLength(1);
    await callbacks[0]!();
    expect(decide).toHaveBeenCalledWith(client, evidence, {
      excludeReportId: "report",
    });
    expect(store).toHaveBeenCalledWith(client, { ...prediction, evidence }, "report");
    expect(accountContext.enrichModerationEvidence).toHaveBeenCalledWith(
      client,
      evidence,
      { excludeReportId: "report" },
    );
  });

  it("reports a failed prediction to Sentry and flushes without rejecting", async () => {
    const failure = new Error("Provider unavailable");
    vi.spyOn(moderator, "generateModerationDecision").mockRejectedValue(failure);
    const store = vi.spyOn(reportQueries, "updateUserReportForCreate");
    const capture = vi.spyOn(Sentry, "captureException").mockReturnValue("event");
    const flush = vi.spyOn(Sentry, "flush").mockResolvedValue(true);
    deferReportPrediction(client, evidence, "report");
    await expect(Promise.resolve(callbacks[0]!())).resolves.toBeUndefined();
    expect(store).not.toHaveBeenCalled();
    expect(capture).toHaveBeenCalledWith(failure, {
      tags: { source: "deferredReportPrediction", surface: "forum_comment" },
      extra: { reportId: "report" },
    });
    expect(flush).toHaveBeenCalledWith(5000);
  });
});
