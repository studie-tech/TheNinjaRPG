import { beforeEach, expect, it } from "bun:test";
import { forumThread } from "@/drizzle/schema";
import { selectForumThreadForForumEntries } from "@/queries/sitemap";
import {
  describeWithDatabase,
  getTestDatabase,
  resetTables,
} from "../setup/testDatabase";

describeWithDatabase("forum sitemap eligibility", () => {
  beforeEach(async () => resetTables(forumThread));

  it("includes populated discussions and excludes empty, removed and unapproved topics", async () => {
    const database = await getTestDatabase();
    await database.insert(forumThread).values(
      [
        { id: "populated", nPosts: 1 },
        { id: "empty", nPosts: 0 },
        { id: "removed", nPosts: 2, deletedAt: new Date() },
        { id: "unapproved", nPosts: 2, isApproved: false },
      ].map((row) => ({
        title: "Archived announcement",
        boardId: "news",
        userId: "author",
        ...row,
      })),
    );
    const entries = await selectForumThreadForForumEntries(database, 10000);
    expect(entries.map((entry) => entry.id)).toEqual(["populated"]);
  });
});
