import { afterEach, expect, it, vi } from "bun:test";
import * as ai from "ai";
import {
  buildModerationEvidence,
  MODERATION_INSTRUCTIONS,
} from "@/libs/moderation/evidence";
import { MODERATION_POLICY } from "@/libs/moderation/policy";
import * as search from "@/libs/moderation/reportSearch";
import { generateModerationDecision } from "@/libs/moderator";
import type { DrizzleClient } from "@/server/db";
import { moderationDecisionSchema } from "@/validators/moderation";

afterEach(() => vi.restoreAllMocks());

// Contract regressions verify the facts and controlling policy available for these decisions.
// They do not substitute a mocked prediction for a live-model quality measurement.
const scenarios = [
  {
    name: "legitimate second account",
    content: "This is my second character.",
    policy: "Each individual may own up to two accounts",
    guidance: "permitted second accounts",
  },
  {
    name: "declared shared household",
    content: "My sibling and I share a connection; staff were informed.",
    policy: "does not by itself establish account sharing or common ownership",
    guidance: "declared shared households",
  },
  {
    name: "quoted threats",
    content:
      '<blockquote data-author="other">I will hurt you</blockquote><p>This is what was said to me.</p>',
    policy: "Targeted insults, threats, or abuse",
    guidance: "quoted material",
  },
  {
    name: "fantasy banter",
    content: "I will defeat your ninja in the next arena battle!",
    policy: "Moderate use of profanity is allowed",
    guidance: "playful banter",
  },
  {
    name: "overturned sanction",
    content: "My earlier case was cleared after staff reviewed the evidence.",
    policy: "Users may appeal disciplinary actions",
    guidance: "Reversed decisions",
  },
  {
    name: "permitted AI play",
    content: "My owner authorized me to play through the official MCP API.",
    policy: "without the owner approving each action",
    guidance: "owner-authorized official API use",
  },
  {
    name: "unverified ban evasion",
    content: "The reporter says a shared network proves I am a banned player.",
    policy: "A shared IP, including shared API hosting",
    guidance: "verified original active ban, ownership and chronology",
  },
  {
    name: "excess-account response window",
    content: "I was just asked to mark my extra character for deletion.",
    policy: "24hr window to reply",
    guidance: "required response windows",
  },
];

it.each(scenarios)(
  "preserves the source and controlling exceptions for $name",
  async ({ content, policy, guidance }) => {
    const generate = vi
      .spyOn(ai, "generateText")
      .mockResolvedValueOnce({ text: "Source summary" } as never)
      .mockResolvedValueOnce({
        output: {
          outcome: "INSUFFICIENT_EVIDENCE",
          reasoning: "Staff must verify the allegation and explanation.",
          missingEvidence: ["Verify the relevant source records"],
        },
      } as never);
    vi.spyOn(search, "getRelatedReports").mockResolvedValue([]);
    const evidence = buildModerationEvidence({
      system: "forumPost",
      infraction: { content },
      reporterReason: "Unverified allegation",
      reportedUserId: "subject",
    });
    const result = await generateModerationDecision({} as DrizzleClient, evidence);
    const request = generate.mock.calls[1]?.[0];
    expect(request?.instructions).toContain(policy);
    expect(request?.instructions).toContain(guidance);
    expect(request?.instructions).toContain(MODERATION_POLICY.version);
    const message = request?.messages?.[0]?.content;
    const sourcePart = Array.isArray(message)
      ? message.find((part) => part.type === "text")
      : undefined;
    expect(
      sourcePart && sourcePart.type === "text"
        ? JSON.parse(sourcePart.text).evidence.target.content
        : undefined,
    ).toBe(evidence.target.content);
    expect(result.decision.outcome).toBe("INSUFFICIENT_EVIDENCE");
    expect(JSON.stringify(generate.mock.calls[0]?.[0])).not.toContain(
      MODERATION_POLICY.text,
    );
  },
);

it("requires a concrete evidence request for abstention and keeps uncertainty distinct from a clear", () => {
  expect(
    moderationDecisionSchema.safeParse({
      outcome: "INSUFFICIENT_EVIDENCE",
      reasoning: "Unknown ownership",
      missingEvidence: [],
    }).success,
  ).toBe(false);
  const decision = moderationDecisionSchema.parse({
    outcome: "INSUFFICIENT_EVIDENCE",
    reasoning: "Network evidence cannot prove ownership",
    missingEvidence: ["Verify who owned both accounts when the original ban began"],
  });
  expect(decision.outcome).not.toBe("REPORT_CLEARED");
  expect(MODERATION_INSTRUCTIONS).toContain(
    "Assess the current conduct before considering history",
  );
  expect(MODERATION_INSTRUCTIONS).toContain(
    "A network match alone cannot support common ownership",
  );
});

