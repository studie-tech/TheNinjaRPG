import { describe, expect, it } from "bun:test";
import { checkForBadWords, moderateUserText } from "@/utils/profanity";

const expectFlagged = async (content: string, detail: string) => {
  await expect(checkForBadWords(content)).resolves.toEqual({
    success: false,
    message: expect.stringContaining(`Details: ${detail}`),
  });
};

const expectAllowed = async (content: string) => {
  await expect(checkForBadWords(content)).resolves.toEqual({
    success: true,
    message: "Text passed moderation",
  });
};

describe("checkForBadWords", () => {
  it("flags exact offensive words regardless of case", async () => {
    await expectFlagged("That was FuCkEd.", "fucked");
  });

  it("flags username-style single-token variants", async () => {
    await expectFlagged("faggoty", "faggoty");
  });

  it.each([
    "Each tier gives a coloured name in the tavern.",
    "Each tier gives a COLOURED name in the tavern.",
    "A gold-coloured badge.",
    "Each tier gives a <strong>coloured</strong> name in the tavern.",
    "Each tier gives a col&#111;ured name in the tavern.",
  ])("allows colour descriptions: %s", async (content) => {
    await expectAllowed(content);
  });

  it("still flags offensive words alongside colour descriptions", async () => {
    await expectFlagged("That coloured badge is shit.", "shit");
  });

  it.each(["alligator bait", "alligator-bait", "alligator&nbsp;bait"])(
    "flags offensive phrases joined by spaces, hyphens, or entity spaces: %s",
    async (content) => {
      await expectFlagged(content, "alligator bait");
    },
  );

  it.each([
    "alligator used as bait",
    "alligator? bait",
    "alligator, bait",
    "alligator\nbait",
    "alligator<br>bait",
  ])(
    "does not flag phrase tokens across unrelated text or boundaries: %s",
    async (content) => {
      await expectAllowed(content);
    },
  );

  it.each(["ali baba", "ang mo", "bounty bar", "choc ice", "full blood"])(
    "allows low-signal phrases: %s",
    async (content) => {
      await expectAllowed(content);
    },
  );

  it.each(["fu<b>cked</b>", "f&#x75;cked"])(
    "flags words hidden by HTML markup or entities: %s",
    async (content) => {
      await expectFlagged(content, "fucked");
    },
  );
});

describe("moderateUserText", () => {
  it("allows a support reply explaining coloured tier names", async () => {
    const content =
      "<p>Hey Styx! Yes, there's more than the badge. Each tier gives a coloured name in the tavern, extra inventory, event and cooking space, extra jutsu slots, extra pet slots, and from Gold also full battle log access and a second free skill tree reset.</p>";
    await expect(moderateUserText(content)).resolves.toEqual({
      success: true,
      message: "Text passed moderation",
      sanitized: content,
    });
  });

  it("returns sanitized HTML when the text is clean", async () => {
    const result = await moderateUserText("<script>alert(1)</script><p>Hello</p>");
    expect(result.success).toBe(true);
    if (result.success) {
      expect(result.sanitized).toContain("Hello");
      expect(result.sanitized).not.toContain("script");
    }
  });

  it("blocks the same offensive words as checkForBadWords", async () => {
    const result = await moderateUserText("That was FuCkEd.");
    expect(result.success).toBe(false);
    if (!result.success) {
      expect(result.message).toContain("Details: fucked");
    }
  });
});
