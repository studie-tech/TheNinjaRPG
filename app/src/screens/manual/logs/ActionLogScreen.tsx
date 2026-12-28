"use client";

import { Search } from "lucide-react";
import dynamic from "next/dynamic";
import { useSearchParams } from "next/navigation";
import { Suspense, useState } from "react";
import { api } from "@/app/_trpc/client";
import { Button } from "@/components/ui/button";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { useNavigationRouter } from "@/hooks/navigation";
import ActionLogs, { ActionLogEntries } from "@/layout/ActionLog";
import ActionLogFiltering, {
  type ActionLogFilteringState,
  getFilter,
  useFiltering,
} from "@/layout/ActionLogFiltering";
import ContentBox from "@/layout/ContentBox";
import Loader from "@/layout/Loader";
import StaffAuditFiltering, {
  useStaffAuditFiltering,
} from "@/layout/StaffAuditFiltering";
import { changelogText } from "@/layout/seoTexts";
import { canViewEconomy, isStaffRole } from "@/utils/permissions";
import { humanizeConstant } from "@/utils/string";
import { useUserDataSelector } from "@/utils/UserContext";

/** Host public content changes and authorized staff investigations on one route. */
export function ActionLogScreen() {
  return (
    <Suspense fallback={<Loader explanation="Loading content log" />}>
      <ContentLogView />
    </Suspense>
  );
}

// Charts and evidence load only after a current staff identity is selected.
const StaffInvestigation = dynamic(
  () =>
    import("@/screens/manual/staff/StaffAuditScreen").then(
      (module) => module.StaffAuditScreen,
    ),
  { loading: () => <Loader explanation="Loading staff investigation" /> },
);

/** Keep public history available without mounting staff queries for ordinary visitors. */
function ContentLogView() {
  const { data: role } = useUserDataSelector((profile) => profile.role);
  const state = useFiltering();
  if (isStaffRole(role))
    return <StaffContentLog state={state} hasEconomyAccess={canViewEconomy(role)} />;
  return (
    <>
      {!role && (
        <ContentBox
          title="Content Log"
          subtitle="Logs for all changes to the game"
          defaultBackHref="/manual"
        >
          {changelogText()}
        </ContentBox>
      )}
      <ActionLogs
        state={getFilter(state)}
        initialBreak={!role}
        defaultBackHref={role ? "/manual" : undefined}
        topRightContent={<ActionLogFiltering state={state} />}
      />
    </>
  );
}

