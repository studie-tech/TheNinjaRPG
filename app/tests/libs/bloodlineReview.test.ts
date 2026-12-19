import { expect, it } from "bun:test";
import { SUPPORT_TICKET_LIMITS } from "@/drizzle/constants";
import { prepareBloodlineReview, reviewTag } from "@/libs/bloodlineReview";

it("preserves drafts, tags once and defaults to private", () => {
  const tags = ["existing", reviewTag];
  expect(prepareBloodlineReview(tags, "My title")).toEqual({
    title: "My title",
    tags,
    isPublic: false,
  });
  expect(
    prepareBloodlineReview(Array(SUPPORT_TICKET_LIMITS.MAX_TAGS).fill("a")),
  ).toBeNull();
  expect(prepareBloodlineReview([])?.tags).toEqual([reviewTag]);
});
