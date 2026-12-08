import type { UserRank, UserRole } from "@/drizzle/constants";
import type { ReportAction } from "@/drizzle/schema";
import {
  DAY_S,
  type getReportStatisticsWindow,
  getUtcDayKey,
  periodStart,
} from "@/utils/time";
import type { ReportStatisticsInput } from "@/validators/reports";

/** Aggregate recorded activity, preserving zero-activity staff and zero-filled periods. */
export const buildReportStatistics = (
  staff: StatisticsStaff[],
  received: StatisticsEvent[],
  filed: StatisticsEvent[],
  decisions: StatisticsDecision[],
  support: StatisticsEvent[],
  input: ReportStatisticsInput,
  window: ReturnType<typeof getReportStatisticsWindow>,
) => {
  const roster = new Map(
    staff.map((member) => [
      member.userId,
      { ...member, ...emptyCounts(), previous: emptyCounts() },
    ]),
  );
  const periods = new Map<string, StatisticsCounts>();
  for (let at = +window.start; at < +window.end; at += DAY_S * 1000) {
    periods.set(getUtcDayKey(periodStart(input.interval, new Date(at))), emptyCounts());
  }
  const record = (event: StatisticsEvent, key: keyof StatisticsCounts) => {
    const member = roster.get(event.userId);
    if (!member) return;
    const target = event.period === "previous" ? member.previous : member;
    target[key] += event.count;
    if (event.period === "current") {
      const period = periods.get(
        getUtcDayKey(periodStart(input.interval, new Date(event.date))),
      );
      if (period) period[key] += event.count;
    }
  };
  for (const event of received) record(event, "received");
  for (const event of filed) record(event, "filed");
  for (const event of decisions) {
    const key = decisionKeys[event.decision as keyof typeof decisionKeys];
    if (!key) continue;
    record(event, key);
    record(event, "total");
  }
  for (const event of support) {
    record(event, "supportTickets");
    record(event, "total");
  }
  const members = [...roster.values()];
  return {
    start: window.start.toISOString(),
    end: window.end.toISOString(),
    previousStart: window.previousStart.toISOString(),
    previousEnd: window.start.toISOString(),
    interval: input.interval,
    staff: members,
    totals: sumReportStatistics(members),
    previous: sumReportStatistics(members.map((member) => member.previous)),
    trend: [...periods].map(([date, counts]) => ({ date, ...counts })),
  };
};

/** Sum only comparable activity counts; accusations are not part of activity totals. */
export const sumReportStatistics = (rows: StatisticsCounts[]): StatisticsCounts => {
  const total = emptyCounts();
  for (const row of rows)
    for (const key of Object.keys(total) as (keyof StatisticsCounts)[])
      total[key] += row[key];
  return total;
};

const emptyCounts = () => ({
  received: 0,
  filed: 0,
  warnings: 0,
  silences: 0,
  timeouts: 0,
  bans: 0,
  tradeBans: 0,
  escalations: 0,
  cleared: 0,
  supportTickets: 0,
  total: 0,
});

const decisionKeys = {
  OFFICIAL_WARNING: "warnings",
  SILENCE_ACTIVATED: "silences",
  TIMEOUT_ACTIVATED: "timeouts",
  BAN_ACTIVATED: "bans",
  TRADE_BAN_ACTIVATED: "tradeBans",
  BAN_ESCALATED: "escalations",
  SILENCE_ESCALATED: "escalations",
  REPORT_CLEARED: "cleared",
} as const;

export type StatisticsCounts = ReturnType<typeof emptyCounts>;
type StatisticsStaff = {
  userId: string;
  username: string;
  avatar: string | null;
  role: UserRole;
  rank: UserRank;
};
export type StatisticsEvent = {
  userId: string;
  date: string;
  period: "current" | "previous";
  count: number;
};
export type StatisticsDecision = StatisticsEvent & { decision: ReportAction | null };
