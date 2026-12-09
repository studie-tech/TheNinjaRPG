import { expect, it } from "bun:test";
import { summarizeModerationEvaluation } from "@/libs/moderation/evaluation";
import {
  constrainShadowDecision,
  moderationReviewSnapshot,
  shadowEvidenceGate,
} from "@/libs/moderation/review";

it.each(["public", "private", undefined, "invalid"])(
  "retains trusted conversation visibility %s and abstains when it is unavailable",
  (visibility) => {
    const report = {
      id: "case",
      system: "conversation_comment",
      infraction: { content: "Target text", moderationVisibility: visibility },
      additionalContext: [],
      updatedAt: new Date("2026-12-08"),
    };
    const snapshot = moderationReviewSnapshot(report as never);
    const known = visibility === "public" || visibility === "private";
    expect(snapshot.evidence.visibility).toBe(known ? visibility : "unknown");
    if (known) expect(shadowEvidenceGate(snapshot.evidence)).toBeNull();
    else expect(shadowEvidenceGate(snapshot.evidence)?.disposition).toBe("ABSTAIN");
    expect(
      moderationReviewSnapshot({
        ...report,
        infraction: { content: "Target text", moderationVisibility: "private" },
      } as never).evidenceHash === snapshot.evidenceHash,
    ).toBe(visibility === "private");
  },
);

it.each(["user_profile", "concept_art", "battle_log"])(
  "abstains for unavailable evidence on %s",
  (system) => {
    expect(
      constrainShadowDecision(system, {
        disposition: "REVIEW",
        rule: "ACCOUNT_ABUSE",
        reasoning: "An accusation says so",
      }),
    ).toMatchObject({ disposition: "ABSTAIN" });
  },
);
it("abstains on an account-abuse inference even when it arrives through a conversation", () => {
  expect(
    constrainShadowDecision("conversation_comment", {
      disposition: "REVIEW",
      rule: "ACCOUNT_ABUSE",
      reasoning: "Shared username",
    }).disposition,
  ).toBe("ABSTAIN");
});
it("retains bounded attributable content triage without proposing a sanction", () => {
  expect(
    constrainShadowDecision("conversation_comment", {
      disposition: "REVIEW",
      rule: "HARASSMENT",
      reasoning: "Attributable targeted abuse",
    }),
  ).toEqual({
    disposition: "REVIEW",
    rule: "HARASSMENT",
    reasoning: "Attributable targeted abuse",
  });
});
it("excludes missing evidence, matters handled elsewhere, stale versions and conflicting labels from binary evaluation", () => {
  const entry = (outcomes: string[], disposition = "REVIEW", hash = "current") => ({
    evidenceHash: "current",
    labels: outcomes.map((outcome) => ({
      outcome,
      rule: "HARASSMENT",
      evidenceHash: "current",
    })),
    shadow: { disposition, evidenceHash: hash, rule: "HARASSMENT" },
  });
  expect(
    summarizeModerationEvaluation([
      entry(["VIOLATION"]),
      entry(["NO_VIOLATION"]),
      entry(["VIOLATION"], "CLEAR"),
      entry(["NO_VIOLATION"], "CLEAR"),
      entry(["VIOLATION", "NO_VIOLATION"]),
      entry(["HANDLED_ELSEWHERE"]),
      entry(["INSUFFICIENT_EVIDENCE"]),
      entry(["VIOLATION"], "ABSTAIN"),
      entry(["VIOLATION"], "REVIEW", "stale"),
      entry([]),
    ]),
  ).toEqual({
    cases: 10,
    labeled: 9,
    conflicted: 1,
    excluded: 3,
    evaluated: 4,
    supportedReview: 1,
    unsupportedReview: 1,
    missedViolation: 1,
    supportedClear: 1,
    abstained: 1,
    stale: 1,
    ruleMismatches: 0,
  });
});
it("does not silently resolve disagreeing rule categories by majority vote", () => {
  expect(
    summarizeModerationEvaluation([
      {
        evidenceHash: "a",
        labels: [
          { outcome: "VIOLATION", rule: "HATE", evidenceHash: "a" },
          { outcome: "VIOLATION", rule: "HARASSMENT", evidenceHash: "a" },
        ],
        shadow: { evidenceHash: "a", disposition: "REVIEW" },
      },
    ]),
  ).toMatchObject({ conflicted: 1, evaluated: 0 });
});
it("versions both evidence and original prediction, excluding raw private profile fields from the evaluation prompt", () => {
  const report = {
    id: "case",
    system: "user_profile",
    infraction: { username: "Player", ip: "private-ip", email: "private-email" },
    additionalContext: [],
    reason: "allegation",
    status: "REPORT_CLEARED",
    updatedAt: new Date("2026-12-08"),
    predictedAt: new Date("2026-12-08"),
    predictedStatus: "OFFICIAL_WARNING",
    predictionModel: "model",
    promptVersion: "v1",
  };
  const first = moderationReviewSnapshot(report as never);
  expect(JSON.stringify(first.evidence)).not.toContain("private-ip");
  expect(JSON.stringify(first.evidence)).not.toContain("private-email");
  expect(first.evidenceHash).toHaveLength(64);
  expect(
    moderationReviewSnapshot({ ...report, status: "UNVIEWED" } as never).evidenceHash,
  ).not.toBe(first.evidenceHash);
  expect(
    moderationReviewSnapshot({ ...report, promptVersion: "v2" } as never).evidenceHash,
  ).not.toBe(first.evidenceHash);
});

it("does not count the wrong violation rule as a supported rule-specific decision", () => {
  expect(
    summarizeModerationEvaluation([
      {
        evidenceHash: "a",
        labels: [{ outcome: "VIOLATION", rule: "HARASSMENT", evidenceHash: "a" }],
        shadow: { evidenceHash: "a", disposition: "REVIEW", rule: "HATE" },
      },
    ]),
  ).toMatchObject({ evaluated: 0, ruleMismatches: 1 });
});
