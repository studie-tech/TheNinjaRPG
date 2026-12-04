import { describe, expect, it } from "bun:test";
import { ACTIVE_VOTING_SITES } from "@/drizzle/constants";
import type { UserVote } from "@/drizzle/schema";
import { getPromotionLink, getPromotionUrlIssue } from "@/libs/linkPromotion";
import { getVotingLink } from "@/libs/voting";
import { linkPromotionSchema } from "@/validators/linkPromotion";

describe("public promotion URLs", () => {
  it.each(ACTIVE_VOTING_SITES)("rejects generated voting links: %s", (site) => {
    const url = getVotingLink(site, { secret: "demo" } as UserVote);
    expect(getPromotionUrlIssue(url)).toContain("voting page");
  });

  it.each([
    "https://discord.com/channels/1/2/3",
    "https://CANARY.DISCORD.COM./%63hannels/1/2",
    "https://discord.com/%43hannels/1/2",
    "https://discordapp.com/channels/@me/1",
    "https://discord.gg/invite",
    "https://discord.com/invite/server",
    "https://t.me/+invite",
    "https://telegram.me/joinchat/invite",
    "https://t.me/c/123/456",
  ])("rejects membership-dependent messages and invites: %s", (url) => {
    expect(getPromotionUrlIssue(url)).toContain("membership");
  });

  it.each([
    "https://example.com/",
    "https://example.com/login?next=/promotion",
    "https://example.com/search?q=TNR",
    "https://mmohub.com/site/1054/vote",
    "https://WWW.MMOHUB.COM./site/1054/%76ote/demo-mmohub",
    "https://www.arena-top100.com/index.php?a=in&u=Terriator",
    "https://www.facebook.com/groups/123/",
    "https://www.facebook.com/some-profile/",
    "https://www.instagram.com/creator/",
    "https://www.youtube.com/@creator/posts",
    "https://www.youtube.com/channel/123/videos",
    "https://x.com/creator",
    "https://www.reddit.com/r/gaming/",
    "https://www.tiktok.com/@creator",
    "http://localhost:3000/post",
    "http://127.0.0.1/post",
    "http://[::1]/post",
    "https://name:password@example.com/post",
    "https://example.com/%E0%A4%A",
    "javascript:alert(1)",
    "ftp://example.com/post",
    "not a URL",
  ])("explains why a link is unsuitable: %s", (url) => {
    expect(getPromotionUrlIssue(url)).toBeString();
  });

  it.each([
    "https://www.reddit.com/r/gaming/comments/123/my_post/",
    "https://www.reddit.com/r/gaming/comments/123/comment/456/",
    "https://example.com/post?ref=https://discord.com/channels/1/2",
    "https://example.com/post?ref=https://mmohub.com/site/1054/vote/demo-mmohub",
    "https://mmohub.com.example.com/site/1054/vote/demo-mmohub",
    "https://mmohub.com/site/1054/review?ref=/vote/demo-mmohub",
    "https://example.com/?p=123",
    "https://discord.com.example.com/post",
    "https://example.com/discord.com/channels/1/2",
    "https://medium.com/@author/my-review-123",
    "https://www.youtube.com/watch?v=123",
    "https://youtu.be/123",
    "https://www.instagram.com/p/123/",
    "https://www.facebook.com/groups/123/posts/456/",
    "https://x.com/creator/status/123",
    "https://t.me/public_channel/123",
  ])("leaves potential public posts for staff verification: %s", (url) => {
    expect(getPromotionUrlIssue(url)).toBeUndefined();
  });

  it("requires confirmation and a bounded HTTP URL", () => {
    const url = "https://example.com/post";
    expect(linkPromotionSchema.parse({ url: ` ${url} `, isPublic: true })).toEqual({
      url,
      isPublic: true,
    });
    expect(linkPromotionSchema.safeParse({ url }).success).toBe(false);
    expect(linkPromotionSchema.safeParse({ url, isPublic: false }).success).toBe(false);
    expect(
      linkPromotionSchema.safeParse({ url: "ftp://example.com/post", isPublic: true })
        .success,
    ).toBe(false);
    expect(
      linkPromotionSchema.safeParse({
        url: `https://example.com/${"a".repeat(191)}`,
        isPublic: true,
      }).success,
    ).toBe(false);
  });
});

it("bounds optional descriptions and keeps external review links safe", () => {
  const input = { url: "https://example.com/post", isPublic: true };
  expect(linkPromotionSchema.parse(input).description).toBeUndefined();
  expect(
    linkPromotionSchema.parse({ ...input, description: "  My review  " }).description,
  ).toBe("My review");
  expect(
    linkPromotionSchema.safeParse({ ...input, description: "a".repeat(2001) }).success,
  ).toBe(false);
  expect(getPromotionLink("https://www.example.com/post?tracking=1")).toEqual({
    href: "https://www.example.com/post?tracking=1",
    label: "example.com/post?tracking=1",
  });
  expect(getPromotionLink("https://www.youtube.com/watch?v=first-video")?.label).toBe(
    "youtube.com/watch?v=first-video",
  );
  for (const value of [
    "javascript:alert(1)",
    "data:text/html,test",
    "https://user:password@example.com/post",
    "not a URL",
  ]) {
    expect(getPromotionLink(value)).toBeUndefined();
  }
});
