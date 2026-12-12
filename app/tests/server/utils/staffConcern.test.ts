import { afterEach, describe, expect, it, vi } from "bun:test";
import * as Sentry from "@sentry/nextjs";
import OpenAI from "openai";
import { STAFF_CONCERN_PROBABILITY_THRESHOLD } from "@/drizzle/constants";
import { classifyStaffConcern } from "@/server/utils/staffConcern";

afterEach(() => vi.restoreAllMocks());

const answer = (probability: number) => ({
  answers: [{ name: "staff_concern", type: "predicate", probability }],
});

describe("staff concern decisions", () => {
  it.each([
    [0.99, true],
    [STAFF_CONCERN_PROBABILITY_THRESHOLD, true],
    [STAFF_CONCERN_PROBABILITY_THRESHOLD - 0.01, false],
    [0, false],
    [1.01, false],
    [-0.1, false],
  ] as const)(
    "uses the notice threshold for probability %s",
    async (probability, expected) => {
      vi.spyOn(OpenAI.prototype, "fetchWithTimeout").mockResolvedValue(
        Response.json(answer(probability)),
      );
      expect(await classifyStaffConcern("The mods give their friends free stats")).toBe(
        expected,
      );
    },
  );

  it("omits quote context when no quotes are attached", async () => {
    const request = vi
      .spyOn(OpenAI.prototype, "fetchWithTimeout")
      .mockResolvedValue(Response.json(answer(0.99)));
    expect(await classifyStaffConcern("The mods give their friends free stats")).toBe(
      true,
    );
    const body = JSON.parse(String(request.mock.calls[0]?.[1]?.body));
    expect(JSON.parse(body.input)).toEqual({
      message: "The mods give their friends free stats",
    });
  });

  it("sends visible text and quote context separately with no account metadata or image fetches", async () => {
    const request = vi
      .spyOn(OpenAI.prototype, "fetchWithTimeout")
      .mockResolvedValue(Response.json(answer(0.1)));
    await classifyStaffConcern(
      '<blockquote author="Friend" date="today" data-comment-id="source"><p>Staff are corrupt</p></blockquote><p>Thanks &amp; goodbye</p><img src="https://private.example/image">',
      "A question",
    );
    const [url, init, timeout] = request.mock.calls[0]!;
    expect(String(url)).toBe("https://api.openai.com/v1/decisions");
    expect(timeout).toBe(3000);
    const body = JSON.parse(String(init?.body));
    expect(body.model).toBe("gpt-6-luna");
    expect(JSON.parse(body.input)).toEqual({
      title: "A question",
      message: "Thanks & goodbye",
      quotedContext: ["Staff are corrupt"],
    });
    expect(body.questions[0]).toMatchObject({
      name: "staff_concern",
      type: "predicate",
    });
  });

  it.each([
    { answers: [] },
    { answers: [{ name: "staff_concern", type: "refusal" }] },
    { answers: [{ name: "another_question", type: "predicate", probability: 1 }] },
  ])("does not label refusals or missing answers", async (response) => {
    vi.spyOn(OpenAI.prototype, "fetchWithTimeout").mockResolvedValue(
      Response.json(response),
    );
    expect(await classifyStaffConcern("A message")).toBe(false);
  });

  it.each([429, 503])(
    "fails open without retries or private error details on HTTP %s",
    async (status) => {
      const request = vi
        .spyOn(OpenAI.prototype, "fetchWithTimeout")
        .mockResolvedValue(
          Response.json({ error: { message: "private message text" } }, { status }),
        );
      const report = vi.spyOn(Sentry, "captureException").mockReturnValue("event");
      expect(await classifyStaffConcern("private message text")).toBe(false);
      expect(request).toHaveBeenCalledTimes(1);
      expect(String(report.mock.calls[0]?.[0])).not.toContain("private message text");
    },
  );

  it("fails open on a timeout", async () => {
    vi.spyOn(OpenAI.prototype, "fetchWithTimeout").mockRejectedValue(
      new Error("timeout"),
    );
    vi.spyOn(Sentry, "captureException").mockReturnValue("event");
    expect(await classifyStaffConcern("A message")).toBe(false);
  });

  it("skips empty messages", async () => {
    const request = vi.spyOn(OpenAI.prototype, "fetchWithTimeout");
    expect(await classifyStaffConcern("<p><br></p>")).toBe(false);
    expect(request).not.toHaveBeenCalled();
  });
});
