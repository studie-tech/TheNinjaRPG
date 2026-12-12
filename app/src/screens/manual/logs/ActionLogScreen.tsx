"use client";

import dynamic from "next/dynamic";
import { useSearchParams } from "next/navigation";
import { Suspense } from "react";
import { Button } from "@/components/ui/button";
import ActionLogs from "@/layout/ActionLog";
import ActionLogFiltering, {
  getFilter,
  useFiltering,
} from "@/layout/ActionLogFiltering";
import ContentBox from "@/layout/ContentBox";
import Link from "@/layout/Link";
import Loader from "@/layout/Loader";
import { changelogText } from "@/layout/seoTexts";
import { isStaffRole } from "@/utils/permissions";
import { useUserDataSelector } from "@/utils/UserContext";

/** Host public content changes and the authorized staff investigation on one route. */
export function ActionLogScreen() {
  return (
    <Suspense fallback={<Loader explanation="Loading content log" />}>
      <ContentLogView />
    </Suspense>
  );
}

// Investigation code and queries load only after staff explicitly open that view.
const StaffInvestigation = dynamic(
  () =>
    import("@/screens/manual/staff/StaffAuditScreen").then(
      (module) => module.StaffAuditScreen,
    ),
  { loading: () => <Loader explanation="Loading staff investigation" /> },
);

/** Keep the public log available while the profile determines staff-only view access. */
function ContentLogView() {
  // Queries
  const { data: userData } = useUserDataSelector((profile) => ({
    userId: profile.userId,
    role: profile.role,
  }));
  const searchParams = useSearchParams();
  const isStaff = isStaffRole(userData?.role);

  // Two-level filtering
  const state = useFiltering();

  if (isStaff && searchParams.get("view") === "staff")
    return (
      <StaffInvestigation
        headerStartContent={
          <Button size="sm" variant="outline" asChild>
            <Link href="/manual/logs" scroll={false}>
              Content changes
            </Link>
          </Button>
        }
      />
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
        headerStartContent={
          isStaff && (
            <Button size="sm" variant="outline" asChild>
              <Link href="/manual/logs?view=staff" scroll={false}>
                Investigate staff
              </Link>
            </Button>
          )
        }
      />
    </>
  );
}
