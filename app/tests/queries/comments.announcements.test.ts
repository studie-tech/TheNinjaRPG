import { beforeEach, expect, it } from "bun:test";
import { and, eq, like, not } from "drizzle-orm";
import {
  conversation,
  conversationComment,
  userBlackList,
  userData,
} from "@/drizzle/schema";
import {
  insertConversationComment,
  isBattleAnnouncement,
  listBattleAnnouncementConversations,
  selectConversationCommentForFetchConversationComment,
  selectConversationCommentForGetConversationComments,
} from "@/queries/comments";
import { insertUsers } from "../setup/factories";
import {
  describeWithDatabase,
  getTestDatabase,
  resetTables,
} from "../setup/testDatabase";

describeWithDatabase("battle announcement destinations", () => {
  beforeEach(async () => {
    await resetTables(conversationComment, userBlackList, conversation, userData);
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
  it("keeps backing identities out of both battle-notice reads without changing ordinary comments", async () => {
    const db = await getTestDatabase();
    await insertUsers([
      {
        userId: "secret-player",
        username: "SecretIdentity",
        role: "MODERATOR",
        isElder: true,
        isOutlaw: true,
        level: 99,
      },
      { userId: "reader", username: "Reader" },
    ]);
    await insertConversationComment(
      db,
      "battle-notice",
      "Started a battle with Mercenary.",
      "secret-player",
      "secret-player",
      "global",
      {
        type: "BATTLE",
        battleType: "TERRITORY_WAR",
        matchId: "battle",
        challengerName: "Mercenary",
        opponentName: "Mercenary",
      },
    );
    await insertConversationComment(
      db,
      "ordinary",
      "Hello",
      "secret-player",
      "secret-player",
      "global",
    );
    const [single] = await selectConversationCommentForFetchConversationComment(
      db,
      { userId: "reader" },
      { commentId: "battle-notice", conversationId: "global" },
    );
    const listed = await selectConversationCommentForGetConversationComments(
      db,
      { role: "USER" },
      { userId: "reader" },
      eq(conversationComment.conversationId, "global"),
      { limit: 10 },
      0,
    );
    const batch = listed.find(({ id }) => id === "battle-notice")!;
    for (const row of [single!, batch]) {
      expect(row).toMatchObject({
        userId: "",
        authorId: "",
        username: "Battle announcer",
        role: "USER",
        isElder: false,
        isOutlaw: false,
        level: 0,
        villageName: null,
        displayTitle: null,
      });
      expect(JSON.stringify(row)).not.toContain("secret-player");
      expect(JSON.stringify(row)).not.toContain("SecretIdentity");
      expect(row.challengeMatch).toMatchObject({
        challengerName: "Mercenary",
        opponentName: "Mercenary",
      });
    }
    expect(listed.find(({ id }) => id === "ordinary")).toMatchObject({
      userId: "secret-player",
      authorId: "secret-player",
      username: "SecretIdentity",
      isElder: true,
      isOutlaw: true,
      level: 99,
    });
    const nameSearch = await selectConversationCommentForGetConversationComments(
      db,
      { role: "USER" },
      { userId: "reader" },
      and(not(isBattleAnnouncement), like(userData.username, "%SecretIdentity%")),
      { limit: 10 },
      0,
    );
    expect(nameSearch.map(({ id }) => id)).toEqual(["ordinary"]);
  });
});
