"use client";

import { PackageSearch, Search } from "lucide-react";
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
import Link from "@/layout/Link";
import Loader from "@/layout/Loader";
import StaffAuditFiltering, {
  useStaffAuditFiltering,
} from "@/layout/StaffAuditFiltering";
import { changelogText } from "@/layout/seoTexts";
import { canSeeSecretData, isStaffRole } from "@/utils/permissions";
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

const ItemHistory = dynamic(
  () =>
    import("@/screens/manual/logs/ItemHistoryScreen").then(
      (module) => module.ItemHistoryScreen,
    ),
  { loading: () => <Loader explanation="Loading item history" /> },
);

/** Keep public history available without mounting staff queries for ordinary visitors. */
function ContentLogView() {
  const { data: userData } = useUserDataSelector((profile) => ({
    userId: profile.userId,
    role: profile.role,
  }));
  const state = useFiltering();
  if (userData && isStaffRole(userData.role))
    return (
      <StaffContentLog state={state} canInvestigate={canSeeSecretData(userData.role)} />
    );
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
function StaffContentLog({
  state,
  canInvestigate,
}: {
  state: ActionLogFilteringState;
  canInvestigate: boolean;
}) {
  const params = useSearchParams();
  const router = useNavigationRouter();
  const isViewingItems = canInvestigate && params.get("view") === "items";
  const subjectId = params.get("staff") ?? "";
  // Legacy investigation links open the selection control instead of an empty page.
  const [isPickerOpen, setIsPickerOpen] = useState(params.get("view") === "staff");
  const filters = useStaffAuditFiltering();
  const subjects = api.staffAudit.getSubjects.useQuery(undefined, {
    enabled: !isViewingItems && (isPickerOpen || !!subjectId),
    retry: false,
  });
  if (isViewingItems) {
    const itemId = params.get("itemId") ?? "";
    return <ItemHistory key={itemId} initialItemId={itemId} />;
  }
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
      title="Content Log"
      subtitle={
        subject
          ? `Staff investigation · ${subject.username}`
          : `Changes for: ${state.logtype}`
      }
      defaultBackHref="/manual"
      padding={!!subject || isLoadingSubject}
      topRightContent={
        <div className="flex items-center gap-2">
          {canInvestigate && (
            <Button asChild size="icon" variant="outline" hoverText="Item history">
              <Link href="/manual/logs?view=items" aria-label="Item history">
                <PackageSearch className="size-5" />
              </Link>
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
            <ActionLogFiltering state={state} />
          )}
        </div>
      }
    >
      {isLoadingSubject ? (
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
