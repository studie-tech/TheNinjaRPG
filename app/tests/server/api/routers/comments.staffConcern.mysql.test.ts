import { afterEach, beforeEach, expect, it, vi } from "bun:test";
import { eq } from "drizzle-orm";
import OpenAI from "openai";
import {
  conversation,
  conversationComment,
  user2conversation,
  userData,
} from "@/drizzle/schema";
import * as moderation from "@/libs/moderation/defer";
import { Pusher } from "@/libs/pusher";
import { commentsRouter } from "@/server/api/routers/comments";
import { insertUsers } from "../../../setup/factories";
import { stubRateLimitTransport } from "../../../setup/rateLimit";
import {
  callerFor,
  describeWithDatabase,
  getTestDatabase,
  resetTables,
} from "../../../setup/testDatabase";

const input = (
  object_id: string,
  comment = "The admins give their friends free stats",
) => ({
  object_id,
  comment,
  quoteIds: null,
  senderId: null,
});

let probability = 0.99;
const provider = () => vi.spyOn(OpenAI.prototype, "fetchWithTimeout");

describeWithDatabase("staff concern notices on inbox and tavern messages", () => {
  beforeEach(async () => {
    probability = 0.99;
    stubRateLimitTransport({ unexpectedRequestMessage: "Unexpected HTTP request" });
    vi.spyOn(Pusher.prototype, "trigger").mockResolvedValue(undefined);
    vi.spyOn(moderation, "deferModeration").mockImplementation(() => {});
    provider().mockImplementation(async () =>
      Response.json({
        answers: [{ name: "staff_concern", type: "predicate", probability }],
      }),
    );
    await resetTables(conversationComment, user2conversation, conversation, userData);
    await insertUsers([
      { userId: "sender", level: 50 },
      { userId: "friend", level: 50 },
      { userId: "stranger", level: 50 },
    ]);
    const db = await getTestDatabase();
    await db.insert(conversation).values([
      {
        id: "inbox",
        title: "Private conversation",
        createdById: "sender",
        isPublic: false,
      },
      { id: "tavern", title: "Global", isPublic: true },
      { id: "support", title: "Support", isStaffAvailable: true, isPublic: false },
    ]);
    await db.insert(user2conversation).values([
      { conversationId: "inbox", userId: "sender" },
      { conversationId: "inbox", userId: "friend" },
      { conversationId: "support", userId: "sender" },
    ]);
  });
  afterEach(() => vi.restoreAllMocks());

  it.each(["inbox", "tavern"])(
    "stores and returns the flag for %s, then clears and restores it on edits",
    async (conversationId) => {
      const caller = await callerFor(commentsRouter, "sender");
      const sent = await caller.createConversationComment(input(conversationId));
      expect(sent.success).toBe(true);
      const commentId = sent.commentId!;
      const listed = await caller.getConversationComments({
        convo_id: conversationId,
        limit: 20,
      });
      expect(listed.data.find((row) => row.id === commentId)?.staffConcern).toBe(true);
      expect(
        (await caller.fetchConversationComment({ commentId, conversationId }))
          ?.staffConcern,
      ).toBe(true);

      probability = 0.02;
      expect(
        (
          await caller.editConversationComment(
            input(commentId, "Thanks for explaining"),
          )
        ).success,
      ).toBe(true);
      let saved = await (await getTestDatabase()).query.conversationComment.findFirst({
        where: eq(conversationComment.id, commentId),
      });
      expect(saved?.staffConcern).toBe(false);
      expect(saved?.content).toBe("Thanks for explaining");

      probability = 0.99;
      expect((await caller.editConversationComment(input(commentId))).success).toBe(
        true,
      );
      saved = await (await getTestDatabase()).query.conversationComment.findFirst({
        where: eq(conversationComment.id, commentId),
      });
      expect(saved?.staffConcern).toBe(true);
    },
  );

  it("classifies the first inbox message and its title", async () => {
    const caller = await callerFor(commentsRouter, "sender");
    const sent = await caller.createConversation({
      title: "Suspected staff favoritism",
      comment: "Can we discuss this?",
      users: ["friend"],
      senderId: null,
    });
    expect(sent.success).toBe(true);
    const rows = await (await getTestDatabase()).query.conversationComment.findMany({
      where: eq(conversationComment.conversationId, sent.conversationId!),
    });
    expect(rows).toHaveLength(1);
    expect(rows[0]?.staffConcern).toBe(true);
    const body = JSON.parse(String(provider().mock.calls[0]?.[1]?.body));
    expect(JSON.parse(body.input).title).toBe("Suspected staff favoritism");
  });

  it("does not classify messages already sent to staff for help", async () => {
    const caller = await callerFor(commentsRouter, "sender");
    expect((await caller.createConversationComment(input("support"))).success).toBe(
      true,
    );
    expect(provider()).not.toHaveBeenCalled();
  });

  it("does not call the provider for an unauthorized sender", async () => {
    const caller = await callerFor(commentsRouter, "stranger");
    expect((await caller.createConversationComment(input("inbox"))).success).toBe(
      false,
    );
    expect(provider()).not.toHaveBeenCalled();
  });

  it("preserves delivery and clears an obsolete notice when classification is unavailable", async () => {
    const caller = await callerFor(commentsRouter, "sender");
    const sent = await caller.createConversationComment(input("inbox"));
    provider().mockResolvedValue(
      Response.json({ error: { message: "unavailable" } }, { status: 503 }),
    );
    expect(
      (
        await caller.editConversationComment(
          input(sent.commentId!, "Let's talk about quests"),
        )
      ).success,
    ).toBe(true);
    const edited = await caller.fetchConversationComment({
      commentId: sent.commentId!,
      conversationId: "inbox",
    });
    expect(edited?.content).toBe("Let's talk about quests");
    expect(edited?.staffConcern).toBe(false);
    const second = await caller.createConversationComment(input("inbox"));
    expect(second.success).toBe(true);
    expect(
      (
        await caller.fetchConversationComment({
          commentId: second.commentId!,
          conversationId: "inbox",
        })
      )?.staffConcern,
    ).toBe(false);
  });
});
