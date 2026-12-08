"use client";

import { Download, RefreshCw } from "lucide-react";
import { useRef, useState } from "react";
import { api, type RouterOutputs } from "@/app/_trpc/client";
import { Button } from "@/components/ui/button";
import { useLazyChart } from "@/hooks/useLazyChart";
import ContentBox from "@/layout/ContentBox";
import Loader from "@/layout/Loader";
import { QueryError } from "@/layout/QueryError";
import Table, { type ColumnDefinitionType } from "@/layout/Table";
import { sumReportStatistics } from "@/libs/reportStatistics";
import { downloadCsv } from "@/utils/dom";
import { isStaffRole } from "@/utils/permissions";
import { useRequiredUserDataSelector } from "@/utils/UserContext";
import type { ReportStatisticsInput } from "@/validators/reports";
import {
  ReportStatisticsFiltering,
  reportStatisticsPreset,
} from "./ReportStatisticsFiltering";

/** Review recorded activity without treating report counts as findings or quality scores. */
export function ReportStatisticsScreen() {
  const { data: user } = useRequiredUserDataSelector((profile) => ({
    role: profile.role,
  }));
  const [filters, setFilters] = useState<ReportStatisticsInput>(() =>
    reportStatisticsPreset(30),
  );
  const [search, setSearch] = useState("");
  const [ranks, setRanks] = useState<string[]>([]);
  const [roles, setRoles] = useState<string[]>([]);
  const [periodDataOpen, setPeriodDataOpen] = useState(false);
  const [sort, setSort] = useState<{ key: SortKey; direction: "asc" | "desc" }>({
    key: "total",
    direction: "desc",
  });
  const canView = !!user && isStaffRole(user.role);
  const { data, isPending, isFetching, isError, refetch } =
    api.reports.getReportStatistics.useQuery(filters, { enabled: canView });
  const members = (data?.staff ?? [])
    .filter(
      (member) =>
        member.username.toLowerCase().includes(search.trim().toLowerCase()) &&
        (ranks.length === 0 || ranks.includes(member.rank)) &&
        (roles.length === 0 || roles.includes(member.role)),
    )
    .sort((a, b) => {
      const compared =
        sort.key === "username" || sort.key === "role"
          ? a[sort.key].localeCompare(b[sort.key])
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
    { key: "role", header: "User type", type: "capitalized", sortable: true },
    ...METRICS.map(([key, header]) => ({
      key,
      header,
      type: "number" as const,
      sortable: true,
      className: "text-right tabular-nums",
    })),
  ];
  return (
    <ContentBox
      title="Reports"
      subtitle="Staff activity"
      defaultBackHref="/reports"
      padding={false}
      topRightContent={
        canView && (
          <div className="flex flex-row items-center gap-1">
            <Button
              size="icon"
              variant="outline"
              aria-label="Refresh"
              hoverText="Refresh"
              disabled={isFetching}
              onClick={() => void refetch()}
            >
              <RefreshCw className="h-6 w-6" aria-hidden />
            </Button>
            <Button
              size="icon"
              variant="outline"
              aria-label="Export CSV"
              hoverText="Export CSV"
              disabled={!data || isFetching || isError}
              onClick={() =>
                data && exportStatistics(data, members, search, ranks, roles)
              }
            >
              <Download className="h-6 w-6" aria-hidden />
            </Button>
            <ReportStatisticsFiltering
              value={filters}
              onChange={setFilters}
              search={search}
              onSearchChange={setSearch}
              ranks={ranks}
              onRanksChange={setRanks}
              roles={roles}
              onRolesChange={setRoles}
            />
          </div>
        )
      }
    >
      {!user ? (
        <Loader explanation="Loading user data" />
      ) : !canView ? (
        <p className="p-3">Only staff can view report statistics.</p>
      ) : (
        <div className="space-y-5" aria-busy={isFetching}>
          <div className="p-3 pb-0">
            <h2 className="text-xl font-semibold">Moderation and support activity</h2>
            <p className="text-muted-foreground mt-1 max-w-2xl text-sm">
              Reports, moderation decisions and support tickets addressed by the current
              staff roster. Counts describe activity, not staff quality or proven
              misconduct.
            </p>
          </div>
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
              <div className="space-y-5 px-3">
                <p className="text-muted-foreground text-xs">
                  {formatDate(data.start)} to {formatDate(data.end)} UTC (end
                  exclusive). Compared with {formatDate(data.previousStart)} to{" "}
                  {formatDate(data.previousEnd)} UTC, an equal elapsed window. Today and
                  boundary weeks may be partial.
                </p>
                {/* Two columns fit the narrow classic column; four require 768px. */}
                <div className="@container">
                  <div className="grid grid-cols-2 gap-3 @5xl:grid-cols-4">
                    {(
                      [
                        ["total", "Total activity"],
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
              </div>
              <section className="space-y-3" aria-label="Staff activity table">
                <p className="text-muted-foreground px-3 text-xs">
                  Click a column to sort. Showing {members.length} of{" "}
                  {data.staff.length} current staff. Table totals follow the name, rank
                  and role filters; summary and trend include all current staff. User
                  type and rank reflect the current roster, including for historical
                  dates.
                </p>
                <Table
                  compact
                  data={members}
                  columns={columns}
                  linkPrefix="/username/"
                  linkColumn="username"
                  emptyText="No staff match these filters."
                  sort={{
                    ...sort,
                    onChange: (key) => {
                      if (
                        key !== "username" &&
                        key !== "role" &&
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
                      <th colSpan={3} scope="row" className="px-2 py-2">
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
              <div className="px-3 pb-3">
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
                      report comments are excluded.
                    </li>
                    <li>
                      Total activity = warnings + silences + timeouts + bans + trade
                      bans + escalations + clears + support tickets addressed. Reports
                      received and filed are not added to this total.
                    </li>
                    <li>
                      Support tickets addressed counts a retained ticket once per staff
                      member in each comparison window for replies (including staff
                      notes), recorded comments, resolutions or closures. The first
                      qualifying action dates the contribution. Self-created tickets,
                      assignment-only changes and automatic GitHub closures are
                      excluded. Several staff may contribute to one ticket; totals count
                      staff contributions, not unique tickets across the team.
                    </li>
                    <li>
                      The current staff roster is used for both periods. Historical
                      activity may predate a person’s staff appointment; former staff
                      and deleted accounts are not represented. These are retained
                      records, not a complete staff-work audit.
                    </li>
                    <li>
                      Changes show absolute counts versus an equal-duration preceding
                      window. A zero baseline is shown as no prior activity, not an
                      infinite percentage increase.
                    </li>
                  </ul>
                </details>
              </div>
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
              label: "Total activity",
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
        aria-label="Staff moderation and support activity and reports filed over time. Exact values are in the period table."
      />
    </div>
  );
};

const formatDate = (date: string) =>
  new Date(date).toISOString().replace("T", " ").slice(0, 16);
/** Export filtered staff and all-staff trends with explicit scopes and one CSV header. */
const exportStatistics = (
  data: Stats,
  members: Row[],
  search: string,
  ranks: string[],
  roles: string[],
) => {
  const totals = sumReportStatistics(members);
  const lines = [
    [
      "Row type",
      "Staff member / UTC period",
      "Metadata value",
      "User type",
      "Rank",
      ...METRICS.map(([, title]) => title),
    ],
    ["Metadata", "Window start (UTC)", data.start],
    ["Metadata", "Window end exclusive (UTC)", data.end],
    ["Metadata", "Previous start (UTC)", data.previousStart],
    ["Metadata", "Previous end (UTC)", data.previousEnd],
    [
      "Metadata",
      "Trend scope",
      "All current staff; table totals follow the name, rank and role filters",
    ],
    ["Metadata", "Staff name filter", search.trim() || "All staff"],
    ["Metadata", "Staff rank filter", ranks.join(", ") || "All ranks"],
    ["Metadata", "Staff role filter", roles.join(", ") || "All staff roles"],
    [
      "Metadata",
      "Roster scope",
      "Current user types and ranks, including for historical dates",
    ],
    [
      "Metadata",
      "Support ticket counting",
      "Once per staff actor per comparison window, dated at first reply or resolution; excludes self-created tickets and automatic GitHub closures",
    ],
    ...members.map((member) => [
      "Staff",
      member.username,
      "",
      member.role,
      member.rank,
      ...METRICS.map(([key]) => member[key]),
    ]),
    ["Total", "Filtered staff", "", "", "", ...METRICS.map(([key]) => totals[key])],
    ...data.trend.map((row) => [
      "Trend",
      row.date,
      "",
      "",
      "",
      ...METRICS.map(([key]) => row[key]),
    ]),
  ];
  const quoted = lines.map((row) =>
    Array.from({ length: METRICS.length + 5 }, (_, index) => {
      const text = String(row[index] ?? "");
      return `"${(/^[\s]*[=+@-]/.test(text) ? `'${text}` : text).replaceAll('"', '""')}"`;
    }),
  );
  downloadCsv(quoted, "staff-report-statistics.csv");
};

const METRICS = [
  ["total", "Total activity"],
  ["supportTickets", "Support tickets addressed"],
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
type SortKey = "username" | "role" | (typeof METRICS)[number][0];
