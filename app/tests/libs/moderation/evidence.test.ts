import { describe, expect, it } from "bun:test";
import {
  MODERATION_CONTEXT_TEXT_LIMIT,
  MODERATION_IMAGE_LIMIT,
  MODERATION_TEXT_LIMIT,
} from "@/drizzle/constants";
import {
  buildModerationEvidence,
  trustedModerationImage,
} from "@/libs/moderation/evidence";
import { moderationDecisionMessages } from "@/libs/moderation/prompt";
import sanitize, {
  buildQuoteBlock,
  htmlToModerationInput,
  htmlToModerationText,
} from "@/utils/sanitize";
import { moderationDecisionSchema } from "@/validators/moderation";
import type { AdditionalContext } from "@/validators/reports";

const context = (content: string, at: string): AdditionalContext => ({
  userId: "speaker",
  username: "Speaker",
  avatar: null,
  level: 1,
  rank: "STUDENT",
  federalStatus: "NONE",
  isOutlaw: false,
  role: "USER",
  content,
  createdAt: new Date(at),
});
describe("moderation evidence", () => {
  it.each([
    [
      "image alt",
      `<img src="https://uploadthing.b-cdn.net/f/evidence.webp" alt="${"&".repeat(2400)}"><p>Please stop threatening me.</p><blockquote author="Other" date="01/01/2026">Quoted context</blockquote>`,
    ],
    [
      "link destination",
      `<a href="https://example.test/?${"&".repeat(2400)}">Linked authored text</a><p>Please stop threatening me.</p><blockquote author="Other">Quoted context</blockquote>`,
    ],
    [
      "quote author",
      `<blockquote author="${"&".repeat(2400)}" date="01/01/2026"><blockquote author="Other">Nested context</blockquote>Outer text</blockquote><p>Following reply</p>`,
    ],
    [
      "nested quote attributes",
      `<blockquote author="${"&".repeat(1200)}"><blockquote author="${"&".repeat(1200)}">Nested context</blockquote>Outer text</blockquote><p>Following reply</p>`,
    ],
    [
      "combined quote attributes",
      `<blockquote author="${"&".repeat(1200)}" date="${"&".repeat(1200)}">Quoted context</blockquote><p>Following reply</p>`,
    ],
    [
      "nested structure and metadata",
      `<blockquote author="${"&".repeat(1000)}">${"<blockquote>".repeat(300)}Deep quoted text`,
    ],
  ])(
    "reserves the visible reply and quotation boundaries before oversized metadata: %s",
    (_name, input) => {
      const stored = sanitize(input);
      expect(stored.length).toBeGreaterThan(MODERATION_TEXT_LIMIT);
      const evidence = buildModerationEvidence({
        system: "comment",
        infraction: { content: stored },
      });
      const markup = evidence.target.contentMarkup!;
      expect(evidence.target.content).toBe(htmlToModerationText(stored));
      expect(markup.length).toBeLessThanOrEqual(MODERATION_TEXT_LIMIT);
      expect(sanitize(markup)).toBe(markup);
      expect(markup.match(/<blockquote/g)?.length).toBe(
        markup.match(/<\/blockquote>/g)?.length,
      );
      if (stored.includes('author="Other"')) expect(markup).toContain('author="Other"');
      if (stored.includes('date="01/01/2026"'))
        expect(markup).toContain('date="01/01/2026"');
      if (stored.includes("Nested context"))
        expect(markup).toContain(
          "Nested context</blockquote>Outer text</blockquote><p>Following reply</p>",
        );
      if (stored.includes("<a href="))
        expect(evidence.linkDestinations).toHaveLength(1);
      if (stored.includes("<img"))
        expect(evidence.images[0]?.url).toBe(
          "https://uploadthing.b-cdn.net/f/evidence.webp",
        );
      expect(evidence.evidenceLimitations.join(" ")).toContain("quotation metadata");
    },
  );
  it.each([
    '<blockquote author="Other">Authored accusation</blockquote>',
    '<blockquote author="A"><blockquote author="B">Nested accusation</blockquote>Authored accusation</blockquote>',
  ])(
    "retains authored quote structure when encoded text exceeds the markup budget: %s",
    (quote) => {
      const stored = sanitize(`${quote}<p>${"&".repeat(2500)}</p>`);
      const evidence = buildModerationEvidence({
        system: "comment",
        infraction: { content: stored },
      });
      const markup = evidence.target.contentMarkup!;
      expect(evidence.target.content).toContain("Authored accusation");
      expect(markup).toStartWith(quote);
      expect(markup.match(/<blockquote/g)?.length).toBe(
        markup.match(/<\/blockquote>/g)?.length,
      );
      expect(markup.length).toBeLessThanOrEqual(MODERATION_TEXT_LIMIT);
      expect(sanitize(markup)).toBe(markup);
      expect(evidence.target.content).not.toContain("&am");
    },
  );
  it("keeps nested authored quotes after trusted attached quotes without attributing their tail to the reply", () => {
    const attached = buildQuoteBlock({
      id: "source",
      username: "Server author",
      createdAt: new Date("2026-01-01"),
      content: "Server quote",
    });
    const authored =
      '<blockquote author="A"><blockquote author="B">Nested accusation</blockquote>Outer accusation</blockquote>';
    const evidence = buildModerationEvidence({
      system: "comment",
      infraction: {
        content: `${attached}${sanitize(`${authored}<p>${"&".repeat(2500)}</p>`)}`,
      },
    });
    expect(evidence.target.contentMarkup).toStartWith(authored);
    expect(evidence.target.contentMarkup).toContain("Outer accusation</blockquote>");
    expect(evidence.target.contentMarkup).not.toContain("Server quote");
    expect(evidence.target.contentMarkup!.length).toBeLessThanOrEqual(
      MODERATION_TEXT_LIMIT,
    );
  });
  it("closes nested authored quotation boundaries when clipping inside their text", () => {
    const stored = sanitize(
      `<blockquote author="A"><blockquote author="B">Nested accusation ${"&".repeat(2500)}</blockquote>Outer tail</blockquote><p>Reply</p>`,
    );
    const evidence = buildModerationEvidence({
      system: "comment",
      infraction: { content: stored },
    });
    const markup = evidence.target.contentMarkup!;
    expect(markup).toStartWith(
      '<blockquote author="A"><blockquote author="B">Nested accusation ',
    );
    expect(markup).toEndWith("</blockquote></blockquote>");
    expect(markup).not.toContain("Outer tail");
    expect(markup.length).toBeLessThanOrEqual(MODERATION_TEXT_LIMIT);
    expect(sanitize(markup)).toBe(markup);
  });
  it.each([2380, 2398, 2400, 2401, 2500])(
    "clips complete entity and tag boundaries within the final sanitized markup budget (%s)",
    (length) => {
      const evidence = buildModerationEvidence({
        system: "comment",
        infraction: {
          content: sanitize(
            `<blockquote author="Other">Authored accusation</blockquote><p>${"&".repeat(length)}</p><p>Suffix</p>`,
          ),
        },
      });
      const markup = evidence.target.contentMarkup!;
      expect(markup).toStartWith(
        '<blockquote author="Other">Authored accusation</blockquote>',
      );
      expect(markup.length).toBeLessThanOrEqual(MODERATION_TEXT_LIMIT);
      expect(sanitize(markup)).toBe(markup);
      expect(evidence.target.content).not.toContain("&am");
    },
  );
  it("reserves the authored reply before complete attached quotes exhaust the markup budget", () => {
    const quotes = Array.from({ length: 3 }, (_, index) =>
      buildQuoteBlock({
        id: `quoted-${index}`,
        username: "&".repeat(800),
        createdAt: new Date("2026-01-01"),
        content: `<p>Quoted ${index}</p>`,
      }),
    ).join("");
    const evidence = buildModerationEvidence({
      system: "privateMessage",
      infraction: { content: `${quotes}<p>Please stop threatening me.</p>` },
    });
    expect(evidence.target.content).toContain("Please stop threatening me.");
    expect(evidence.target.contentMarkup).toContain("Please stop threatening me.");
    expect(evidence.target.contentMarkup!.match(/<blockquote/g)).toHaveLength(2);
    expect(evidence.target.contentMarkup!.match(/<\/blockquote>/g)).toHaveLength(2);
    expect(evidence.target.contentMarkup!.length).toBeLessThanOrEqual(
      MODERATION_TEXT_LIMIT,
    );
    expect(evidence.evidenceLimitations.join(" ")).toContain("target markup budget");
  });
  it("uses reported content and keeps allegations and private account fields separate", () => {
    const evidence = buildModerationEvidence({
      infraction: {
        content: "<p>The actual message &amp; context</p>",
        username: "Target",
        lastIp: "sensitive-account-marker",
        email: "sensitive-account-marker",
        money: 99,
      },
      system: "conversation_comment",
      reportedUserId: "target",
      sourceId: "post",
      reporterReason: "An unverified allegation",
      context: [
        context("later", "2026-01-01T12:00Z"),
        context("earlier", "2026-01-01T11:00Z"),
      ],
    });
    expect(evidence.target.content).toBe("The actual message & context");
    expect(evidence.reporterAllegation).toBe("An unverified allegation");
    expect(evidence.reportedAuthorId).toBe("target");
    expect(evidence.conversation.map((row) => row.content)).toEqual([
      "earlier",
      "later",
    ]);
    expect(JSON.stringify(evidence)).not.toContain("sensitive-account-marker");
  });
  it("preserves quote attribution and private visibility", () => {
    const evidence = buildModerationEvidence({
      system: "privateMessage",
      infraction: {
        content:
          '<blockquote author="Other" date="yesterday">Offensive quote</blockquote><p>Please stop.</p>',
      },
    });
    expect(evidence.target.contentMarkup).toContain('author="Other"');
    expect(evidence.target.contentMarkup).toContain("</blockquote>");
    expect(evidence.visibility).toBe("private");
  });
  it("includes hidden link destinations in both the gate and decision evidence", () => {
    const content = '<a href="https://prohibited.example/path?a=1&amp;b=2">guide</a>';
    expect(htmlToModerationInput(content)).toContain(
      "https://prohibited.example/path?a=1&b=2",
    );
    expect(
      buildModerationEvidence({ system: "forumPost", infraction: { content } })
        .linkDestinations,
    ).toEqual(["https://prohibited.example/path?a=1&b=2"]);
  });
  it.each([
    [
      '<p>Game guide</p><iframe src="https://embed.example/video?a=1&amp;b=2"></iframe>',
      "https://embed.example/video?a=1&b=2",
    ],
    [
      '<img src="https://images.example/guide.png" onerror="alert(1)" />',
      "https://images.example/guide.png",
    ],
  ])(
    "preserves supported media destinations in gate, target and context evidence: %s",
    (html, destination) => {
      const content = sanitize(html);
      expect(content).toContain("src=");
      expect(content).not.toContain("onerror");
      expect(htmlToModerationInput(content)).toContain(
        `Link destination: ${destination}`,
      );
      const evidence = buildModerationEvidence({
        system: "forumPost",
        infraction: { content },
        context: [context(content, "2026-01-01T12:00Z")],
      });
      expect(evidence.linkDestinations).toEqual([destination]);
      expect(evidence.conversation[0]?.linkDestinations).toEqual([destination]);
    },
  );
  it("describes missing account, image and linked battle evidence explicitly", () => {
    for (const system of ["user_profile", "concept_art", "battle_log"]) {
      expect(
        buildModerationEvidence({ infraction: {}, system }).evidenceLimitations,
      ).toHaveLength(1);
    }
  });
  it("cannot emit an unviewed or escalation state as a model decision", () => {
    expect(
      moderationDecisionSchema.safeParse({
        outcome: "UNVIEWED",
        missingEvidence: [],
        reasoning: "test",
      }).success,
    ).toBe(false);
    expect(
      moderationDecisionSchema.safeParse({
        outcome: "REPORT_CLEARED",
        missingEvidence: [],
        reasoning: "test",
      }).success,
    ).toBe(true);
  });
});

