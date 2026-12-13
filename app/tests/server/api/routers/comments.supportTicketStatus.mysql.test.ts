import { afterEach, beforeEach, expect, it, vi } from "bun:test";
import { eq } from "drizzle-orm";
import type { SupportTicketStatus } from "@/drizzle/constants";
import {
  conversation,
  conversationComment,
  supportTicket,
  supportTicketActivity,
  user2conversation,
  userData,
} from "@/drizzle/schema";
import { Pusher } from "@/libs/pusher";
import { commentsRouter } from "@/server/api/routers/comments";
import { RESTRICTED_PUBLIC_TICKET_REPLY_MESSAGE } from "@/utils/permissions";
import { insertUsers } from "../../../setup/factories";
import { stubRateLimitTransport } from "../../../setup/rateLimit";
import {
  callerFor,
  describeWithDatabase,
  getTestDatabase,
  resetTables,
} from "../../../setup/testDatabase";

const insertTicket = async (status: SupportTicketStatus) => {
  const db = await getTestDatabase();
  await db.insert(conversation).values({
    id: "ticket-convo",
    title: "Help with my account",
    isPublic: false,
    isStaffAvailable: true,
    createdById: "player",
  });
  await db
    .insert(user2conversation)
    .values({ userId: "player", conversationId: "ticket-convo" });
  await db.insert(supportTicket).values({
    id: "ticket",
    title: "Help with my account",
    description: "I cannot reach my character after the latest update.",
    category: "ACCOUNT_ISSUE",
    status,
    conversationId: "ticket-convo",
    createdByUserId: "player",
  });
};

const reply = async (userId: string) => {
  const api = await callerFor(commentsRouter, userId);
  const result = await api.createConversationComment({
    object_id: "ticket-convo",
    comment: "Any update on this ticket?",
    quoteIds: null,
    senderId: null,
  });
  expect(result.success).toBe(true);
};

const ticketStatus = async () => {
  const db = await getTestDatabase();
  const ticket = await db.query.supportTicket.findFirst({
    where: eq(supportTicket.id, "ticket"),
  });
  return ticket?.status;
};

describeWithDatabase("support ticket status after a comment", () => {
  beforeEach(async () => {
    stubRateLimitTransport();
    vi.spyOn(Pusher.prototype, "trigger").mockResolvedValue(undefined);
    await resetTables(
      supportTicketActivity,
      supportTicket,
      conversationComment,
      user2conversation,
      conversation,
      userData,
    );
    await insertUsers([
      { userId: "player", level: 50 },
      { userId: "staff", level: 50, role: "MODERATOR" },
    ]);
  });
  afterEach(() => vi.restoreAllMocks());

  it("keeps an unanswered ticket OPEN when its creator replies", async () => {
    await insertTicket("OPEN");
    await reply("player");
    expect(await ticketStatus()).toBe("OPEN");
    const db = await getTestDatabase();
    expect(await db.query.supportTicketActivity.findMany()).toHaveLength(0);
  });

  it.each(["IN_PROGRESS", "WAITING_FOR_USER"] as const)(
    "hands a %s ticket back to staff when its creator replies",
    async (status) => {
      await insertTicket(status);
      await reply("player");
      expect(await ticketStatus()).toBe("WAITING_FOR_STAFF");
      const db = await getTestDatabase();
      const activities = await db.query.supportTicketActivity.findMany();
      expect(activities).toHaveLength(1);
      expect(activities[0]).toMatchObject({
        ticketId: "ticket",
        authorId: "player",
        action: "STATUS_CHANGED",
        oldValue: status,
        newValue: "WAITING_FOR_STAFF",
      });
    },
  );

  it.each(["OPEN", "WAITING_FOR_STAFF", "WAITING_FOR_USER"] as const)(
    "puts a %s ticket in progress when staff reply",
    async (status) => {
      await insertTicket(status);
      await reply("staff");
      expect(await ticketStatus()).toBe("IN_PROGRESS");
    },
  );

  it("does not reopen a resolved ticket on a reply", async () => {
    await insertTicket("RESOLVED");
    await reply("player");
    await reply("staff");
    expect(await ticketStatus()).toBe("RESOLVED");
  });
  it("stores images from hosts a player chose as links in a ticket's conversation", async () => {
    await insertTicket("OPEN");
    const pixel = "https://tracker.example/pixel.gif";
    const api = await callerFor(commentsRouter, "player");
    const result = await api.createConversationComment({
      object_id: "ticket-convo",
      comment: `<p>Screenshot <img src="${pixel}"></p>`,
      quoteIds: null,
      senderId: null,
    });
    expect(result.success).toBe(true);
    const db = await getTestDatabase();
    const [comment] = await db.query.conversationComment.findMany({
      where: eq(conversationComment.conversationId, "ticket-convo"),
    });
    expect(comment?.content).not.toContain("<img");
    expect(comment?.content).toContain(`<a href="${pixel}">${pixel}</a>`);
  });

  it("shows images a stored message took from other hosts as links to staff", async () => {
    await insertTicket("OPEN");
    const pixel = "https://tracker.example/pixel.gif";
    const quote =
      '<blockquote author="player" date="01/02/2026" data-comment-id="first">Earlier</blockquote>';
    const db = await getTestDatabase();
    await db.insert(conversationComment).values({
      id: "stored",
      conversationId: "ticket-convo",
      userId: "player",
      authorId: "player",
      content: `${quote}\n\n<p>Screenshot <img src="${pixel}"></p>`,
    });
    const api = await callerFor(commentsRouter, "staff");
    const page = await api.getConversationComments({
      convo_id: "ticket-convo",
      limit: 10,
    });
    const content = page.data.find((comment) => comment.id === "stored")?.content;
    expect(content).not.toContain("<img");
    expect(content).toContain(`<a href="${pixel}">${pixel}</a>`);
    expect(content).toContain(quote);
  });

  it("refuses a banned creator's reply while their ticket is public", async () => {
    await insertTicket("OPEN");
    const db = await getTestDatabase();
    await Promise.all([
      db.update(userData).set({ isBanned: true }).where(eq(userData.userId, "player")),
      db
        .update(conversation)
        .set({ isPublic: true })
        .where(eq(conversation.id, "ticket-convo")),
    ]);
    const api = await callerFor(commentsRouter, "player");
    const send = () =>
      api.createConversationComment({
        object_id: "ticket-convo",
        comment: "Please lift my ban",
        quoteIds: null,
        senderId: null,
      });
    const refused = await send();
    expect(refused.success).toBe(false);
    expect(refused.message).toBe(RESTRICTED_PUBLIC_TICKET_REPLY_MESSAGE);
    await db
      .update(conversation)
      .set({ isPublic: false })
      .where(eq(conversation.id, "ticket-convo"));
    expect((await send()).success).toBe(true);
  });
});
