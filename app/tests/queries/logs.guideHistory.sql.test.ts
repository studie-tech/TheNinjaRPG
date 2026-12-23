import { beforeEach, expect, it } from "bun:test";
import { actionLog, guideArticle } from "@/drizzle/schema";
import { listActionLogForGetContentChanges } from "@/queries/logs";
import {
  describeWithDatabase,
  getTestDatabase,
  resetTables,
} from "../setup/testDatabase";

const listGuideHistory = async (includeUnpublishedGuides: boolean) => {
  const rows = await listActionLogForGetContentChanges(
    await getTestDatabase(),
    { logtype: "guide", limit: 10 },
    null,
    null,
    0,
    includeUnpublishedGuides,
    false,
  );
  return rows.map((row) => row.relatedId).sort();
};

describeWithDatabase("guide content-log visibility", () => {
  beforeEach(async () => {
    await resetTables(actionLog, guideArticle);
    const db = await getTestDatabase();
    await db.insert(guideArticle).values(
      (["live", "draft"] as const).map((id) => ({
        id,
        slug: id,
        title: id,
        category: "combat" as const,
        content: "Body",
        published: id === "live",
      })),
    );
    await db.insert(actionLog).values(
      ["live", "draft", "removed"].map((relatedId) => ({
        id: `log-${relatedId}`,
        userId: "staff",
        tableName: "guide",
        changes: [`Updated: {"content":"${relatedId} text"}`],
        relatedId,
      })),
    );
  });

  it("lists only published guides' edits for viewers without content rights", async () => {
    expect(await listGuideHistory(false)).toEqual(["live"]);
  });

  it("lists every guide's edits for content staff", async () => {
    expect(await listGuideHistory(true)).toEqual(["draft", "live", "removed"]);
  });
});
