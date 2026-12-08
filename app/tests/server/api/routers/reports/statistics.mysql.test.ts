import { afterEach, beforeEach, expect, it, setSystemTime, vi } from "bun:test";
import { userData, userReport, userReportComment } from "@/drizzle/schema";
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
    await resetTables(userReportComment, userReport, userData);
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
});
