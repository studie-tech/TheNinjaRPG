"use client";

import { Download, RefreshCw } from "lucide-react";
import { useRef, useState } from "react";
import { api, type RouterOutputs } from "@/app/_trpc/client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useLazyChart } from "@/hooks/useLazyChart";
import ContentBox from "@/layout/ContentBox";
import Loader from "@/layout/Loader";
import { QueryError } from "@/layout/QueryError";
import Table, { type ColumnDefinitionType } from "@/layout/Table";
import { sumReportStatistics } from "@/libs/reportStatistics";
import { downloadCsv } from "@/utils/dom";
import { isStaffRole } from "@/utils/permissions";
import { getUtcDayKey, getUtcDayWindowStart } from "@/utils/time";
import { useRequiredUserDataSelector } from "@/utils/UserContext";
import {
  type ReportStatisticsInput,
  reportStatisticsSchema,
} from "@/validators/reports";

/** Review recorded activity without treating report counts as findings or quality scores. */
export function ReportStatisticsScreen() {
  const { data: user } = useRequiredUserDataSelector((profile) => ({
    role: profile.role,
  }));
  const [filters, setFilters] = useState<ReportStatisticsInput>(() => preset(30));
  const [draft, setDraft] = useState(filters);
  const [search, setSearch] = useState("");
  const [periodDataOpen, setPeriodDataOpen] = useState(false);
  const [sort, setSort] = useState<{ key: SortKey; direction: "asc" | "desc" }>({
    key: "total",
    direction: "desc",
  });
  const canView = !!user && isStaffRole(user.role);
  const { data, isPending, isFetching, isError, refetch } =
    api.reports.getReportStatistics.useQuery(filters, { enabled: canView });
  const validation = reportStatisticsSchema.safeParse(draft);
  const dateError = !validation.success
    ? validation.error.issues[0]?.message
    : draft.startDate > getUtcDayKey()
      ? "Start date cannot be in the future."
      : undefined;
  const members = (data?.staff ?? [])
    .filter((member) =>
      member.username.toLowerCase().includes(search.trim().toLowerCase()),
    )
    .sort((a, b) => {
      const compared =
        sort.key === "username"
          ? a.username.localeCompare(b.username)
          : a[sort.key] - b[sort.key];
      return (
        (sort.direction === "asc" ? compared : -compared) ||
        a.username.localeCompare(b.username) ||
        a.userId.localeCompare(b.userId)
      );
    });
  const totals = sumReportStatistics(members);
  const columns: ColumnDefinitionType<Row, keyof Row>[] = [
    { key: "avatar", header: "", type: "avatar" },
    {
      key: "username",
      header: "Staff member",
      type: "string",
      sortable: true,
      className: "sticky left-0 z-10 bg-inherit",
    },
    ...METRICS.map(([key, header]) => ({
      key,
      header,
      type: "number" as const,
      sortable: true,
      className: "text-right tabular-nums",
    })),
  ];
  const choosePreset = (days: number) => {
    const next = { ...preset(days), interval: draft.interval };
    setDraft(next);
    setFilters(next);
  };

  return (
    <ContentBox title="Reports" subtitle="Staff activity" defaultBackHref="/reports">
      {!user ? (
        <Loader explanation="Loading user data" />
      ) : !canView ? (
        <p>Only staff can view report statistics.</p>
      ) : (
        <div className="space-y-5" aria-busy={isFetching}>
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <h2 className="text-xl font-semibold">Moderation activity</h2>
              <p className="text-muted-foreground mt-1 max-w-2xl text-sm">
                Reports filed and decisions recorded by the current staff roster. Counts
                describe activity, not staff quality or proven misconduct.
              </p>
            </div>
            <div className="flex gap-2">
              <Button
                size="sm"
                variant="outline"
                disabled={isFetching}
                onClick={() => void refetch()}
              >
                <RefreshCw className="mr-2 h-4 w-4" aria-hidden />
                Refresh
              </Button>
              <Button
                size="sm"
                variant="outline"
                disabled={!data || isFetching || isError}
                onClick={() => data && exportStatistics(data, members)}
              >
                <Download className="mr-2 h-4 w-4" aria-hidden />
                Export CSV
              </Button>
            </div>
          </div>
          <form
            className="bg-card space-y-3 rounded-lg border p-4"
            onSubmit={(event) => {
              event.preventDefault();
              if (validation.success && !dateError) setFilters(validation.data);
            }}
          >
            <fieldset>
              <legend className="mb-2 text-xs font-medium">Date range · UTC</legend>
              <div className="flex flex-wrap gap-2">
                {[7, 30, 90, 365].map((days) => (
                  <Button
                    key={days}
                    type="button"
                    size="sm"
                    variant="outline"
                    onClick={() => choosePreset(days)}
                  >
                    {days} days
                  </Button>
                ))}
              </div>
            </fieldset>
            <div className="flex flex-wrap items-end gap-3">
              <div className="min-w-36 flex-1">
                <Label htmlFor="report-stats-start">Start date</Label>
                <Input
                  id="report-stats-start"
                  type="date"
                  value={draft.startDate}
                  max={getUtcDayKey()}
                  onChange={(event) =>
                    setDraft({ ...draft, startDate: event.target.value })
                  }
                />
              </div>
              <div className="min-w-36 flex-1">
                <Label htmlFor="report-stats-end">End date</Label>
                <Input
                  id="report-stats-end"
                  type="date"
                  value={draft.endDate}
                  max={getUtcDayKey()}
                  onChange={(event) =>
                    setDraft({ ...draft, endDate: event.target.value })
                  }
                />
              </div>
              <div>
                <Label htmlFor="report-stats-interval">Group by</Label>
                <select
                  id="report-stats-interval"
                  className="border-input bg-background flex h-10 w-full rounded-md border px-3 py-2 text-sm"
                  value={draft.interval}
                  onChange={(event) =>
                    setDraft({
                      ...draft,
                      interval: event.target.value as ReportStatisticsInput["interval"],
                    })
                  }
                >
                  <option value="daily">Day</option>
                  <option value="weekly">Week</option>
                </select>
              </div>
              <Button type="submit" size="sm" disabled={!!dateError}>
                Apply dates
              </Button>
            </div>
            {dateError && (
              <p role="alert" className="text-destructive text-sm">
                {dateError}
              </p>
            )}
          </form>
          {isError ? (
            <QueryError
              message="Could not load report statistics."
              retryLabel="Retry"
              onRetry={() => void refetch()}
              isRetrying={isFetching}
              layout="panel"
            />
          ) : isPending ? (
            <Loader explanation="Loading statistics" />
          ) : data ? (
            <>
              <p className="text-muted-foreground text-xs">
                {formatDate(data.start)} to {formatDate(data.end)} UTC (end exclusive).
                Compared with {formatDate(data.previousStart)} to{" "}
                {formatDate(data.previousEnd)} UTC, an equal elapsed window. Today and
                boundary weeks may be partial.
              </p>
              {/* Two columns fit the narrow classic column; four require 768px. */}
              <div className="@container">
                <div className="grid grid-cols-2 gap-3 @5xl:grid-cols-4">
                  {(
                    [
                      ["total", "Total decisions"],
                      ["filed", "Reports filed"],
                      ["bans", "Bans recorded"],
                      ["cleared", "Reports cleared"],
                    ] as const
                  ).map(([key, label]) => (
                    <Metric
                      key={key}
                      label={label}
                      value={data.totals[key]}
                      previous={data.previous[key]}
                    />
                  ))}
                </div>
              </div>
              <section
                className="bg-card space-y-3 rounded-lg border p-4"
                aria-label="Activity over time"
              >
                <h3 className="font-semibold">Activity over time</h3>
                <ActivityChart trend={data.trend} />
                <details
                  open={periodDataOpen}
                  onToggle={(event) => setPeriodDataOpen(event.currentTarget.open)}
                >
                  <summary className="cursor-pointer text-sm">
                    View counts by{" "}
                    {filters.interval === "daily" ? "day" : "week starting Monday"}
                  </summary>
                  {periodDataOpen && (
                    <Table
                      compact
                      data={data.trend}
                      columns={[
                        { key: "date", header: "UTC period", type: "string" },
                        ...METRICS.map(([key, header]) => ({
                          key,
                          header,
                          type: "number" as const,
                        })),
                      ]}
                    />
                  )}
                </details>
              </section>
              <section className="space-y-3" aria-label="Staff activity table">
                <div>
                  <Label htmlFor="report-stats-search">Find staff</Label>
                  <Input
                    id="report-stats-search"
                    placeholder="Search staff name"
                    value={search}
                    onChange={(event) => setSearch(event.target.value)}
                  />
                </div>
                <p className="text-muted-foreground text-xs">
                  Click a column to sort. Table totals follow the search; summary and
                  trend include all {data.staff.length} current staff.
                </p>
                <Table
                  compact
                  data={members}
                  columns={columns}
                  linkPrefix="/username/"
                  linkColumn="username"
                  emptyText="No staff match this search."
                  sort={{
                    ...sort,
                    onChange: (key) => {
                      if (
                        key !== "username" &&
                        !METRICS.some(([metric]) => metric === key)
                      )
                        return;
                      setSort({
                        key: key as SortKey,
                        direction:
                          sort.key === key && sort.direction === "desc"
                            ? "asc"
                            : "desc",
                      });
                    },
                  }}
                  footer={
                    <tr className="border-primary/30 bg-muted border-t-2 font-semibold">
                      <th colSpan={2} scope="row" className="px-2 py-2">
                        Total ({members.length} staff)
                      </th>
                      {METRICS.map(([key]) => (
                        <td key={key} className="px-2 py-2 text-right tabular-nums">
                          {totals[key].toLocaleString()}
                        </td>
                      ))}
                    </tr>
                  }
                />
              </section>
              <details className="rounded-lg border p-4 text-sm">
                <summary className="cursor-pointer font-semibold">
                  What these counts mean
                </summary>
                <ul className="text-muted-foreground mt-3 list-disc space-y-2 pl-5">
                  <li>
                    Reports received/filed use the report submission date. Received
                    reports are allegations, not upheld complaints.
                  </li>
                  <li>
                    Decisions use the decision comment date, including decisions on
                    older reports and repeat decisions on the same case. Ordinary
                    comments are excluded.
                  </li>
                  <li>
                    Total decisions = warnings + silences + timeouts + bans + trade bans
                    + escalations + clears. Reports received and filed are not added to
                    this total.
                  </li>
                  <li>
                    The current staff roster is used for both periods. Historical
                    activity may predate a person’s staff appointment; former staff and
                    deleted accounts are not represented. These are retained records,
                    not a complete staff-work audit.
                  </li>
                  <li>
                    Changes show absolute counts versus an equal-duration preceding
                    window. A zero baseline is shown as no prior activity, not an
                    infinite percentage increase.
                  </li>
                </ul>
              </details>
            </>
          ) : null}
        </div>
      )}
    </ContentBox>
  );
}

