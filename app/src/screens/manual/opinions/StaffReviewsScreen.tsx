"use client";

import {
  ArrowDownRight,
  ArrowUpRight,
  MessageSquare,
  RefreshCw,
  ShieldCheck,
  ThumbsDown,
  ThumbsUp,
} from "lucide-react";
import { useRef, useState } from "react";
import { api, type RouterOutputs } from "@/app/_trpc/client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { useLazyChart } from "@/hooks/useLazyChart";
import { useStaffReviewDeskRefresh } from "@/hooks/useStaffReviewCacheUpdate";
import AvatarImage from "@/layout/Avatar";
import ContentBox from "@/layout/ContentBox";
import Loader from "@/layout/Loader";
import Table from "@/layout/Table";
import { cn } from "@/libs/shadui";
import { canViewStaffReviews } from "@/utils/permissions";
import { humanizeConstant } from "@/utils/string";
import { useRequiredUserDataSelector } from "@/utils/UserContext";

/** Private owner review desk with current ratings, historical snapshots and anonymous feedback. */
export function StaffReviewsScreen() {
  const { data: user } = useRequiredUserDataSelector((profile) => ({
    role: profile.role,
  }));
  const refreshDesk = useStaffReviewDeskRefresh();
  const canView = canViewStaffReviews(user?.role);
  const [days, setDays] = useState<30 | 90 | 365>(90);
  const [search, setSearch] = useState("");
  const [sort, setSort] = useState("reviews");
  const [selectedId, setSelectedId] = useState<string>();
  const detailRef = useRef<HTMLDivElement>(null);
  const { data, isPending, isFetching, isError, refetch } =
    api.reports.getStaffReviewOverview.useQuery(
      { days },
      { enabled: canView, retry: false, gcTime: 0 },
    );
  const staff = data?.staff ?? [];
  const rows = staff
    .filter((member) =>
      `${member.username} ${humanizeConstant(member.role)}`
        .toLowerCase()
        .includes(search.toLowerCase()),
    )
    .sort((a, b) => {
      if (sort === "name") return a.username.localeCompare(b.username);
      if (sort === "approval") {
        const approvalA = a.approval ?? -1;
        const approvalB = b.approval ?? -1;
        return approvalB - approvalA || b.total - a.total;
      }
      if (sort === "negative") return b.negative - a.negative || b.total - a.total;
      return b.total - a.total || a.username.localeCompare(b.username);
    });
  const selected =
    staff.find((member) => member.userId === selectedId) ??
    rows.find((member) => member.total > 0);
  const total = staff.reduce((sum, member) => sum + member.total, 0);
  const positive = staff.reduce((sum, member) => sum + member.positive, 0);
  const reviewed = staff.filter((member) => member.total > 0).length;
  const chooseStaff = (id: string) => {
    setSelectedId(id);
    requestAnimationFrame(() =>
      detailRef.current?.scrollIntoView({ behavior: "smooth", block: "start" }),
    );
  };

  return (
    <>
      <ContentBox
        title="Staff reviews"
        subtitle="Private owner review desk"
        defaultBackHref="/manual/opinions"
        topRightContent={
          canView ? (
            <Button
              size="sm"
              variant="outline"
              disabled={isFetching}
              onClick={() => void refreshDesk()}
            >
              <RefreshCw className="mr-2 h-4 w-4" />
              Refresh
            </Button>
          ) : undefined
        }
      >
        {!user ? (
          <Loader explanation="Loading user data" />
        ) : !canView ? (
          <p role="alert">Only the owner can view staff reviews.</p>
        ) : isError ? (
          <div role="alert">
            <p>Staff reviews could not be loaded.</p>
            <Button className="mt-2" onClick={() => void refetch()}>
              Retry
            </Button>
          </div>
        ) : isPending ? (
          <Loader explanation="Loading staff reviews" />
        ) : data ? (
          <div className="space-y-5" aria-busy={isFetching}>
            <p className="text-muted-foreground flex items-center gap-2 text-xs">
              <ShieldCheck className="h-4 w-4 shrink-0" />
              Owner only. Reviewer identities are hidden.
            </p>
            <div className="grid grid-cols-3 divide-x border-y py-4">
              <ReviewMetric label="Current ratings" value={total.toLocaleString()} />
              <ReviewMetric
                label="Positive"
                value={total ? `${Math.round((100 * positive) / total)}%` : "—"}
              />
              <ReviewMetric label="Staff reviewed" value={reviewed.toLocaleString()} />
            </div>
            <div className="flex flex-wrap items-end gap-3">
              <label
                htmlFor="staff-review-search"
                className="w-full text-xs sm:w-auto sm:min-w-36 sm:flex-1"
              >
                Find staff
                <Input
                  id="staff-review-search"
                  value={search}
                  onChange={(event) => setSearch(event.target.value)}
                  placeholder="Search name or role"
                  className="mt-1"
                />
              </label>
              <div>
                <label htmlFor="staff-review-sort" className="mb-1 block text-xs">
                  Sort by
                </label>
                <Select value={sort} onValueChange={setSort}>
                  <SelectTrigger id="staff-review-sort" className="w-40">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="reviews">Most ratings</SelectItem>
                    <SelectItem value="approval">Highest approval</SelectItem>
                    <SelectItem value="negative">Most negative</SelectItem>
                    <SelectItem value="name">Name</SelectItem>
                  </SelectContent>
                </Select>
              </div>
              <div>
                <label htmlFor="staff-review-period" className="mb-1 block text-xs">
                  Trend period
                </label>
                <Select
                  value={String(days)}
                  onValueChange={(value) => setDays(Number(value) as 30 | 90 | 365)}
                >
                  <SelectTrigger id="staff-review-period" className="w-32">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="30">30 days</SelectItem>
                    <SelectItem value="90">90 days</SelectItem>
                    <SelectItem value="365">1 year</SelectItem>
                  </SelectContent>
                </Select>
              </div>
            </div>
            <Table
              data={rows.map((member) => ({
                ...member,
                staffLabel: (
                  <div className="flex min-w-32 items-center gap-2">
                    <AvatarImage
                      href={member.avatar}
                      alt=""
                      size={32}
                      className="m-0 size-10 shrink-0 rounded-md"
                    />
                    <div>
                      <span className="font-semibold">{member.username}</span>
                      <span className="text-muted-foreground block text-xs">
                        {humanizeConstant(member.role)}
                      </span>
                    </div>
                  </div>
                ),
                rating: <Approval value={member.approval} />,
                votes: (
                  <span className="whitespace-nowrap tabular-nums">
                    <span className="text-green-700 dark:text-green-400">
                      {member.positive} +
                    </span>
                    <span className="text-muted-foreground mx-1">/</span>
                    <span className="text-red-700 dark:text-red-400">
                      {member.negative} −
                    </span>
                  </span>
                ),
                trendChange: <TrendChange value={member.change} />,
              }))}
              columns={[
                { key: "staffLabel", header: "Staff member", type: "jsx" },
                { key: "total", header: "Ratings", type: "number" },
                { key: "rating", header: "Positive", type: "jsx" },
                {
                  key: "votes",
                  header: "+ / −",
                  type: "jsx",
                  className: "hidden sm:table-cell",
                },
                {
                  key: "trendChange",
                  header: `${days}d change`,
                  type: "jsx",
                  className: "hidden sm:table-cell",
                },
              ]}
              buttons={[
                {
                  label: "View",
                  ariaLabel: (row) => `View reviews for ${row.username}`,
                  onClick: (row) => chooseStaff(row.userId),
                },
              ]}
              emptyText={
                search ? "No staff match your search." : "No staff reviews yet."
              }
            />
            <p className="text-muted-foreground text-xs">
              Each player counts once per staff member. Change is in percentage points
              over the selected period; — means there is no earlier rating to compare.
            </p>
          </div>
        ) : null}
      </ContentBox>
      {canView && !isError && selected && (
        <div ref={detailRef} className="scroll-mt-4">
          <StaffReviewDetail key={selected.userId} member={selected} days={days} />
        </div>
      )}
    </>
  );
}

