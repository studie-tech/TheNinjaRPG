import { expect, it } from "bun:test";
import { buildReportStatistics } from "@/libs/reportStatistics";
import { getReportStatisticsWindow } from "@/utils/time";
import { reportStatisticsSchema } from "@/validators/reports";

const input = {
  startDate: "2026-12-01",
  endDate: "2026-12-03",
  interval: "daily" as const,
};

it("compares equal elapsed windows including a partial current UTC day", () => {
  const window = getReportStatisticsWindow(input, new Date("2026-12-03T12:00:00Z"));
  expect(window.end.toISOString()).toBe("2026-12-03T12:00:00.000Z");
  expect(+window.end - +window.start).toBe(+window.start - +window.previousStart);
  expect(window.previousStart.toISOString()).toBe("2026-11-28T12:00:00.000Z");
});

it("keeps calendar bounds at UTC midnight across daylight-saving transitions", () => {
  const window = getReportStatisticsWindow(
    { startDate: "2026-03-28", endDate: "2026-03-30" },
    new Date("2026-04-01T00:00:00Z"),
  );
  expect(window.end.toISOString()).toBe("2026-03-31T00:00:00.000Z");
  expect(+window.end - +window.start).toBe(3 * 24 * 60 * 60 * 1000);
});

it("rejects early years that UTC calendar helpers would expand beyond the bounded range", () => {
  for (const year of ["0000", "0001", "0099"]) {
    expect(
      reportStatisticsSchema.safeParse({
        ...input,
        startDate: `${year}-12-01`,
        endDate: `${year}-12-01`,
      }).success,
    ).toBe(false);
  }
  const accepted = reportStatisticsSchema.parse({
    ...input,
    startDate: "0100-12-01",
    endDate: "0101-12-01",
  });
  const window = getReportStatisticsWindow(accepted, new Date("2026-12-05"));
  expect(+window.end - +window.start).toBe(366 * 24 * 60 * 60 * 1000);
});

it("preserves inactive staff, excludes ordinary comments and keeps accusations out of decision totals", () => {
  const window = getReportStatisticsWindow(input, new Date("2026-12-05T00:00:00Z"));
  const event = {
    userId: "mod",
    date: "2026-12-02",
    period: "current" as const,
    count: 2,
  };
  const result = buildReportStatistics(
    [
      {
        userId: "mod",
        username: "Mod",
        avatar: null,
        role: "MODERATOR",
        rank: "JONIN",
      },
      {
        userId: "idle",
        username: "Idle",
        avatar: null,
        role: "CONTENT",
        rank: "CHUNIN",
      },
    ],
    [{ ...event, count: 9 }],
    [event],
    [
      { ...event, decision: "OFFICIAL_WARNING" },
      { ...event, decision: null, count: 99 },
      { ...event, period: "previous", decision: "BAN_ACTIVATED", count: 3 },
    ],
    [],
    input,
    window,
  );
  expect(result.staff.find((member) => member.userId === "idle")?.total).toBe(0);
  expect(result.totals).toMatchObject({ received: 9, filed: 2, total: 2, warnings: 2 });
  expect(result.previous).toMatchObject({ total: 3, bans: 3 });
  expect(result.trend.map((row) => row.total)).toEqual([0, 2, 0]);
});

it("groups partial boundary weeks on Monday and rejects inverted or unbounded dates", () => {
  const weekly = { ...input, interval: "weekly" as const };
  const result = buildReportStatistics(
    [],
    [],
    [],
    [],
    [],
    weekly,
    getReportStatisticsWindow(weekly, new Date("2026-12-05")),
  );
  expect(result.trend.map((row) => row.date)).toEqual(["2026-11-30"]);
  expect(
    reportStatisticsSchema.safeParse({ ...input, startDate: "2026-12-04" }).success,
  ).toBe(false);
  expect(
    reportStatisticsSchema.safeParse({ ...input, startDate: "2024-01-01" }).success,
  ).toBe(false);
  expect(
    reportStatisticsSchema.safeParse({ ...input, endDate: "2026-02-31" }).success,
  ).toBe(false);
});

it("adds support contributions to current, previous and weekly activity counts", () => {
  const weekly = { ...input, interval: "weekly" as const };
  const result = buildReportStatistics(
    [
      {
        userId: "mod",
        username: "Mod",
        avatar: null,
        role: "MODERATOR",
        rank: "JONIN",
      },
    ],
    [],
    [],
    [
      {
        userId: "mod",
        date: "2026-12-02",
        period: "current",
        decision: "OFFICIAL_WARNING",
        count: 2,
      },
    ],
    [
      { userId: "mod", date: "2026-12-01", period: "current", count: 3 },
      { userId: "mod", date: "2026-11-29", period: "previous", count: 1 },
      { userId: "former", date: "2026-12-01", period: "current", count: 99 },
    ],
    weekly,
    getReportStatisticsWindow(weekly, new Date("2026-12-05")),
  );
  expect(result.staff[0]).toMatchObject({
    supportTickets: 3,
    total: 5,
    previous: { supportTickets: 1, total: 1 },
  });
  expect(result.totals).toMatchObject({ supportTickets: 3, warnings: 2, total: 5 });
  expect(result.previous).toMatchObject({ supportTickets: 1, total: 1 });
  expect(result.trend).toEqual([
    expect.objectContaining({ date: "2026-11-30", supportTickets: 3, total: 5 }),
  ]);
});
