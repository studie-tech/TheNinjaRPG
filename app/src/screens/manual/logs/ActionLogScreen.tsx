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
import { isStaffRole } from "@/utils/permissions";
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
  const { data: userData } = useUserDataSelector((profile) => ({
    userId: profile.userId,
    role: profile.role,
  }));
  const state = useFiltering();
  if (isStaffRole(userData?.role)) return <StaffContentLog state={state} />;
  return (
    <>
      {!userData && (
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
        initialBreak={!userData}
        defaultBackHref={userData ? "/manual" : undefined}
        topRightContent={<ActionLogFiltering state={state} />}
      />
    </>
  );
}

/** Keep the header mounted as staff selection swaps the table for its investigation. */
function StaffContentLog({ state }: { state: ActionLogFilteringState }) {
  const params = useSearchParams();
  const router = useNavigationRouter();
  const owner = useUserDataSelector((u) => u.role).data === "OWNER";
  const [economy, setEconomy] = useState(false);
  const subjectId = params.get("staff") ?? "";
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
    setIsPickerOpen(false);
  };
  return (
    <ContentBox
      title={owner && economy && !subjectId ? "Economy" : "Content Log"}
      subtitle={
        owner && economy && !subjectId
          ? "Currency balances and daily changes"
          : subject
            ? `Staff investigation · ${subject.username}`
            : `Changes for: ${state.logtype}`
      }
      defaultBackHref="/manual"
      padding={!!subject || isLoadingSubject}
      topRightContent={
        <div className="flex items-center gap-2">
          {owner && !subjectId && (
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
            !economy && <ActionLogFiltering state={state} />
          )}
        </div>
      }
    >
      {owner && economy && !subjectId ? (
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

function EconomyPanel() {
  const [history, setHistory] = useState(false);
  const { data, isError, refetch } = api.logs.economy.useQuery(
    { history },
    { retry: false, staleTime: 60000 },
  );
  if (isError)
    return (
      <div className="p-4">
        Could not load counters. <Button onClick={() => void refetch()}>Retry</Button>{" "}
        <Button onClick={() => setHistory(false)}>Balances</Button>
      </div>
    );
  if (!data?.stock) return <Loader explanation="Reading currency totals" />;
  const stock = data.stock;
  return (
    <div className="@container space-y-3 p-3">
      <p>Balances across {stock.accounts.toLocaleString()} player characters</p>
      <div className="grid gap-2 @lg:grid-cols-3">
        {[
          ["Reputation", stock.reps],
          ["Reserved points", stock.escrow],
          ["Seichi silver", stock.silver],
        ].map(([label, n]) => (
          <div key={label} className="rounded-md border bg-popover p-3">
            {label}
            <p className="font-bold text-lg">{n?.toLocaleString()}</p>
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
      ) : (
        <>
          <p>
            {data.days.length} / 28 complete intervals. Snapshots run near midnight.
            Missing counters, other spending, deleted accounts and timing differences
            can affect the gap.
          </p>
          {(["reps", "silver"] as const).map((key) => {
            const gross = data.days.reduce((n, d) => n + d[key].gross, 0),
              missing = data.days.reduce((n, d) => n + Math.abs(d[key].unexplained), 0);
            return (
              <div key={key}>
                <details>
                  <summary className="cursor-pointer font-semibold">
                    {key === "reps" ? "Reputation" : "Silver"} ·{" "}
                    {gross
                      ? ((100 * missing) / gross).toFixed(2) + "% unexplained"
                      : "No measured flows"}
                  </summary>
                  <div className="max-h-64 overflow-auto">
                    <table className="w-full text-right text-sm">
                      <thead>
                        <tr>
                          {["Day (UTC)", "Change", "Recorded", "Gap"].map((h) => (
                            <th key={h}>{h}</th>
                          ))}
                        </tr>
                      </thead>
                      <tbody>
                        {data.days.map((d) => (
                          <tr key={d.day} className="border-t">
                            <td>{d.day}</td>
                            <td>{d[key].delta.toLocaleString()}</td>
                            <td>{d[key].net.toLocaleString()}</td>
                            <td>{d[key].unexplained.toLocaleString()}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </details>{" "}
              </div>
            );
          })}
          <h4 className="font-bold">Daily sources and fees</h4>
          <p>
            Distinct characters per row, grouped by current level and age on the day.
            Today is partial. Transfers show volume only.
          </p>
          <div className="max-h-80 overflow-auto">
            <table className="w-full text-left text-sm">
              <thead>
                <tr>
                  {[
                    "Day",
                    "Source",
                    "Level",
                    "Age",
                    "Users",
                    "Events",
                    "Reps",
                    "Silver",
                  ].map((name) => (
                    <th key={name}>{name}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {data.rows
                  .filter((r) => !["Opening", "Escrow"].includes(r.source))
                  .map((r) => (
                    <tr
                      key={[r.day, r.source, r.level, r.age].join("-")}
                      className="border-t"
                    >
                      {[
                        r.day,
                        r.source,
                        r.level,
                        r.age,
                        r.accounts,
                        r.events,
                        r.reps,
                        r.silver,
                      ].map((x, i) => (
                        <td key={i} className="p-1">
                          {x}
                        </td>
                      ))}
                    </tr>
                  ))}
              </tbody>
            </table>
          </div>
        </>
      )}
    </div>
  );
}