it("attaches bounded trusted images with distinct target and context provenance", () => {
  const image = "https://uploadthing.b-cdn.net/f/reported.webp";
  const evidence = buildModerationEvidence({
    system: "concept_art",
    sourceId: "image",
    infraction: { image, prompt: "An unverified generation instruction" },
    context: [
      context(
        '<img src="https://uploadthing.b-cdn.net/f/context.webp" />',
        "2026-01-01T11:00Z",
      ),
    ],
  });
  expect(evidence.images.map((item) => item.url)).toEqual([
    image,
    "https://uploadthing.b-cdn.net/f/context.webp",
  ]);
  expect(evidence.evidenceLimitations).not.toContain("Image pixels are not supplied.");
  const message = moderationDecisionMessages(evidence, [])[0]!;
  expect(Array.isArray(message.content)).toBe(true);
  if (typeof message.content === "string")
    throw new Error("Expected multimodal content");
  const files = message.content.filter((part) => part.type === "file");
  expect(files).toHaveLength(2);
  expect(files[0]).toMatchObject({
    mediaType: "image",
    data: { type: "url", url: new URL(image) },
  });
  expect(message.content[1]).toMatchObject({
    type: "text",
    text: expect.stringContaining("reported image"),
  });
});

it("never attaches arbitrary destinations or media beyond the image budget", () => {
  for (const url of [
    "http://uploadthing.b-cdn.net/f/a",
    "https://uploadthing.b-cdn.net.evil.example/a",
    "https://user:pass@uploadthing.b-cdn.net/a",
    "https://127.0.0.1/a",
    "data:image/png;base64,abc",
    "https://uploadthing.b-cdn.net:444/a",
  ])
    expect(trustedModerationImage(url)).toBeUndefined();
  expect(trustedModerationImage("https://utfs.io/f/image.webp")).toBe(
    "https://uploadthing.b-cdn.net/f/image.webp",
  );
  const evidence = buildModerationEvidence({
    system: "forumPost",
    infraction: {
      content: Array.from(
        { length: MODERATION_IMAGE_LIMIT + 1 },
        (_, i) => `<img src="https://uploadthing.b-cdn.net/f/${i}.webp" />`,
      ).join(""),
    },
  });
  expect(evidence.images).toHaveLength(MODERATION_IMAGE_LIMIT);
  expect(evidence.evidenceLimitations.join(" ")).toContain("image attachment limit");
});

