import { afterEach, beforeEach, expect, it, setSystemTime, vi } from "bun:test";
import {
  conversation,
  conversationComment,
  supportTicket,
  supportTicketActivity,
  userData,
  userReport,
  userReportComment,
} from "@/drizzle/schema";
import { reportsRouter } from "@/server/api/routers/reports";
import { insertUsers } from "../../../../setup/factories";
import { aroundStatements } from "../../../../setup/statements";
import {
  callerFor,
  callerForDatabase,
  describeWithDatabase,
  getTestDatabase,
  resetTables,
} from "../../../../setup/testDatabase";

/** Report statistics aggregate whole tables, so only staff may make them run. */
describeWithDatabase("report statistics", () => {
  beforeEach(async () => {
    setSystemTime(new Date("2026-12-05T12:00:00Z"));
    await resetTables(
      supportTicketActivity,
      supportTicket,
      conversationComment,
      conversation,
      userReportComment,
      userReport,
      userData,
    );
    await insertUsers([
      { userId: "statistics-player", username: "StatisticsPlayer", role: "USER" },
      {
        userId: "statistics-moderator",
        username: "StatisticsModerator",
        role: "MODERATOR",
        rank: "JONIN",
      },
    ]);
  });

  afterEach(() => setSystemTime());

  it("rejects players before running the aggregates", async () => {
    const aggregates = vi.fn();
    const database = aroundStatements(
      await getTestDatabase(),
      userReport,
      (run) => {
        aggregates();
        return run();
      },
      { operations: ["select"] },
    );
    const caller = callerForDatabase(reportsRouter, "statistics-player", database);
    await expect(
      caller.getReportStatistics({
        startDate: "2026-12-01",
        endDate: "2026-12-03",
        interval: "daily",
      }),
    ).rejects.toMatchObject({
      code: "UNAUTHORIZED",
      message: "You cannot view this page",
    });
    expect(aggregates).not.toHaveBeenCalled();
  });

  it("returns the staff roster and empty tallies to staff", async () => {
    const caller = await callerFor(reportsRouter, "statistics-moderator");
    const result = await caller.getReportStatistics({
      startDate: "2026-12-01",
      endDate: "2026-12-03",
      interval: "daily",
    });
    expect(result.staff).toEqual([
      expect.objectContaining({
        userId: "statistics-moderator",
        role: "MODERATOR",
        rank: "JONIN",
        total: 0,
        supportTickets: 0,
      }),
    ]);
    expect(result.totals.total).toBe(0);
    expect(result.trend).toHaveLength(3);
  });

  it("filters reports by submission time and decisions by their own event time", async () => {
    const database = await getTestDatabase();
    const report = (id: string, createdAt: string) => ({
      id,
      createdAt: new Date(createdAt),
      reporterUserId: "statistics-moderator",
      reportedUserId: "statistics-moderator",
      system: "forum_comment",
      infraction: {},
      reason: "Fixture",
      aiInterpretation: "",
    });
    await database
      .insert(userReport)
      .values([
        report("current", "2026-12-01T00:00:00Z"),
        report("old", "2026-11-01T00:00:00Z"),
        report("previous", "2026-11-28T00:00:00Z"),
        report("excluded", "2026-12-04T00:00:00Z"),
      ]);
    await database.insert(userReportComment).values([
      {
        id: "ban",
        userId: "statistics-moderator",
        reportId: "old",
        content: "Decision on old report",
        createdAt: new Date("2026-12-02T00:00:00Z"),
        decision: "BAN_ACTIVATED",
      },
      {
        id: "clear",
        userId: "statistics-moderator",
        reportId: "old",
        content: "Subsequent decision",
        createdAt: new Date("2026-12-03T23:59:59Z"),
        decision: "REPORT_CLEARED",
      },
      {
        id: "comment",
        userId: "statistics-moderator",
        reportId: "old",
        content: "Discussion",
        createdAt: new Date("2026-12-02T00:00:00Z"),
      },
      {
        id: "player",
        userId: "statistics-player",
        reportId: "old",
        content: "Not staff activity",
        createdAt: new Date("2026-12-02T00:00:00Z"),
        decision: "REPORT_CLEARED",
      },
      {
        id: "prior",
        userId: "statistics-moderator",
        reportId: "old",
        content: "Previous decision",
        createdAt: new Date("2026-11-29T00:00:00Z"),
        decision: "OFFICIAL_WARNING",
      },
    ]);
    await database.insert(userReportComment).values([
      {
        id: "trade",
        userId: "statistics-moderator",
        reportId: "old",
        content: "Trade sanction",
        createdAt: new Date("2026-12-02T00:00:00Z"),
        decision: "TRADE_BAN_ACTIVATED",
      },
      {
        id: "escalate",
        userId: "statistics-moderator",
        reportId: "old",
        content: "Escalation",
        createdAt: new Date("2026-12-02T00:00:00Z"),
        decision: "BAN_ESCALATED",
      },
    ]);
    const caller = await callerFor(reportsRouter, "statistics-moderator");
    const result = await caller.getReportStatistics({
      startDate: "2026-12-01",
      endDate: "2026-12-03",
      interval: "daily",
    });
    expect(result.totals).toMatchObject({
      received: 1,
      filed: 1,
      total: 4,
      tradeBans: 1,
      escalations: 1,
      bans: 1,
      cleared: 1,
    });
    expect(result.previous).toMatchObject({
      received: 1,
      filed: 1,
      total: 1,
      warnings: 1,
    });
    expect(result.trend.map((row) => row.total)).toEqual([0, 3, 1]);
  });

  it("counts each ticket once per staff actor and window using replies and resolutions, excluding unrelated or automated work", async () => {
    const db = await getTestDatabase();
    const mod = "statistics-moderator";
    const player = "statistics-player";
    const other = "statistics-other-staff";
    await insertUsers([{ userId: other, username: "StatisticsOwner", role: "OWNER" }]);
    const ticketIds = [
      "old",
      "shared",
      "resolved",
      "legacy-closed",
      "legacy-comment",
      "self",
      "assigned",
      "automatic",
      "boundary",
    ];
    await db.insert(supportTicket).values(
      ticketIds.map((id) => ({
        id,
        title: id,
        description: "Fixture",
        category: "OTHER" as const,
        conversationId: `support-${id}`,
        createdByUserId: id === "self" ? mod : player,
        assignedToUserId: mod,
        createdAt: new Date("2026-10-01"),
      })),
    );
    const reply = (
      id: string,
      ticket: string,
      date: string,
      authorId = mod,
      userId = authorId,
    ) => ({
      id,
      conversationId: `support-${ticket}`,
      createdAt: new Date(date),
      authorId,
      userId,
      content: "Fixture reply",
    });
    await db
      .insert(conversationComment)
      .values([
        reply("first", "old", "2026-12-01T00:00:00Z", mod, player),
        reply("repeat", "old", "2026-12-02T10:00:00Z"),
        reply("shared-mod", "shared", "2026-12-02T12:00:00Z"),
        reply("shared-other", "shared", "2026-12-03T12:00:00Z", other),
        reply("previous", "old", "2026-11-29T12:00:00Z"),
        reply("self-reply", "self", "2026-12-01T12:00:00Z"),
        reply("player-reply", "old", "2026-12-01T12:00:00Z", player),
        reply("displayed-staff", "boundary", "2026-12-01T12:00:00Z", player, mod),
        reply("ordinary-chat", "not-a-ticket", "2026-12-01T12:00:00Z"),
        reply("too-late", "boundary", "2026-12-04T00:00:00Z"),
        reply("too-early", "boundary", "2026-11-27T23:59:59Z"),
      ]);
    const activity = (id: string, ticketId: string, createdAt: string) => ({
      id,
      ticketId,
      authorId: mod,
      createdAt: new Date(createdAt),
    });
    await db.insert(supportTicketActivity).values([
      {
        ...activity("resolve-after-reply", "old", "2026-12-03T12:00:00Z"),
        action: "STATUS_CHANGED",
        newValue: "RESOLVED",
      },
      {
        ...activity("resolve-before-reply", "shared", "2026-12-01T15:00:00Z"),
        action: "STATUS_CHANGED",
        newValue: "CLOSED",
      },
      {
        ...activity("resolve-only", "resolved", "2026-12-03T23:59:59Z"),
        action: "STATUS_CHANGED",
        newValue: "RESOLVED",
      },
      {
        ...activity("legacy-close", "legacy-closed", "2026-12-02T15:00:00Z"),
        action: "CLOSED",
      },
      {
        ...activity("legacy-comment", "legacy-comment", "2026-12-02T16:00:00Z"),
        action: "COMMENTED",
      },
      {
        ...activity("self-resolve", "self", "2026-12-01T15:00:00Z"),
        action: "STATUS_CHANGED",
        newValue: "RESOLVED",
      },
      {
        ...activity("assign", "assigned", "2026-12-01T15:00:00Z"),
        action: "ASSIGNED",
        newValue: mod,
      },
      {
        ...activity("progress", "assigned", "2026-12-01T15:00:00Z"),
        action: "STATUS_CHANGED",
        newValue: "IN_PROGRESS",
      },
      {
        ...activity("github", "automatic", "2026-12-01T15:00:00Z"),
        action: "STATUS_CHANGED",
        newValue: "RESOLVED",
        metadata: { source: "github_webhook" },
      },
      {
        ...activity("player-resolve", "boundary", "2026-12-01T15:00:00Z"),
        authorId: player,
        action: "STATUS_CHANGED",
        newValue: "RESOLVED",
      },
      {
        ...activity("orphan", "deleted-ticket", "2026-12-01T15:00:00Z"),
        action: "CLOSED",
      },
    ]);
    await db.insert(userReport).values({
      id: "combined-report",
      reporterUserId: player,
      reportedUserId: mod,
      system: "forum_comment",
      infraction: {},
      reason: "Fixture",
      aiInterpretation: "",
    });
    await db.insert(userReportComment).values({
      id: "combined-decision",
      reportId: "combined-report",
      userId: mod,
      content: "Fixture",
      createdAt: new Date("2026-12-02T00:00:00Z"),
      decision: "BAN_ACTIVATED",
    });
    const caller = await callerFor(reportsRouter, mod);
    const result = await caller.getReportStatistics({
      startDate: "2026-12-01",
      endDate: "2026-12-03",
      interval: "daily",
    });
    expect(result.staff.find((member) => member.userId === mod)).toMatchObject({
      supportTickets: 5,
      bans: 1,
      total: 6,
      previous: { supportTickets: 1, total: 1 },
    });
    expect(result.staff.find((member) => member.userId === other)).toMatchObject({
      supportTickets: 1,
      total: 1,
    });
    expect(result.totals).toMatchObject({ supportTickets: 6, bans: 1, total: 7 });
    expect(result.previous).toMatchObject({ supportTickets: 1, total: 1 });
    expect(result.trend.map((row) => row.supportTickets)).toEqual([2, 2, 2]);
    expect(result.trend.map((row) => row.total)).toEqual([2, 3, 2]);
  });
});