const StaffReviewDetail = ({
  member,
  days,
}: {
  member: StaffSummary;
  days: number;
}) => {
  const [rating, setRating] = useState("all");
  const [dailyDataOpen, setDailyDataOpen] = useState(false);
  const {
    data,
    isPending,
    isError,
    refetch,
    hasNextPage,
    fetchNextPage,
    isFetching,
    isFetchingNextPage,
    isFetchNextPageError,
  } = api.reports.getStaffReviewFeedback.useInfiniteQuery(
    {
      staffUserId: member.userId,
      positive: rating === "all" ? undefined : rating === "positive",
    },
    { getNextPageParam: (page) => page.nextCursor, retry: false, gcTime: 0 },
  );
  const reviews = data?.pages.flatMap((page) => page.data) ?? [];
  return (
    <ContentBox
      title={member.username}
      subtitle={humanizeConstant(member.role)}
      initialBreak
    >
      <div className="space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="font-semibold">Rating over time</h2>
          <span className="text-muted-foreground text-xs">Last {days} days · UTC</span>
        </div>
        <div className="flex flex-wrap items-center gap-4 text-sm">
          <span className="font-semibold">
            {member.approval === null
              ? "No ratings"
              : `${Math.round(member.approval)}% positive`}
          </span>
          <span>
            {member.total} current {member.total === 1 ? "rating" : "ratings"}
          </span>
          <span className="text-green-700 dark:text-green-400">
            {member.positive} positive
          </span>
          <span className="text-red-700 dark:text-red-400">
            {member.negative} negative
          </span>
          <TrendChange value={member.change} />
        </div>
        <StaffRatingChart trend={member.trend} />
        <p className="text-muted-foreground text-xs">
          Daily snapshots use each player's latest rating at that time. Earlier
          overwritten ratings cannot be recovered; history is preserved from saved
          submissions onward. Today's snapshot is partial.
        </p>
        <details
          className="text-xs"
          open={dailyDataOpen}
          onToggle={(event) => setDailyDataOpen(event.currentTarget.open)}
        >
          <summary className="cursor-pointer font-medium">
            View daily rating data
          </summary>
          {dailyDataOpen && (
            <div className="mt-2 max-h-60 overflow-y-auto">
              <Table
                compact
                data={[...member.trend].reverse().map((day) => ({
                  ...day,
                  approval: day.approval === null ? "—" : `${day.approval}%`,
                }))}
                columns={[
                  { key: "date", header: "Date (UTC)", type: "string" },
                  { key: "positive", header: "Positive", type: "number" },
                  { key: "negative", header: "Negative", type: "number" },
                  { key: "total", header: "Ratings", type: "number" },
                  { key: "approval", header: "Positive (%)", type: "string" },
                ]}
              />
            </div>
          )}
        </details>
        <div className="border-t pt-4">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
            <h2 className="flex items-center gap-2 font-semibold">
              <MessageSquare className="h-4 w-4" />
              Current feedback
            </h2>
            <fieldset className="flex gap-1" aria-label="Filter reviews by rating">
              {(
                [
                  ["all", "All"],
                  ["positive", "Positive"],
                  ["negative", "Negative"],
                ] as const
              ).map(([value, label]) => (
                <Button
                  key={value}
                  size="sm"
                  variant={rating === value ? "default" : "outline"}
                  aria-pressed={rating === value}
                  onClick={() => setRating(value)}
                >
                  {label}
                </Button>
              ))}
            </fieldset>
          </div>
          <p className="text-muted-foreground mb-3 text-xs">
            The latest submission from each reviewer, newest first. Rating-only
            submissions are included.
          </p>
          {isError && (
            <div role="alert">
              <p>
                Could not load {isFetchNextPageError ? "more feedback" : "feedback"}.
              </p>
              <Button
                className="mt-2"
                disabled={isFetching}
                onClick={() =>
                  void (isFetchNextPageError ? fetchNextPage() : refetch())
                }
              >
                Retry
              </Button>
            </div>
          )}
          {isPending ? (
            <Loader explanation="Loading feedback" />
          ) : !reviews.length && !isError ? (
            <p className="text-muted-foreground py-4 text-sm">
              No reviews for this rating.
            </p>
          ) : (
            <div className="divide-y">
              {reviews.map((review) => (
                <article key={review.id} className="py-4 first:pt-0">
                  <div className="mb-2 flex items-center justify-between gap-2 text-xs">
                    <span
                      className={cn(
                        "flex items-center gap-1.5 font-semibold",
                        review.positive
                          ? "text-green-700 dark:text-green-400"
                          : "text-red-700 dark:text-red-400",
                      )}
                    >
                      {review.positive ? (
                        <ThumbsUp className="h-4 w-4" />
                      ) : (
                        <ThumbsDown className="h-4 w-4" />
                      )}
                      {review.positive ? "Positive" : "Needs improvement"}
                    </span>
                    <time
                      dateTime={review.createdAt.toISOString()}
                      className="text-muted-foreground"
                    >
                      {review.createdAt.toISOString().slice(0, 10)}
                    </time>
                  </div>
                  {review.review ? (
                    <p className="text-sm wrap-anywhere whitespace-pre-wrap">
                      {review.review}
                    </p>
                  ) : (
                    <p className="text-muted-foreground text-sm italic">
                      Rating only; no written feedback.
                    </p>
                  )}
                </article>
              ))}
            </div>
          )}
          {hasNextPage && (
            <Button
              variant="outline"
              className="mt-3 w-full"
              disabled={isFetching}
              onClick={() => void fetchNextPage()}
            >
              {isFetchingNextPage ? "Loading…" : "Load more reviews"}
            </Button>
          )}
        </div>
      </div>
    </ContentBox>
  );
};

