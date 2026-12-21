import { afterEach, describe, expect, it, vi } from "bun:test";
import { createOpenAI } from "@ai-sdk/openai";
import * as ai from "ai";
import { Moderations } from "openai/resources/moderations";
import { OPENAI_MODERATION_MODEL } from "@/drizzle/constants";
import { buildModerationEvidence } from "@/libs/moderation/evidence";
import { moderationDecisionMessages } from "@/libs/moderation/prompt";
import * as search from "@/libs/moderation/reportSearch";
import {
  classifyNsfwImage,
  generateModerationDecision,
  mergeModerationResults,
} from "@/libs/moderator";
import type { DrizzleClient } from "@/server/db";
import { moderationDecisionSchema } from "@/validators/moderation";
import { unflaggedModeration } from "../../setup/moderation";

afterEach(() => vi.restoreAllMocks());

it("keeps neighboring images supplementary when the reported image itself is unavailable", async () => {
  const generate = vi.spyOn(ai, "generateText");
  const evidence = buildModerationEvidence({
    system: "concept_art",
    infraction: { image: "https://external.example/unsupported.png" },
  });
  evidence.images.push({
    url: "https://uploadthing.b-cdn.net/f/neighbor.webp",
    origin: "conversation",
    sourceId: "neighbor",
  });
  const result = await generateModerationDecision({} as DrizzleClient, evidence);
  expect(result.decision.outcome).toBe("INSUFFICIENT_EVIDENCE");
  expect(generate).not.toHaveBeenCalled();
});

describe("classifyNsfwImage", () => {
  it("fails closed when strict image moderation returns no result", async () => {
    vi.spyOn(Moderations.prototype, "create").mockImplementation(
      () => Promise.resolve({ results: [] }) as never,
    );
    await expect(
      classifyNsfwImage("https://example.com/pet.webp", true),
    ).rejects.toThrow("did not return a result");
  });
});

it("delivers original text and actual image inputs to the decision model without using the retrieval summary as evidence", async () => {
  const generate = vi
    .spyOn(ai, "generateText")
    .mockResolvedValueOnce({ text: "Retrieval-only summary" } as never)
    .mockResolvedValueOnce({
      output: {
        outcome: "REPORT_CLEARED",
        missingEvidence: [],
        reasoning: "Consider the original evidence",
      },
    } as never);
  vi.spyOn(search, "getRelatedReports").mockResolvedValue([]);
  const image = "https://uploadthing.b-cdn.net/f/evidence.webp";
  const evidence = buildModerationEvidence({
    system: "concept_art",
    sourceId: "image-record",
    reportedUserId: "actor",
    infraction: { image, prompt: "Unverified generation prompt" },
    reporterReason: "Unverified claim",
    accountContext: {
      status: "available",
      asOf: new Date().toISOString(),
      limitations: ["Private account investigation"],
    },
  });
  const result = await generateModerationDecision({} as DrizzleClient, evidence, {
    excludeReportId: "current-case",
  });
  expect(generate).toHaveBeenCalledTimes(2);
  expect(JSON.stringify(generate.mock.calls[0]?.[0])).not.toContain(
    "Private account investigation",
  );
  const request = generate.mock.calls[1]?.[0];
  expect(JSON.stringify(request?.messages)).toContain("Private account investigation");
  expect(request).toMatchObject({
    messages: [
      {
        role: "user",
        content: expect.arrayContaining([
          { type: "text", text: expect.stringContaining("Unverified claim") },
          {
            type: "file",
            mediaType: "image",
            data: { type: "url", url: new URL(image) },
          },
        ]),
      },
    ],
  });
  expect(JSON.stringify(request?.messages)).not.toContain("Retrieval-only summary");
  expect(search.getRelatedReports).toHaveBeenCalledWith(
    expect.anything(),
    "Retrieval-only summary",
    { excludeReportId: "current-case" },
  );
  expect(result.decision.outcome).toBe("REPORT_CLEARED");
});

it("serializes evidence attachments into the OpenAI image-input format without live requests", async () => {
  let captured: unknown;
  const provider = createOpenAI({
    apiKey: "fixture-key",
    fetch: async (_url, init) => {
      captured = JSON.parse(String(init?.body));
      throw new Error("Captured provider request");
    },
  });
  const image = "https://uploadthing.b-cdn.net/f/provider-fixture.webp";
  const evidence = buildModerationEvidence({
    system: "concept_art",
    infraction: { image },
  });
  await expect(
    ai.generateText({
      model: provider(OPENAI_MODERATION_MODEL),
      output: ai.Output.object({ schema: moderationDecisionSchema }),
      maxRetries: 0,
      messages: moderationDecisionMessages(evidence, []),
      experimental_download: async (requests) => requests.map(() => null),
    }),
  ).rejects.toThrow("Captured provider request");
  expect(captured).toMatchObject({
    model: "gpt-6-luna",
    text: {
      format: {
        type: "json_schema",
        schema: {
          type: "object",
          required: expect.arrayContaining(["outcome", "reasoning", "missingEvidence"]),
          properties: {
            outcome: { enum: expect.arrayContaining(["INSUFFICIENT_EVIDENCE"]) },
          },
        },
      },
    },
    input: expect.arrayContaining([
      {
        role: "user",
        content: expect.arrayContaining([{ type: "input_image", image_url: image }]),
      },
    ]),
  });
});

describe("mergeModerationResults", () => {
  it("flags when any separately screened input is flagged and keeps the highest scores", () => {
    const clear = unflaggedModeration().results[0]!;
    clear.category_scores.violence = 0.4;
    const flagged = unflaggedModeration().results[0]!;
    flagged.flagged = true;
    flagged.categories.sexual = true;
    flagged.category_scores.sexual = 0.95;
    flagged.category_scores.violence = 0.1;
    const merged = mergeModerationResults([clear, flagged]);
    expect(merged.flagged).toBe(true);
    expect(merged.categories.sexual).toBe(true);
    expect(merged.categories.violence).toBe(false);
    expect(merged.category_scores).toMatchObject({ sexual: 0.95, violence: 0.4 });
    expect(clear.categories.sexual).toBe(false);
  });

  it("keeps a single clear result clear", () => {
    expect(mergeModerationResults([unflaggedModeration().results[0]!]).flagged).toBe(
      false,
    );
  });
});
