import { beforeEach, expect, it } from "bun:test";
import { conversation } from "@/drizzle/schema";
import { listBattleAnnouncementConversations } from "@/queries/comments";
import {
  describeWithDatabase,
  getTestDatabase,
  resetTables,
} from "../setup/testDatabase";

describeWithDatabase("battle announcement destinations", () => {
  beforeEach(async () => {
    await resetTables(conversation);
    await (await getTestDatabase()).insert(conversation).values([
      { id: "global", title: "Global" },
      { id: "village", title: "Akikaze" },
      { id: "private", title: "Private", isPublic: false },
      { id: "disabled", title: "Global", isEnabled: false },
      { id: "disabled-village", title: "Akikaze", isEnabled: false },
      { id: "private-global", title: "Global", isPublic: false },
    ]);
  });
  it("selects only enabled public Global and the named source", async () => {
    const db = await getTestDatabase();
    expect(await listBattleAnnouncementConversations(db, "village")).toEqual([
      { id: "global", title: "Global" },
      { id: "village", title: "Akikaze" },
    ]);
    for (const source of [
      undefined,
      "global",
      "private",
      "disabled-village",
      "missing",
    ]) {
      expect(await listBattleAnnouncementConversations(db, source)).toEqual([
        { id: "global", title: "Global" },
      ]);
    }
  });
});