const StaffRatingChart = ({ trend }: { trend: StaffSummary["trend"] }) => {
  const ref = useRef<HTMLCanvasElement>(null);
  const hasRatings = trend.some((day) => day.total > 0);
  const failed = useLazyChart(
    ref,
    hasRatings
      ? (ChartJS, canvas) =>
          new ChartJS(canvas, {
            type: "line",
            data: {
              labels: trend.map((day) => day.date),
              datasets: [
                {
                  label: "Positive (%)",
                  data: trend.map((day) => day.approval),
                  borderColor: "#16a34a",
                  backgroundColor: "#16a34a18",
                  fill: true,
                  stepped: true,
                  pointRadius: 0,
                  pointHitRadius: 12,
                  borderWidth: 2,
                  yAxisID: "approval",
                },
                {
                  label: "Ratings",
                  data: trend.map((day) => day.total),
                  borderColor: "#a16207",
                  borderDash: [4, 4],
                  pointRadius: 0,
                  pointHitRadius: 12,
                  borderWidth: 1.5,
                  yAxisID: "ratings",
                },
              ],
            },
            options: {
              responsive: true,
              maintainAspectRatio: false,
              animation: false,
              interaction: { intersect: false, mode: "index" },
              scales: {
                x: {
                  ticks: {
                    maxTicksLimit: 5,
                    maxRotation: 0,
                    autoSkipPadding: 20,
                    callback: (value) => {
                      const day = trend[Number(value)];
                      return day
                        ? new Date(day.date).toLocaleDateString(undefined, {
                            day: "numeric",
                            month: "short",
                            timeZone: "UTC",
                          })
                        : "";
                    },
                  },
                },
                approval: {
                  min: 0,
                  max: 100,
                  title: { display: true, text: "Positive (%)" },
                },
                ratings: {
                  position: "right",
                  beginAtZero: true,
                  grid: { drawOnChartArea: false },
                  ticks: { precision: 0 },
                  title: { display: true, text: "Ratings" },
                },
              },
              plugins: {
                legend: { position: "bottom" },
                tooltip: {
                  callbacks: {
                    afterBody: (items) => {
                      const day = trend[items[0]?.dataIndex ?? -1];
                      return day
                        ? `${day.positive} positive / ${day.negative} negative`
                        : "";
                    },
                  },
                },
              },
            },
          })
      : null,
    [trend, hasRatings],
  );
  return !hasRatings ? (
    <p className="text-muted-foreground border py-12 text-center text-sm">
      No ratings recorded in this period.
    </p>
  ) : failed ? (
    <p role="status">The chart could not load. Use the daily rating data below.</p>
  ) : (
    <div className="relative h-64">
      <canvas
        ref={ref}
        role="img"
        aria-label="Staff approval percentage and number of ratings over time. Exact values are in the daily rating data below."
      />
    </div>
  );
};