it("prioritizes nearby context within the text budget and discloses truncation", () => {
  const now = new Date("2026-01-02T12:00Z");
  const evidence = buildModerationEvidence({
    system: "conversation_comment",
    infraction: { content: "x".repeat(MODERATION_TEXT_LIMIT + 1) },
    targetAt: now,
    observedAt: now,
    context: Array.from({ length: 20 }, (_, i) => ({
      ...context(
        "a".repeat(MODERATION_TEXT_LIMIT),
        new Date(+now - (i + 1) * 1000).toISOString(),
      ),
      id: String(i),
    })),
  });
  expect(evidence.target.content?.length).toBe(MODERATION_TEXT_LIMIT);
  expect(
    evidence.conversation.reduce((n, row) => n + row.content.length, 0),
  ).toBeLessThanOrEqual(MODERATION_CONTEXT_TEXT_LIMIT);
  expect(evidence.conversation.find((row) => row.id === "0")?.content.length).toBe(
    MODERATION_TEXT_LIMIT,
  );
  expect(evidence.contextSelection).toMatchObject({
    wholeConversation: false,
    excludesStaffNotes: true,
  });
  expect(evidence.evidenceLimitations.join(" ")).toContain("truncated");
  expect(evidence.visibility).toBe("unknown");
});

it("includes nindo and title without private account facts and labels video limitations", () => {
  const profile = buildModerationEvidence({
    system: "user_profile",
    infraction: {
      nindo: "<p>My ninja way</p>",
      title: "Chosen title",
      password: "secret",
      lastIp: "secret",
    },
  });
  expect(profile.target).toMatchObject({
    nindo: "My ninja way",
    title: "Chosen title",
  });
  expect(JSON.stringify(profile)).not.toContain("secret");
  expect(
    buildModerationEvidence({
      system: "concept_art",
      infraction: { mediaType: "video", prompt: "Only a prompt" },
    }).evidenceLimitations.join(" "),
  ).toContain("Video frames");
});

