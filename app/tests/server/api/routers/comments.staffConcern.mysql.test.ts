import { afterEach, beforeEach, expect, it, vi } from "bun:test";
import { eq } from "drizzle-orm";
import OpenAI from "openai";
import {
  conversation,
  conversationComment,
  user2conversation,
  userData,
} from "@/drizzle/schema";
import {
  conversationChannel,
  conversationCommentContentHash,
} from "@/libs/conversationEvents";
import * as moderation from "@/libs/moderation/defer";
import { Pusher } from "@/libs/pusher";
import { commentsRouter } from "@/server/api/routers/comments";
import { afterTasks } from "../../../setup/after";
import { deferred } from "../../../setup/deferred";
import { insertUsers } from "../../../setup/factories";
import { stubRateLimitTransport } from "../../../setup/rateLimit";
import {
  callerFor,
  describeWithDatabase,
  getTestDatabase,
  recordQueries,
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
    "persists the deferred flag for %s, then clears and restores it on edits",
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
      expect(sent.content).toBe(
        listed.data.find((row) => row.id === commentId)?.content,
      );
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

  it("returns after saving before the classifier starts, then publishes a content fingerprint", async () => {
    const db = await getTestDatabase();
    const caller = commentsRouter.createCaller({
      drizzle: db,
      userId: "sender",
    } as Parameters<typeof commentsRouter.createCaller>[0]);
    const tasks: (() => unknown)[] = [];
    const sent = await afterTasks.run(tasks, () =>
      caller.createConversationComment(input("inbox")),
    );
    expect(sent.success).toBe(true);
    expect(provider()).not.toHaveBeenCalled();
    expect(
      (
        await db.query.conversationComment.findFirst({
          where: eq(conversationComment.id, sent.commentId!),
        })
      )?.staffConcern,
    ).toBe(false);
    await Promise.all(tasks.map((task) => task()));
    expect(vi.spyOn(Pusher.prototype, "trigger")).toHaveBeenCalledWith(
      conversationChannel("inbox"),
      "event",
      {
        message: "staffConcern",
        commentId: sent.commentId,
        contentHash: await conversationCommentContentHash(input("inbox").comment),
      },
    );
  });

  it.each(["changed", "case", "space", "deleted"])(
    "discards a positive result when the saved message was %s during classification",
    async (change) => {
      const db = await getTestDatabase();
      const caller = commentsRouter.createCaller({
        drizzle: db,
        userId: "sender",
      } as Parameters<typeof commentsRouter.createCaller>[0]);
      const tasks: (() => unknown)[] = [];
      const sent = await afterTasks.run(tasks, () =>
        caller.createConversationComment(input("inbox")),
      );
      const { promise: started, resolve: start } = deferred<void>();
      const { promise: response, resolve: finish } = deferred<Response>();
      provider().mockImplementation(() => {
        start();
        return response;
      });
      const work = Promise.all(tasks.map((task) => task()));
      await started;
      if (change === "deleted") {
        await db
          .delete(conversationComment)
          .where(eq(conversationComment.id, sent.commentId!));
      } else {
        const content =
          change === "case"
            ? input("inbox").comment.toLowerCase()
            : change === "space"
              ? `${input("inbox").comment} `
              : "A different discussion";
        await db
          .update(conversationComment)
          .set({ content, staffConcern: false })
          .where(eq(conversationComment.id, sent.commentId!));
      }
      finish(
        Response.json({
          answers: [{ name: "staff_concern", type: "predicate", probability: 0.99 }],
        }),
      );
      await work;
      expect(
        (
          await db.query.conversationComment.findFirst({
            where: eq(conversationComment.id, sent.commentId!),
          })
        )?.staffConcern ?? false,
      ).toBe(false);
      expect(
        vi
          .spyOn(Pusher.prototype, "trigger")
          .mock.calls.filter(
            (call) => (call[2] as { message?: string }).message === "staffConcern",
          ),
      ).toEqual([]);
    },
  );

  it("does not write or publish anything for a negative classification", async () => {
    const caller = await callerFor(commentsRouter, "sender");
    probability = 0.01;
    const { statements } = await recordQueries(() =>
      caller.createConversationComment(input("inbox")),
    );
    expect(
      statements.filter((statement) =>
        /update\s+`?ConversationComment`?/i.test(statement),
      ),
    ).toEqual([]);
    expect(
      vi
        .spyOn(Pusher.prototype, "trigger")
        .mock.calls.filter(
          (call) => (call[2] as { message?: string }).message === "staffConcern",
        ),
    ).toEqual([]);
  });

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