const ReviewMetric = ({ label, value }: { label: string; value: string }) => (
  <div className="px-3 first:pl-0">
    <p className="text-2xl font-semibold tabular-nums">{value}</p>
    <p className="text-muted-foreground mt-1 text-xs">{label}</p>
  </div>
);

const Approval = ({ value }: { value: number | null }) => (
  <div className="min-w-16">
    <span className="font-medium tabular-nums">
      {value === null ? "—" : `${Math.round(value)}%`}
    </span>
    <div className="bg-muted mt-1 h-1.5 overflow-hidden rounded-full">
      <div
        className="h-full rounded-full bg-green-700 dark:bg-green-400"
        style={{ width: `${value ?? 0}%` }}
      />
    </div>
  </div>
);

const TrendChange = ({ value }: { value: number | null }) => (
  <span
    className={cn(
      "inline-flex items-center gap-1 text-xs whitespace-nowrap tabular-nums",
      value === null || Math.abs(value) < 0.05
        ? "text-muted-foreground"
        : value > 0
          ? "text-green-700 dark:text-green-400"
          : "text-red-700 dark:text-red-400",
    )}
  >
    {value !== null &&
      Math.abs(value) >= 0.05 &&
      (value > 0 ? (
        <ArrowUpRight className="h-3 w-3" />
      ) : (
        <ArrowDownRight className="h-3 w-3" />
      ))}
    {value === null ? "—" : `${value > 0 ? "+" : ""}${value.toFixed(1)} pp`}
  </span>
);

type StaffSummary = RouterOutputs["reports"]["getStaffReviewOverview"]["staff"][number];
