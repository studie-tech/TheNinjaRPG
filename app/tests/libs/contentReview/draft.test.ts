import { expect, test } from "bun:test";
import { ContentProposalEntityTypes } from "@/drizzle/constants";
import { newContentDraft } from "@/libs/contentReview/draft";
import { ENTITY_CONFIG, editableOf } from "@/libs/contentReview/entities";
import { suggestionHref } from "@/libs/contentReview/labels";

test("new and rejected AI drafts open in the AI editor", () => {
  expect(suggestionHref("AI")).toBe("/manual/ai/edit/new?type=AI");
  expect(suggestionHref("AI", { rejectedId: "abc" })).toBe(
    "/manual/ai/edit/new?type=AI&rejectedId=abc",
  );
});

test("item drafts preserve the selected type on the review page", () => {
  expect(suggestionHref("ITEM", { itemType: "WEAPON" })).toBe(
    "/manual/review/new?type=ITEM&itemType=WEAPON",
  );
});

test.each(ContentProposalEntityTypes.filter((type) => type !== "SPLASH"))(
  "%s drafts survive the proposal field projection and approval validation",
  (type) => {
    const draft = newContentDraft(type, "WEAPON", "author");
    const fields = editableOf(type, {
      ...draft?.row,
      name: "Example draft",
      username: "Example author",
      description: "Example draft description.",
    });
    const validator = ENTITY_CONFIG[type].validator;
    const proposed = editableOf(
      type,
      validator.parse(fields) as Record<string, unknown>,
    );
    const after = JSON.parse(JSON.stringify(proposed)) as Record<string, unknown>;
    expect(after).not.toHaveProperty("id");
    expect(after).not.toHaveProperty("userId");
    expect(validator.safeParse(after).success).toBe(true);
  },
);
test("item proposal defaults match the requested item type", () => {
  const draft = newContentDraft("ITEM", "FURNITURE", "author");
  expect(draft?.type === "ITEM" && draft.row.itemType).toBe("FURNITURE");
});
