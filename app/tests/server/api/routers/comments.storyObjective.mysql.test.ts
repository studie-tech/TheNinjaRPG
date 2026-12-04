import { afterEach, beforeEach, expect, it, vi } from "bun:test";
import { eq } from "drizzle-orm";
import { BLACKSTEEL_CHAPTERS } from "@/drizzle/constants";
import {
  conversation,
  conversationComment,
  quest,
  questHistory,
  user2conversation,
  userData,
  userVote,
} from "@/drizzle/schema";
import { Pusher } from "@/libs/pusher";
import { commentsRouter } from "@/server/api/routers/comments";
import {
  insertQuestHistory,
  insertQuests,
  insertUsers,
  insertUserVotes,
} from "../../../setup/factories";
import { stubRateLimitTransport } from "../../../setup/rateLimit";
import {
  callerFor,
  describeWithDatabase,
  getTestDatabase,
  resetTables,
} from "../../../setup/testDatabase";

const QUEST_ID = BLACKSTEEL_CHAPTERS[0].questId;

describeWithDatabase("a message that finishes a story objective", () => {
  beforeEach(async () => {
    stubRateLimitTransport();
    vi.spyOn(Pusher.prototype, "trigger").mockResolvedValue(undefined);
    await resetTables(
      conversationComment,
      user2conversation,
      conversation,
      questHistory,
      quest,
      userVote,
      userData,
    );
    await insertUsers([
      {
        userId: "greeter",
        status: "AWAKE",
        rank: "GENIN",
        level: 10,
        questData: [{ id: QUEST_ID, goals: [{ id: "hello", done: false, value: 0 }] }],
      } as never,
      { userId: "friend", level: 10 },
    ]);
    await insertUserVotes([{ userId: "greeter" }]);
    await insertQuests([
      {
        id: QUEST_ID,
        content: {
          objectives: [
            {
              id: "hello",
              task: "send_message",
              value: 1,
              description: "",
              successDescription: "",
            },
          ] as never,
        },
      },
    ]);
    await insertQuestHistory([{ userId: "greeter", questId: QUEST_ID }]);
    const db = await getTestDatabase();
    await db.insert(conversation).values({
      id: "private-convo",
      title: "Hello",
      isPublic: false,
      createdById: "greeter",
    });
    await db.insert(user2conversation).values([
      { userId: "greeter", conversationId: "private-convo" },
      { userId: "friend", conversationId: "private-convo" },
    ]);
  });
  afterEach(() => vi.restoreAllMocks());

  it("returns the advanced trackers so the open guide moves on", async () => {
    const api = await callerFor(commentsRouter, "greeter");
    const result = await api.createConversationComment({
      object_id: "private-convo",
      comment: "Hello, everyone!",
      quoteIds: null,
      senderId: null,
    });
    expect(result.success).toBe(true);
    const goal = result.userPatch?.questData
      ?.find((tracker) => tracker.id === QUEST_ID)
      ?.goals.find((entry) => entry.id === "hello");
    expect(goal?.done).toBe(true);
    expect(result.userDelta).toEqual({});
  });

  it("confirms an unchanged profile when the message advances no objective", async () => {
    const db = await getTestDatabase();
    await db
      .update(userData)
      .set({
        questData: [
          { id: QUEST_ID, goals: [{ id: "hello", done: true, value: 1 }] },
        ] as never,
      })
      .where(eq(userData.userId, "greeter"));
    const api = await callerFor(commentsRouter, "greeter");
    const result = await api.createConversationComment({
      object_id: "private-convo",
      comment: "Hello again!",
      quoteIds: null,
      senderId: null,
    });
    expect(result.success).toBe(true);
    expect(result.userPatch).toBeUndefined();
    expect(result.userDelta).toEqual({});
  });
});