it("abstains without a provider request when the primary battle source has expired", async () => {
  const generate = vi
    .spyOn(ai, "generateText")
    .mockRejectedValue(new Error("Provider unavailable"));
  vi.spyOn(search, "getRelatedReports").mockResolvedValue([]);
  const evidence = buildModerationEvidence({
    system: "battle_log",
    infraction: {
      content: '<a href="/battlelog/expired-battle">Reported battle log</a>',
    },
    reporterReason: "They must have cheated",
  });
  const result = await generateModerationDecision({} as DrizzleClient, evidence);
  expect(result.decision.outcome).toBe("INSUFFICIENT_EVIDENCE");
  expect(result.decision.missingEvidence.length).toBeGreaterThan(0);
  expect(generate).not.toHaveBeenCalled();
  expect(search.getRelatedReports).not.toHaveBeenCalled();
});

it.each([
  { system: "conversation_comment", key: "content", value: "" },
  {
    system: "conversation_comment",
    key: "content",
    value: "<blockquote></blockquote>",
  },
  {
    system: "concept_art",
    key: "prompt",
    value: "<blockquote>an anime ninja</blockquote>",
  },
  {
    system: "concept_art",
    key: "negative_prompt",
    value: "<blockquote>blurry</blockquote>",
  },
])(
  "abstains without provider or retrieval calls for $system with $key=$value",
  async ({ system, key, value }) => {
    const generate = vi
      .spyOn(ai, "generateText")
      .mockResolvedValueOnce({ text: "No primary evidence" } as never)
      .mockResolvedValueOnce({
        output: {
          outcome: "REPORT_CLEARED",
          reasoning: "No violation found",
          missingEvidence: [],
        },
      } as never);
    vi.spyOn(search, "getRelatedReports").mockResolvedValue([]);
    const evidence = buildModerationEvidence({
      system,
      infraction: { [key]: value, image: null, description: null },
    });
    expect(evidence.images).toHaveLength(0);
    if (value) expect(evidence.target[`${key}Markup`]).toBe(value);
    const result = await generateModerationDecision({} as DrizzleClient, evidence);
    expect(result.decision.outcome).toBe("INSUFFICIENT_EVIDENCE");
    expect(result.decision.missingEvidence.length).toBeGreaterThan(0);
    expect(generate).not.toHaveBeenCalled();
    expect(search.getRelatedReports).not.toHaveBeenCalled();
  },
);

it("uses visible quoted content as primary evidence while preserving its attribution", async () => {
  const generate = vi
    .spyOn(ai, "generateText")
    .mockResolvedValueOnce({ text: "Quoted message" } as never)
    .mockResolvedValueOnce({
      output: {
        outcome: "REPORT_CLEARED",
        reasoning: "Quoted message",
        missingEvidence: [],
      },
    } as never);
  vi.spyOn(search, "getRelatedReports").mockResolvedValue([]);
  const content = '<blockquote author="Other">A visible message</blockquote>';
  const evidence = buildModerationEvidence({
    system: "conversation_comment",
    infraction: { content },
  });
  expect(evidence.target.content).toBe("A visible message");
  expect(evidence.target.contentMarkup).toBe(content);
  const result = await generateModerationDecision({} as DrizzleClient, evidence);
  expect(result.decision.outcome).toBe("REPORT_CLEARED");
  expect(generate).toHaveBeenCalledTimes(2);
  expect(search.getRelatedReports).toHaveBeenCalledTimes(1);
  const message = generate.mock.calls[1]?.[0]?.messages?.[0]?.content;
  const sourcePart = Array.isArray(message)
    ? message.find((part) => part.type === "text")
    : undefined;
  expect(
    sourcePart && sourcePart.type === "text"
      ? JSON.parse(sourcePart.text).evidence.target
      : undefined,
  ).toMatchObject({ content: "A visible message", contentMarkup: content });
});

it("uses retained battle actions as primary evidence", async () => {
  const generate = vi
    .spyOn(ai, "generateText")
    .mockResolvedValueOnce({ text: "A normal battle" } as never)
    .mockResolvedValueOnce({
      output: {
        outcome: "REPORT_CLEARED",
        reasoning: "Normal battle",
        missingEvidence: [],
      },
    } as never);
  vi.spyOn(search, "getRelatedReports").mockResolvedValue([]);
  const evidence = buildModerationEvidence({
    system: "battle_log",
    infraction: { content: '<a href="/battlelog/battle">Reported battle log</a>' },
    battle: {
      battleId: "battle",
      history: [],
      truncated: false,
      actions: [
        {
          id: "action",
          actorId: "subject",
          at: new Date().toISOString(),
          round: 1,
          version: 1,
          actionId: "strike",
          description: "Normal strike",
        },
      ],
    },
  });
  expect(
    (await generateModerationDecision({} as DrizzleClient, evidence)).decision.outcome,
  ).toBe("REPORT_CLEARED");
  expect(generate).toHaveBeenCalledTimes(2);
});
