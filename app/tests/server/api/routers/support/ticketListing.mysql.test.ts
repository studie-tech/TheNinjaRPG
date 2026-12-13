import { beforeEach, expect, it } from "bun:test";
import { eq } from "drizzle-orm";
import {
  cannedResponse,
  supportTicket,
  supportTicketActivity,
  userData,
} from "@/drizzle/schema";
import {
  MASKED_STAFF_USER_ID,
  RESTRICTED_TICKET_PUBLISH_MESSAGE,
} from "@/libs/support";
import { supportRouter } from "@/server/api/routers/support";
import { insertUsers } from "../../../../setup/factories";
import {
  callerFor,
  describeWithDatabase,
  getTestDatabase,
  resetTables,
} from "../../../../setup/testDatabase";

const day = 86_400_000;
const start = Date.UTC(2026, 0, 10);

type TicketFilters = Parameters<
  ReturnType<typeof supportRouter.createCaller>["getTickets"]
>[0];

const ids = async (userId: string, filters: TicketFilters) => {
  const caller = await callerFor(supportRouter, userId);
  return (await caller.getTickets(filters)).data.map((ticket) => ticket?.id);
};

describeWithDatabase("support ticket listing", () => {
  beforeEach(async () => {
    await resetTables(cannedResponse, supportTicket, supportTicketActivity, userData);
    await insertUsers([
      { userId: "player", username: "Player" },
      { userId: "staff", username: "Staff", role: "MODERATOR" },
      { userId: "banned", username: "Banned", isBanned: true },
    ]);
    const tickets = [
      {
        id: "a",
        priority: "HIGH",
        status: "OPEN",
        category: "BUG_REPORT",
        isPublic: false,
        title: "Broken map",
        tags: ["map"],
        createdByUserId: "player",
        assignedToUserId: "staff",
      },
      {
        id: "b",
        priority: "LOW",
        status: "RESOLVED",
        category: "OTHER",
        isPublic: true,
        title: "Thanks",
        tags: [],
        createdByUserId: "staff",
        assignedToUserId: null,
      },
      {
        id: "c",
        priority: "URGENT",
        status: "CLOSED",
        category: "BUG_REPORT",
        isPublic: false,
        title: "Private",
        tags: ["map", "pvp"],
        createdByUserId: "staff",
        assignedToUserId: null,
      },
    ] as const;
    await (await getTestDatabase()).insert(supportTicket).values(
      tickets.map((ticket, index) => ({
        ...ticket,
        tags: [...ticket.tags],
        description: `Description ${ticket.id}`,
        conversationId: ticket.id,
        createdAt: new Date(start + index * day),
        updatedAt: new Date(start + (2 - index) * day),
      })),
    );
  });

  it("orders by each supported column and direction, newest first by default", async () => {
    expect(await ids("staff", {})).toEqual(["c", "b", "a"]);
    expect(await ids("staff", { orderDirection: "asc" })).toEqual(["a", "b", "c"]);
    expect(await ids("staff", { orderBy: "updatedAt" })).toEqual(["a", "b", "c"]);
    expect(await ids("staff", { orderBy: "updatedAt", orderDirection: "asc" })).toEqual(
      ["c", "b", "a"],
    );
    expect(await ids("staff", { orderBy: "priority", orderDirection: "asc" })).toEqual([
      "b",
      "a",
      "c",
    ]);
    expect(await ids("staff", { orderBy: "priority" })).toEqual(["c", "a", "b"]);
    expect(await ids("staff", { orderBy: "status", orderDirection: "asc" })).toEqual([
      "a",
      "b",
      "c",
    ]);
  });

  it("combines every filter", async () => {
    const newest = { orderDirection: "asc" } as const;
    expect(await ids("staff", { ...newest, status: ["OPEN", "CLOSED"] })).toEqual([
      "a",
      "c",
    ]);
    expect(await ids("staff", { ...newest, category: ["BUG_REPORT"] })).toEqual([
      "a",
      "c",
    ]);
    expect(await ids("staff", { ...newest, priority: ["LOW", "HIGH"] })).toEqual([
      "a",
      "b",
    ]);
    expect(await ids("staff", { assignedToUserId: "staff" })).toEqual(["a"]);
    expect(await ids("staff", { ...newest, createdByUserId: "staff" })).toEqual([
      "b",
      "c",
    ]);
    expect(await ids("staff", { isPublic: true })).toEqual(["b"]);
    expect(await ids("staff", { isPublic: false, ...newest })).toEqual(["a", "c"]);
    expect(await ids("staff", { search: "Description b" })).toEqual(["b"]);
    expect(await ids("staff", { search: "Broken" })).toEqual(["a"]);
    expect(
      await ids("staff", { dateFrom: new Date(start + day).toISOString(), ...newest }),
    ).toEqual(["b", "c"]);
    expect(
      await ids("staff", { dateTo: new Date(start + day).toISOString(), ...newest }),
    ).toEqual(["a", "b"]);
    expect(await ids("staff", { tags: ["pvp"] })).toEqual(["c"]);
    expect(await ids("staff", { tags: ["pvp", "map"], ...newest })).toEqual(["a", "c"]);
    expect(
      await ids("staff", {
        status: [],
        category: [],
        priority: [],
        tags: [],
        ...newest,
      }),
    ).toEqual(["a", "b", "c"]);
  });

  it("limits players to their own and public tickets", async () => {
    expect(await ids("player", { orderDirection: "asc" })).toEqual(["a", "b"]);
  });

  it("answers a missing ticket and a private ticket with their own codes", async () => {
    const player = await callerFor(supportRouter, "player");
    await expect(player.getTicket({ ticketId: "missing" })).rejects.toMatchObject({
      code: "NOT_FOUND",
      message: "Ticket not found",
    });
    await expect(player.getTicket({ ticketId: "c" })).rejects.toMatchObject({
      code: "FORBIDDEN",
      message: "Access denied",
    });
    expect(await player.getTicket({ ticketId: "a" })).toMatchObject({ id: "a" });
  });

  it("shares canned responses with staff only", async () => {
    await (await getTestDatabase()).insert(cannedResponse).values({
      id: "canned",
      title: "Greeting",
      description: "Thanks for reaching out",
      createdByUserId: "staff",
    });
    const [player, staff] = await Promise.all([
      callerFor(supportRouter, "player"),
      callerFor(supportRouter, "staff"),
    ]);
    expect(await player.getCannedResponses()).toEqual([]);
    expect(await staff.getCannedResponses()).toEqual([
      expect.objectContaining({ id: "canned", title: "Greeting" }),
    ]);
  });
  it("hides a staff member's id wherever a player sees them masked", async () => {
    await (await getTestDatabase()).insert(supportTicketActivity).values([
      { id: "act-status", ticketId: "a", authorId: "staff", action: "STATUS_CHANGED" },
      { id: "act-public", ticketId: "b", authorId: "staff", action: "UPDATED" },
    ]);
    const player = await callerFor(supportRouter, "player");
    const [own, shared, listing] = await Promise.all([
      player.getTicket({ ticketId: "a" }),
      player.getTicket({ ticketId: "b" }),
      player.getTickets({}),
    ]);
    for (const response of [own, shared, listing]) {
      expect(JSON.stringify(response)).not.toContain('"staff"');
    }
    expect(own).toMatchObject({
      createdByUserId: "player",
      assignedToUserId: MASKED_STAFF_USER_ID,
      assignedTo: { userId: MASKED_STAFF_USER_ID, username: "Staff Member" },
      activities: [
        { authorId: MASKED_STAFF_USER_ID, author: { userId: MASKED_STAFF_USER_ID } },
      ],
    });
    expect(shared).toMatchObject({
      createdByUserId: MASKED_STAFF_USER_ID,
      createdBy: { userId: MASKED_STAFF_USER_ID, username: "Staff Member" },
    });
    // Staff keep the real ids
    const staff = await callerFor(supportRouter, "staff");
    expect(await staff.getTicket({ ticketId: "a" })).toMatchObject({
      assignedToUserId: "staff",
      assignedTo: { userId: "staff", username: "Staff" },
    });
  });

  it("ignores another account's id in a player's ticket filters", async () => {
    expect(await ids("player", { assignedToUserId: "staff" })).toEqual(["b", "a"]);
    expect(await ids("player", { createdByUserId: "staff" })).toEqual(["b", "a"]);
    expect(await ids("player", { createdByUserId: "player" })).toEqual(["a"]);
  });

  it("keeps a banned author's ticket private and its public text unchanged", async () => {
    const database = await getTestDatabase();
    await database.insert(supportTicket).values([
      {
        id: "d",
        priority: "MEDIUM",
        status: "OPEN",
        category: "MODERATION_SUPPORT",
        isPublic: false,
        title: "Appeal",
        tags: [],
        description: "Private appeal",
        createdByUserId: "banned",
        conversationId: "d",
      },
      {
        id: "e",
        priority: "MEDIUM",
        status: "OPEN",
        category: "OTHER",
        isPublic: true,
        title: "Older question",
        tags: [],
        description: "Asked before the ban",
        createdByUserId: "banned",
        conversationId: "e",
      },
    ]);
    const banned = await callerFor(supportRouter, "banned");
    expect(await banned.updateTicket({ ticketId: "d", isPublic: true })).toEqual({
      success: false,
      message: RESTRICTED_TICKET_PUBLISH_MESSAGE,
    });
    expect(
      await banned.updateTicket({
        ticketId: "e",
        description: "Text that would reach every player while its author is banned",
      }),
    ).toEqual({ success: false, message: RESTRICTED_TICKET_PUBLISH_MESSAGE });
    const rows = await database
      .select({
        id: supportTicket.id,
        isPublic: supportTicket.isPublic,
        description: supportTicket.description,
      })
      .from(supportTicket)
      .where(eq(supportTicket.createdByUserId, "banned"))
      .orderBy(supportTicket.id);
    expect(rows).toEqual([
      { id: "d", isPublic: false, description: "Private appeal" },
      { id: "e", isPublic: true, description: "Asked before the ban" },
    ]);
    // Private work on the appeal stays open to them
    expect(
      await banned.updateTicket({
        ticketId: "d",
        description: "More detail for staff about the appeal, kept private to them",
      }),
    ).toMatchObject({ success: true });
  });
  it("shows stored descriptions without images from hosts their author chose", async () => {
    const pixel = "https://tracker.example/pixel.gif";
    const upload = "https://uploadthing.b-cdn.net/f/screenshot.png";
    await (await getTestDatabase())
      .update(supportTicket)
      .set({ description: `<p>Look <img src="${pixel}"><img src="${upload}"></p>` })
      .where(eq(supportTicket.id, "a"));
    const staff = await callerFor(supportRouter, "staff");
    const player = await callerFor(supportRouter, "player");
    const [staffTicket, staffList, playerTicket] = await Promise.all([
      staff.getTicket({ ticketId: "a" }),
      staff.getTickets({}),
      player.getTicket({ ticketId: "a" }),
    ]);
    const descriptions = [
      staffTicket?.description,
      staffList.data.find((ticket) => ticket?.id === "a")?.description,
      playerTicket?.description,
    ];
    for (const description of descriptions) {
      expect(description).not.toContain(`<img src="${pixel}"`);
      expect(description).toContain(`<a href="${pixel}">${pixel}</a>`);
      expect(description).toContain(`<img src="${upload}" />`);
    }
  });
});
