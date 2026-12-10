import { beforeEach, expect, it } from "bun:test";
import { eq } from "drizzle-orm";
import { ACTIVE_VOTING_SITES } from "@/drizzle/constants";
import type { UserVote } from "@/drizzle/schema";
import { linkPromotion, staffAudit, userData } from "@/drizzle/schema";
import { getVotingLink } from "@/libs/voting";
import { linkPromotionRouter } from "@/server/api/routers/linkpromotion";
import { insertUsers } from "../../../setup/factories";
import { beforeStatements } from "../../../setup/statements";
import {
  callerFor,
  callerForDatabase,
  describeWithDatabase,
  getTestDatabase,
  resetTables,
} from "../../../setup/testDatabase";

describeWithDatabase("Link promotion submissions and review rewards", () => {
  beforeEach(async () => {
    await resetTables(staffAudit, linkPromotion, userData);
    await insertUsers([
      { userId: "owner-a", username: "owner-a", role: "OWNER" },
      { userId: "owner-b", username: "owner-b", role: "OWNER" },
      {
        userId: "promoter",
        username: "promoter",
        reputationPoints: 0,
        reputationPointsTotal: 0,
      },
    ]);
    await (await getTestDatabase()).insert(linkPromotion).values({
      id: "link",
      userId: "promoter",
      url: "https://example.com/post",
    });
  });

  it("closes a deleted submitter's promotion with no reward or receipt", async () => {
    const db = await getTestDatabase();
    await db.delete(userData).where(eq(userData.userId, "promoter"));
    const result = await (
      await callerFor(linkPromotionRouter, "owner-a")
    ).reviewLinkPromotion({ id: "link", points: 0 });
    expect(result.success).toBe(true);
    expect((await db.query.linkPromotion.findFirst())?.reviewed).toBe(true);
    expect(await db.query.staffAudit.findMany()).toHaveLength(0);
  });

  it.each([
    "https://www.theninja-rpg.com/post",
    "https://theninja-rpg.com/post",
    "http://www.theninja-rpg.com/post",
    "https://WWW.THENINJA-RPG.COM/post",
    "https://forum.theninja-rpg.com/post",
    "https://theninja-rpg.com./post",
    "https://www.theninja-rpg.com./post",
  ])("rejects an own-site promotion without inserting it: %s", async (url) => {
    const caller = await callerFor(linkPromotionRouter, "promoter");
    expect(await caller.submitLinkPromotion({ url, isPublic: true })).toMatchObject({
      success: false,
      message: "Cannot submit link to TNR",
    });
    expect(await (await getTestDatabase()).query.linkPromotion.findMany()).toHaveLength(
      1,
    );
  });

  it.each([
    "https://example.com/post?source=https://www.theninja-rpg.com",
    "https://example.com/post?source=https://mmohub.com/site/1054/vote/demo-mmohub",
    "https://theninja-rpg.com.example.com/post",
    "https://nottheninja-rpg.com/post",
  ])("stores an external promotion using its actual host: %s", async (url) => {
    const caller = await callerFor(linkPromotionRouter, "promoter");
    expect((await caller.submitLinkPromotion({ url, isPublic: true })).success).toBe(
      true,
    );
    const saved = await (await getTestDatabase()).query.linkPromotion.findFirst({
      where: eq(linkPromotion.url, url),
    });
    expect(saved).toMatchObject({
      userId: "promoter",
      url,
      points: 0,
      description: "",
      reviewed: false,
    });
  });

  it("stores the optional description for staff review", async () => {
    const caller = await callerFor(linkPromotionRouter, "promoter");
    const result = await caller.submitLinkPromotion({
      url: "https://example.com/my-review",
      description: "  Shared a review with my recruitment link.  ",
      isPublic: true,
    });
    expect(result.success).toBe(true);
    const saved = await (await getTestDatabase()).query.linkPromotion.findFirst({
      where: eq(linkPromotion.url, "https://example.com/my-review"),
    });
    expect(saved?.description).toBe("Shared a review with my recruitment link.");
    const { data } = await (
      await callerFor(linkPromotionRouter, "owner-a")
    ).getLinkPromotions({ limit: 30 });
    expect(data.find((promotion) => promotion.id === saved?.id)?.description).toBe(
      saved?.description,
    );
  });

  it.each(ACTIVE_VOTING_SITES)(
    "rejects generated voting links without inserting them: %s",
    async (site) => {
      const url = getVotingLink(site, { secret: "demo" } as UserVote);
      const caller = await callerFor(linkPromotionRouter, "promoter");
      expect(await caller.submitLinkPromotion({ url, isPublic: true })).toMatchObject({
        success: false,
        message: "Submit the direct promotion, not a login, search or voting page.",
      });
      expect(
        await (await getTestDatabase()).query.linkPromotion.findMany(),
      ).toHaveLength(1);
    },
  );

  it.each([
    "https://discord.com/channels/1125469663833370665/1220946657714114670",
    "https://canary.discord.com/channels/1/2/3",
    "https://discord.gg/example",
    "https://discord.com/invite/example",
    "https://t.me/+privateInvite",
    "https://www.facebook.com/",
    "https://www.facebook.com/groups/12345/",
    "https://mmohub.com/site/1054/vote",
    "https://www.youtube.com/@creator/posts",
    "https://example.com/search?q=TNR",
  ])("rejects an unsuitable link without inserting it: %s", async (url) => {
    const caller = await callerFor(linkPromotionRouter, "promoter");
    expect(await caller.submitLinkPromotion({ url, isPublic: true })).toMatchObject({
      success: false,
    });
    expect(await (await getTestDatabase()).query.linkPromotion.findMany()).toHaveLength(
      1,
    );
  });

  it("requires a public-access confirmation even when called outside the form", async () => {
    const caller = await callerFor(linkPromotionRouter, "promoter");
    await expect(
      caller.submitLinkPromotion({
        url: "https://example.com/public-post",
        isPublic: false,
      }),
    ).rejects.toThrow("Check the link while signed out");
    await expect(
      caller.submitLinkPromotion({ url: "https://example.com/public-post" } as never),
    ).rejects.toThrow();
    expect(await (await getTestDatabase()).query.linkPromotion.findMany()).toHaveLength(
      1,
    );
  });

  it("lists only the caller's own submissions to a player who cannot review", async () => {
    await insertUsers([{ userId: "other", username: "other" }]);
    const caller = await callerFor(linkPromotionRouter, "other");
    // A client-sent user id names nobody; the listing is scoped to the caller.
    const { data } = await caller.getLinkPromotions({
      limit: 30,
      userId: "promoter",
    } as never);
    expect(data).toEqual([]);
  });

  it("lists a player's own submissions", async () => {
    const caller = await callerFor(linkPromotionRouter, "promoter");
    const { data } = await caller.getLinkPromotions({ limit: 30 });
    expect(data.map((row) => row.id)).toEqual(["link"]);
  });

  it("grants the reward once when two reviewers submit at the same time", async () => {
    const db = await getTestDatabase();
    const results: boolean[] = [];
    const raced = beforeStatements(db, linkPromotion, [
      async () => {
        results.push(
          (
            await (
              await callerFor(linkPromotionRouter, "owner-b")
            ).reviewLinkPromotion({ id: "link", points: 50 })
          ).success,
        );
      },
    ]);
    results.unshift(
      (
        await callerForDatabase(
          linkPromotionRouter,
          "owner-a",
          raced,
        ).reviewLinkPromotion({ id: "link", points: 50 })
      ).success,
    );
    const promoter = await db.query.userData.findFirst({
      where: eq(userData.userId, "promoter"),
    });
    expect({
      reputation: promoter?.reputationPoints,
      total: promoter?.reputationPointsTotal,
      results,
    }).toEqual({ reputation: 50, total: 50, results: [false, true] });
    const receipts = (await db.query.staffAudit.findMany()).filter(
      (row) => row.appliedAt,
    );
    expect(receipts).toHaveLength(1);
    expect(receipts[0]).toMatchObject({
      kind: "LINK_PROMOTION_REWARD",
      actorId: "owner-b",
      targetId: "promoter",
      isPublic: true,
      changes: [
        { field: "reputationPoints", effect: "delta", before: null, after: 50 },
      ],
    });
  });
});