const Metric = ({
  label,
  value,
  previous,
}: {
  label: string;
  value: number;
  previous: number;
}) => (
  <div className="bg-card rounded-lg border p-3">
    <p className="text-muted-foreground text-xs">{label}</p>
    <p className="text-2xl font-semibold tabular-nums">{value.toLocaleString()}</p>
    <p className="text-muted-foreground text-xs">
      {value - previous > 0 ? "+" : ""}
      {value - previous} vs previous {previous.toLocaleString()}
      {previous === 0 ? " · no prior activity" : ""}
    </p>
  </div>
);

/** Retry chart drawing locally while preserving the loaded statistics snapshot. */
const ActivityChart = ({ trend }: { trend: Stats["trend"] }) => {
  const ref = useRef<HTMLCanvasElement>(null);
  const [attempt, setAttempt] = useState(0);
  const failed = useLazyChart(
    ref,
    (ChartJS, canvas) =>
      new ChartJS(canvas, {
        type: "line",
        data: {
          labels: trend.map((row) => row.date),
          datasets: [
            {
              label: "Decisions",
              data: trend.map((row) => row.total),
              borderColor: "#0d9488",
              backgroundColor: "#0d9488",
              tension: 0.1,
            },
            {
              label: "Reports filed",
              data: trend.map((row) => row.filed),
              borderColor: "#6366f1",
              backgroundColor: "#6366f1",
              tension: 0.1,
            },
          ],
        },
        options: {
          responsive: true,
          maintainAspectRatio: false,
          scales: {
            x: { ticks: { maxTicksLimit: 8, maxRotation: 0 } },
            y: { beginAtZero: true, ticks: { precision: 0 } },
          },
          plugins: { legend: { position: "bottom" } },
        },
      }),
    [trend, attempt],
  );
  return failed ? (
    <div className="space-y-2" role="status">
      <p>The chart could not load. Use the period table below.</p>
      <Button
        type="button"
        size="sm"
        variant="outline"
        onClick={() => setAttempt((value) => value + 1)}
      >
        Retry chart
      </Button>
    </div>
  ) : (
    <div className="relative h-60">
      <canvas
        ref={ref}
        role="img"
        aria-label="Staff decisions and reports filed over time. Exact values are in the period table."
      />
    </div>
  );
};