/** Keep the header mounted as staff selection swaps the table for its investigation. */
function StaffContentLog({
  state,
  hasEconomyAccess,
}: {
  state: ActionLogFilteringState;
  hasEconomyAccess: boolean;
}) {
  const params = useSearchParams();
  const router = useNavigationRouter();
  const [economy, setEconomy] = useState(false);
  const subjectId = params.get("staff") ?? "";
  const canToggleEconomy = hasEconomyAccess && !subjectId;
  const showEconomy = canToggleEconomy && economy;
  // Legacy investigation links open the selection control instead of an empty page.
  const [isPickerOpen, setIsPickerOpen] = useState(params.get("view") === "staff");
  const filters = useStaffAuditFiltering();
  const subjects = api.staffAudit.getSubjects.useQuery(undefined, {
    enabled: isPickerOpen || !!subjectId,
    retry: false,
  });
  const staff = (subjects.data ?? []).filter((subject) => isStaffRole(subject.role));
  const subject = staff.find((value) => value.userId === subjectId);
  const isLoadingSubject = !!subjectId && !subjects.data && subjects.isPending;
  const selectSubject = (value: string) => {
    const next = new URLSearchParams(params.toString());
    next.delete("view");
    if (value === "all") next.delete("staff");
    else next.set("staff", value);
    const query = next.toString();
    router.push(`/manual/logs${query ? `?${query}` : ""}`, { scroll: false });
    setEconomy(false);
    setIsPickerOpen(false);
  };
  return (
    <ContentBox
      title={showEconomy ? "Economy" : "Content Log"}
      subtitle={
        showEconomy
          ? "Currency balances and daily changes"
          : subject
            ? `Staff investigation · ${subject.username}`
            : `Changes for: ${state.logtype}`
      }
      defaultBackHref="/manual"
      padding={!!subject || isLoadingSubject}
      topRightContent={
        <div className="flex items-center gap-2">
          {canToggleEconomy && (
            <Button
              size="sm"
              variant={economy ? "default" : "outline"}
              onClick={() => setEconomy(!economy)}
            >
              {economy ? "Content" : "Economy"}
            </Button>
          )}
          <Popover open={isPickerOpen} onOpenChange={setIsPickerOpen}>
            <PopoverTrigger asChild>
              <Button
                id="select-log-staff"
                size="icon"
                variant={subject ? "default" : "outline"}
                aria-label="Select staff member"
                hoverText={
                  subject ? `Staff: ${subject.username}` : "Select staff member"
                }
              >
                <Search className="h-5 w-5" />
              </Button>
            </PopoverTrigger>
            <PopoverContent className="w-96 max-w-[calc(100vw-2rem)]">
              <label htmlFor="log-staff" className="mb-2 block text-sm font-semibold">
                Staff member
              </label>
              <Select value={subject?.userId ?? "all"} onValueChange={selectSubject}>
                <SelectTrigger id="log-staff" aria-label="Staff member">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">All content changes</SelectItem>
                  {staff.map((value) => (
                    <SelectItem key={value.userId} value={value.userId}>
                      {value.username} · {humanizeConstant(value.role)}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              {subjects.isPending && <Loader explanation="Loading staff members" />}
              {subjects.isError && (
                <p role="alert" className="mt-2 text-sm">
                  Could not load staff members.{" "}
                  <Button
                    size="sm"
                    variant="outline"
                    disabled={subjects.isFetching}
                    onClick={() => void subjects.refetch()}
                  >
                    Try again
                  </Button>
                </p>
              )}
            </PopoverContent>
          </Popover>
          {subject ? (
            <StaffAuditFiltering state={filters} />
          ) : (
            !showEconomy && <ActionLogFiltering state={state} />
          )}
        </div>
      }
    >
      {showEconomy ? (
        <EconomyPanel />
      ) : isLoadingSubject ? (
        <Loader explanation="Loading staff selection" />
      ) : subject ? (
        <StaffInvestigation key={subject.userId} subject={subject} filters={filters} />
      ) : (
        <>
          {subjectId && (
            <p role="alert" className="p-3 text-sm">
              {subjects.isError
                ? "Could not load the staff selection. Open the staff picker to try again."
                : "This account is no longer available as staff. Select another staff member to investigate."}
            </p>
          )}
          <ActionLogEntries state={getFilter(state)} />
        </>
      )}
    </ContentBox>
  );
}

/** Fetch daily counters on demand and display one UTC day of source rows at a time. */
function EconomyPanel() {
  const [history, setHistory] = useState(false);
  const [selectedDay, setSelectedDay] = useState("");
  const balances = api.logs.economy.useQuery(undefined, {
    retry: false,
    staleTime: 60000,
  });
  const changes = api.logs.economyHistory.useQuery(undefined, {
    enabled: history && !!balances.data,
    retry: false,
    staleTime: 60000,
  });
  const stock = balances.data;
  const data = changes.data;
  if (balances.isPending) return <Loader explanation="Reading currency totals" />;
  if (stock === null || (history && data === null))
    return (
      <p role="alert" className="p-3">
        Only the owner can view economy data.
      </p>
    );
  const failed = balances.isError || !stock ? balances : changes;
  const error = (
    <div role="alert" className="flex flex-wrap items-center gap-2 p-3">
      Could not load counters.
      <Button
        size="sm"
        variant="outline"
        disabled={failed.isFetching}
        onClick={() => void failed.refetch()}
      >
        Retry
      </Button>
      {history && (
        <Button size="sm" onClick={() => setHistory(false)}>
          Balances
        </Button>
      )}
    </div>
  );
  if (balances.isError || !stock) return error;
  const sources = data?.rows ?? [];
  const availableDays = new Set(sources.map((row) => row.day));
  for (const interval of data?.days ?? []) availableDays.add(interval.day);
  const dates = [...availableDays].sort().reverse();
  const day = availableDays.has(selectedDay) ? selectedDay : dates[0];
  const dailySources = sources.filter((row) => row.day === day);
  return (
    <div className="@container space-y-3 p-3">
      <p>Balances across {stock.accounts.toLocaleString()} player characters</p>
      <div className="grid gap-2 @lg:grid-cols-3">
        {[
          ["Reputation", stock.reps],
          ["Reserved points", stock.escrow],
          ["Seichi silver", stock.silver],
        ].map(([label, n]) => (
          <div key={label} className="bg-popover rounded-md border p-3">
            {label}
            <p className="text-lg font-bold">{n?.toLocaleString()}</p>
          </div>
        ))}
      </div>
      <details className="text-sm">
        <summary className="text-primary cursor-pointer font-semibold">
          How to read these totals
        </summary>
        <p>
          Reserved points are held in open market offers. A sale transfers those points
          to the buyer.
        </p>
        <p>
          We compare daily balance changes, including reserved points, with recorded
          earnings and spending. Investigate gaps of 1% or more of total movement over
          28 days.
        </p>
      </details>
      {!history ? (
        <Button onClick={() => setHistory(true)}>View daily changes · 28 days</Button>
      ) : changes.isPending ? (
        <Loader explanation="Reading daily changes" />
      ) : changes.isError || !data ? (
        error
      ) : (
        <>
          {data.days.length === 0 ? (
            <p>
              No complete intervals yet. Each comparison needs two consecutive daily
              snapshots.
            </p>
          ) : (
            <>
              <p>
                {data.days.length} / 28 complete intervals. Snapshots run near midnight.
                Missing counters, other spending, deleted accounts and timing
                differences can affect the gap.
              </p>
              {(["reps", "silver"] as const).map((key) => {
                const gross = data.days.reduce((n, d) => n + d[key].gross, 0);
                const missing = data.days.reduce(
                  (n, d) => n + Math.abs(d[key].unexplained),
                  0,
                );
                return (
                  <details key={key}>
                    <summary className="cursor-pointer font-semibold">
                      {key === "reps" ? "Reputation" : "Silver"} ·{" "}
                      {gross
                        ? `${((100 * missing) / gross).toFixed(2)}% unexplained`
                        : missing
                          ? `${missing.toLocaleString()} unexplained (no recorded flows)`
                          : "No measured flows"}
                    </summary>
                    <div className="max-h-64 overflow-auto">
                      <table className="w-full text-right text-sm whitespace-nowrap tabular-nums">
                        <thead className="bg-popover sticky top-0">
                          <tr>
                            {["Day (UTC)", "Change", "Recorded", "Gap"].map((h) => (
                              <th className="p-1" key={h}>
                                {h}
                              </th>
                            ))}
                          </tr>
                        </thead>
                        <tbody>
                          {data.days.map((d) => (
                            <tr key={d.day} className="border-t">
                              <td className="p-1">{d.day}</td>
                              <td className="p-1">{d[key].delta.toLocaleString()}</td>
                              <td className="p-1">{d[key].net.toLocaleString()}</td>
                              <td className="p-1">
                                {d[key].unexplained.toLocaleString()}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </details>
                );
              })}
            </>
          )}
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h4 className="font-bold">Daily sources and fees</h4>
            {day && (
              <Select value={day} onValueChange={setSelectedDay}>
                <SelectTrigger aria-label="Source day (UTC)" className="w-auto gap-2">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {dates.map((date) => (
                    <SelectItem key={date} value={date}>
                      {date} UTC
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            )}
          </div>
          {dailySources.length > 0 ? (
            <>
              <p>
                Distinct characters per row, grouped by current level and age on the
                day. Today is partial. Transfers show volume only.
              </p>
              <div key={day} className="max-h-80 overflow-auto">
                <table className="w-full text-right text-sm whitespace-nowrap tabular-nums">
                  <thead className="bg-popover sticky top-0 z-10">
                    <tr>
                      <th className="bg-popover sticky left-0 p-1 text-left">Source</th>
                      <th className="p-1 text-left">Level</th>
                      <th className="p-1 text-left">Age</th>
                      <th className="p-1">Users</th>
                      <th className="p-1">Events</th>
                      <th className="p-1">Reps</th>
                      <th className="p-1">Silver</th>
                    </tr>
                  </thead>
                  <tbody>
                    {dailySources.map((row) => (
                      <tr
                        key={[row.source, row.level, row.age].join("-")}
                        className="border-t"
                      >
                        <th
                          scope="row"
                          className="bg-popover sticky left-0 p-1 text-left font-normal"
                        >
                          {row.source}
                        </th>
                        <td className="p-1 text-left">{row.level}</td>
                        <td className="p-1 text-left">{row.age}</td>
                        <td className="p-1">{row.accounts.toLocaleString()}</td>
                        <td className="p-1">{row.events.toLocaleString()}</td>
                        <td className="p-1">{row.reps.toLocaleString()}</td>
                        <td className="p-1">{row.silver.toLocaleString()}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </>
          ) : day ? (
            <p>No sources or fees recorded on {day} UTC.</p>
          ) : (
            <p>No sources or fees recorded in this period.</p>
          )}
        </>
      )}
    </div>
  );
}
