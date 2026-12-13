import { afterEach, beforeEach, expect, it } from "bun:test";
import crypto from "node:crypto";
import { conversation, user2conversation, userData } from "@/drizzle/schema";
import { conversationChannel, inboxChannel } from "@/libs/conversationEvents";
import { commentsRouter } from "@/server/api/routers/comments";
import { insertUsers } from "../../../setup/factories";
import {
  callerFor,
  describeWithDatabase,
  getTestDatabase,
  resetTables,
} from "../../../setup/testDatabase";

const SOCKET_ID = "1234.5678";
const savedEnv = {
  key: process.env.NEXT_PUBLIC_PUSHER_APP_KEY,
  secret: process.env.PUSHER_APP_SECRET,
};

const expectedAuth = (channelName: string) =>
  `app-key:${crypto
    .createHmac("sha256", "app-secret")
    .update(`${SOCKET_ID}:${channelName}`)
    .digest("hex")}`;

describeWithDatabase("conversation channel authorization", () => {
  beforeEach(async () => {
    process.env.NEXT_PUBLIC_PUSHER_APP_KEY = "app-key";
    process.env.PUSHER_APP_SECRET = "app-secret";
    await resetTables(user2conversation, conversation, userData);
    await insertUsers([
      { userId: "member", level: 50 },
      { userId: "stranger", level: 50 },
      { userId: "moderator", level: 50, role: "MODERATOR" },
    ]);
    const db = await getTestDatabase();
    await db.insert(conversation).values([
      { id: "inbox", title: "Private", createdById: "member", isPublic: false },
      { id: "tavern", title: "Global", isPublic: true },
      { id: "support", title: "Support", isStaffAvailable: true, isPublic: false },
    ]);
    await db.insert(user2conversation).values([
      { conversationId: "inbox", userId: "member" },
      { conversationId: "support", userId: "member" },
    ]);
  });
  afterEach(() => {
    process.env.NEXT_PUBLIC_PUSHER_APP_KEY = savedEnv.key;
    process.env.PUSHER_APP_SECRET = savedEnv.secret;
  });

  const authorize = async (userId: string, channelName: string) =>
    (await callerFor(commentsRouter, userId)).authorizeConversationChannel({
      socketId: SOCKET_ID,
      channelName,
    });

  it.each([
    ["member", "inbox"],
    ["member", "tavern"],
    ["stranger", "tavern"],
    ["member", "support"],
    ["moderator", "support"],
  ])("signs %s's subscription to %s", async (userId, conversationId) => {
    const channelName = conversationChannel(conversationId);
    expect(await authorize(userId, channelName)).toEqual({
      success: true,
      message: "Subscription authorized",
      auth: expectedAuth(channelName),
    });
  });

  it("signs an account's own inbox notifications", async () => {
    const channelName = inboxChannel("member");
    expect(await authorize("member", channelName)).toEqual({
      success: true,
      message: "Subscription authorized",
      auth: expectedAuth(channelName),
    });
  });

  it.each([
    ["stranger", inboxChannel("member")],
    ["moderator", inboxChannel("member")],
    ["stranger", conversationChannel("inbox")],
    ["stranger", conversationChannel("support")],
    ["member", conversationChannel("missing")],
    ["member", "inbox"],
    ["member", "private-user-member"],
  ])("refuses %s on %s without a signature", async (userId, channelName) => {
    const result = await authorize(userId, channelName);
    expect(result.success).toBe(false);
    expect(result.auth).toBeUndefined();
  });

  it("rejects a malformed socket id", async () => {
    const caller = await callerFor(commentsRouter, "member");
    await expect(
      caller.authorizeConversationChannel({
        socketId: "1234.5678\n",
        channelName: conversationChannel("inbox"),
      }),
    ).rejects.toThrow();
  });
});