/** Use one clock snapshot so inclusive UTC presets remain stable across midnight. */
const preset = (days: number, now = new Date()): ReportStatisticsInput => ({
  startDate: getUtcDayKey(getUtcDayWindowStart(days, now)),
  endDate: getUtcDayKey(now),
  interval: "daily",
});
const formatDate = (date: string) =>
  new Date(date).toISOString().replace("T", " ").slice(0, 16);
/** Export filtered staff and all-staff trends with explicit scopes and one CSV header. */
const exportStatistics = (data: Stats, members: Row[]) => {
  const totals = sumReportStatistics(members);
  const lines = [
    [
      "Row type",
      "Staff member / UTC period",
      "Metadata value",
      ...METRICS.map(([, title]) => title),
    ],
    ["Metadata", "Window start (UTC)", data.start],
    ["Metadata", "Window end exclusive (UTC)", data.end],
    ["Metadata", "Previous start (UTC)", data.previousStart],
    ["Metadata", "Previous end (UTC)", data.previousEnd],
    ["Metadata", "Trend scope", "All current staff; table totals follow the search"],
    ...members.map((member) => [
      "Staff",
      member.username,
      "",
      ...METRICS.map(([key]) => member[key]),
    ]),
    ["Total", "Filtered staff", "", ...METRICS.map(([key]) => totals[key])],
    ...data.trend.map((row) => [
      "Trend",
      row.date,
      "",
      ...METRICS.map(([key]) => row[key]),
    ]),
  ];
  const quoted = lines.map((row) =>
    Array.from({ length: METRICS.length + 3 }, (_, index) => {
      const text = String(row[index] ?? "");
      return `"${(/^[\s]*[=+@-]/.test(text) ? `'${text}` : text).replaceAll('"', '""')}"`;
    }),
  );
  downloadCsv(quoted, "staff-report-statistics.csv");
};

const METRICS = [
  ["total", "Total decisions"],
  ["received", "Reports received"],
  ["filed", "Reports filed"],
  ["warnings", "Warnings"],
  ["silences", "Silences"],
  ["timeouts", "Timeouts"],
  ["bans", "Bans"],
  ["tradeBans", "Trade bans"],
  ["escalations", "Escalations"],
  ["cleared", "Clears"],
] as const;
type Stats = RouterOutputs["reports"]["getReportStatistics"];
type Row = Stats["staff"][number];
type SortKey = "username" | (typeof METRICS)[number][0];