it("distinguishes the target's responsible author from its displayed speaker", () => {
  const evidence = buildModerationEvidence({
    system: "conversation_comment",
    reportedUserId: "staff-author",
    infraction: {
      content: "Role-play dialogue",
      userId: "npc-speaker",
      authorId: "staff-author",
    },
  });
  expect(evidence.reportedAuthorId).toBe("staff-author");
  expect(evidence.sourceRecordAuthorId).toBe("staff-author");
  expect(evidence.displayedSpeakerId).toBe("npc-speaker");
});

it("prioritizes the reported image over images named in an unverified generation prompt", () => {
  const image = "https://uploadthing.b-cdn.net/f/primary.webp";
  const prompt = Array.from(
    { length: MODERATION_IMAGE_LIMIT + 1 },
    (_, i) => `<img src="https://uploadthing.b-cdn.net/f/prompt-${i}.webp" />`,
  ).join("");
  const evidence = buildModerationEvidence({
    system: "concept_art",
    infraction: { image, prompt },
  });
  expect(evidence.images).toEqual([
    { url: image, origin: "reported image", sourceId: undefined },
  ]);
});

it("omits quoted context when its attribution cannot fit the remaining budget", () => {
  const now = new Date("2026-01-02T12:00Z");
  const evidence = buildModerationEvidence({
    system: "conversation_comment",
    infraction: { content: "Target" },
    targetAt: now,
    context: [
      ...Array.from({ length: 9 }, (_, i) => ({
        ...context("a".repeat(5000), new Date(+now - i * 1000).toISOString()),
        id: String(i),
      })),
      {
        ...context(
          `<blockquote author="Other">${"q".repeat(3000)}</blockquote>`,
          new Date(+now - 10000).toISOString(),
        ),
        id: "quote",
      },
    ],
  });
  const quote = evidence.conversation.find((row) => row.id === "quote");
  expect(quote?.content).toBe("");
  expect(quote?.quotedMarkup).toBeUndefined();
  expect(evidence.evidenceLimitations.join(" ")).toContain("quoted context is omitted");
});

it("keeps target text within the retained quote markup range", () => {
  const content = `<p>${"a".repeat(MODERATION_TEXT_LIMIT - 25)}</p><blockquote author="Other">Quoted words beyond the markup budget</blockquote>`;
  const evidence = buildModerationEvidence({
    system: "forumPost",
    infraction: { content },
  });
  expect(evidence.target.content).not.toContain("Quoted words");
  expect(evidence.target.contentMarkup).not.toContain("Quoted words");
});
