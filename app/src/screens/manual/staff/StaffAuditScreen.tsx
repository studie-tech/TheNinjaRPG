"use client";

import { Info, RefreshCw, UsersRound } from "lucide-react";
import { useEffect, useState } from "react";
import { api, type RouterOutputs } from "@/app/_trpc/client";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { useRequireRole } from "@/hooks/useRequireRole";
import ContentBox from "@/layout/ContentBox";
import Link from "@/layout/Link";
import Loader from "@/layout/Loader";
import { SearchSelect } from "@/layout/SearchSelect";
import StaffAuditFiltering, {
  getStaffAuditFilter,
  useStaffAuditFiltering,
} from "@/layout/StaffAuditFiltering";
import { isStaffRole } from "@/utils/permissions";
import { humanizeConstant } from "@/utils/string";

/** Inspect retained activity records for a selected staff identity. */
export function StaffAuditScreen() {
  const { hasAccess } = useRequireRole(isStaffRole);
  const [subjectKey, setSubjectKey] = useState("");
  const subjectId = subjectKey.startsWith("account:") ? subjectKey.slice(8) : undefined;
  const filters = useStaffAuditFiltering();
  const input = getStaffAuditFilter(filters);
  const { startDate, endDate } = filters.values;
  const invalidDates = !!startDate && !!endDate && startDate > endDate;
  const applied = filters.debounced;
  // Correcting the visible range must not enable a still-invalid debounced query.
  const invalidAppliedDates =
    !!applied.startDate && !!applied.endDate && applied.startDate > applied.endDate;
  const hasPendingFilters =
    filters.values.search !== applied.search ||
    startDate !== applied.startDate ||
    endDate !== applied.endDate;
  const subjects = api.staffAudit.getSubjects.useQuery(undefined, {
    enabled: hasAccess,
    retry: false,
  });
  const subject = subjects.data?.find((value) => value.userId === subjectId);
  useEffect(() => {
    // Retired or renamed identities must not leave an invisible participant filter.
    if (subjectId && subjects.isSuccess && !subjects.isFetching && !subject)
      setSubjectKey("");
  }, [subjectId, subject, subjects.isSuccess, subjects.isFetching]);
  const events = api.staffAudit.getEvents.useInfiniteQuery(
    {
      ...input,
      participantId: subjectId ?? "",
      limit: 20,
    },
    {
      enabled: hasAccess && !!subjectKey && !invalidDates && !invalidAppliedDates,
      getNextPageParam: (page) => page.nextCursor,
      retry: false,
    },
  );
  if (!hasAccess) return <Loader explanation="Loading staff audit" />;
  const rows = events.data?.pages.flatMap((page) => page.data) ?? [];
  const options = (subjects.data ?? []).map((value) => ({
    value: `account:${value.userId}`,
    label: `${value.username} · ${value.role !== "USER" ? humanizeConstant(value.role) : value.staffAccount ? "Staff account" : "Player"}${value.role !== "USER" && value.staffAccount ? ", staff account" : ""}`,
  }));
  return (
    <ContentBox
      title="Staff audit"
      subtitle="Recorded benefits and account activity"
      defaultBackHref="/manual/staff"
      topRightContent={
        <div className="flex items-center gap-2">
          <StaffAuditFiltering state={filters} />
          <Button
            variant="outline"
            size="icon"
            aria-label="Refresh activity"
            hoverText="Refresh activity"
            disabled={
              subjects.isFetching ||
              events.isFetching ||
              invalidDates ||
              invalidAppliedDates ||
              hasPendingFilters
            }
            onClick={() =>
              void Promise.all([
                subjects.refetch(),
                ...(subjectKey ? [events.refetch()] : []),
              ])
            }
          >
            <RefreshCw className="h-5 w-5" />
          </Button>
          <AuditCoverage />
        </div>
      }
    >
      <div className="mb-4">
        <label htmlFor="audit-subject" className="mb-1 block text-sm font-semibold">
          Staff member or staff account
        </label>
        <SearchSelect
          id="audit-subject"
          label="Staff member or staff account"
          value={subjectKey}
          options={options}
          placeholder={
            subjectKey
              ? "Selected account"
              : subjects.isPending
                ? "Loading staff activity…"
                : "Select a staff member or staff account"
          }
          searchLabel="Search staff"
          onChange={setSubjectKey}
        />
        <p className="text-muted-foreground mt-2 text-sm">
          Review retained records involving this account. Each entry shows its source
          and recorded status; listings and offers do not by themselves prove delivery.
        </p>
        {subjects.isError && (
          <p role="alert" className="mt-2 text-sm">
            Could not load the staff list.{" "}
            <Button
              variant="outline"
              size="sm"
              disabled={subjects.isFetching}
              onClick={() => void subjects.refetch()}
            >
              Try staff list again
            </Button>
          </p>
        )}
      </div>
      {!subjectKey ? (
        <div className="border-t py-8 text-center">
          <UsersRound
            aria-hidden
            className="text-muted-foreground mx-auto mb-2 h-8 w-8"
          />
          <h2 className="font-semibold">Whose activity would you like to review?</h2>
          <p className="text-muted-foreground mt-1 text-sm">
            Choose a staff member or designated staff account above.
          </p>
        </div>
      ) : invalidDates ? (
        <p role="alert">Choose an end date on or after the start date.</p>
      ) : events.isPending ? (
        <Loader explanation="Loading recorded activity" />
      ) : (
        <>
          <div className="mb-2 flex flex-wrap items-baseline justify-between gap-2 border-t pt-3">
            <h2 className="font-semibold">
              {subject
                ? `${subject.username}’s activity`
                : "Selected account’s activity"}
            </h2>
            <span className="text-muted-foreground text-xs">Newest first · UTC</span>
          </div>
          {events.isError && (
            <p role="alert" className="mb-3">
              Could not load {rows.length ? "more" : "the"} events.{" "}
              <Button
                variant="outline"
                disabled={events.isFetching || hasPendingFilters}
                onClick={() =>
                  void (events.isFetchNextPageError
                    ? events.fetchNextPage()
                    : events.refetch())
                }
              >
                Try again
              </Button>
            </p>
          )}
          {!events.isError && rows.length === 0 && (
            <p className="text-muted-foreground py-4 text-sm">
              No retained records match this account and these filters. Try another
              activity type or date range. Missing records do not prove that no activity
              occurred.
            </p>
          )}
          <div className="divide-y">
            {rows.map((event) => (
              <AuditEvent key={event.id} event={event} />
            ))}
          </div>
          {events.hasNextPage && (
            <Button
              className="mt-4"
              disabled={events.isFetching || hasPendingFilters}
              onClick={() => void events.fetchNextPage()}
            >
              {events.isFetchingNextPage ? "Loading…" : "Load more events"}
            </Button>
          )}
        </>
      )}
    </ContentBox>
  );
}

/** Explain the evidence limits without displacing the selected account's activity. */
function AuditCoverage() {
  return (
    <Popover>
      <PopoverTrigger asChild>
        <Button
          variant="outline"
          size="icon"
          aria-label="About these records"
          hoverText="About these records"
        >
          <Info className="h-5 w-5" />
        </Button>
      </PopoverTrigger>
      <PopoverContent className="max-h-[var(--radix-popover-content-available-height)] w-96 max-w-[calc(100vw-2rem)] overflow-y-auto">
        <h2 className="mb-3 font-semibold">What these records show</h2>
        <div className="space-y-3 text-sm">
          <p>
            This view reads retained action logs, bank transfers, reputation trades,
            auction listings and offers, warehouse activity, payments, rewards and
            recruitment records. Sources retain different amounts of history. Missing
            entries do not prove that no activity occurred.
          </p>
          <p>
            Read each entry's status and evidence together. A listing, offer or pending
            payment is not proof of a completed transfer or delivered benefit. Action
            logs describe recorded changes and may not identify every recipient.
          </p>
          <p>
            The picker includes current staff and designated staff accounts, even when
            they have no retained records. Roles and the designated-account flag are
            shown separately. Designated accounts receive Diamond status through the
            game's staff entitlement. Account names and roles reflect current data.
          </p>
          <p>
            Only selected activity fields are shown. Private support reasons, payment
            references, messages and account-security information are excluded. This
            page does not determine misconduct. Dates and filters use UTC.
          </p>
        </div>
      </PopoverContent>
    </Popover>
  );
}

function AuditEvent({ event }: { event: AuditEntry }) {
  const [isDetailsOpen, setIsDetailsOpen] = useState(false);
  return (
    <article className="py-4 first:pt-1">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <h3 className="font-semibold">{humanizeConstant(event.kind)}</h3>
          <Badge variant="outline">{humanizeConstant(event.status)}</Badge>
        </div>
        <time
          className="text-muted-foreground text-sm"
          dateTime={event.at.toISOString()}
        >
          {event.at.toISOString().replace("T", " ").slice(0, 19)} UTC
        </time>
      </div>
      <p className="text-muted-foreground mt-1 text-xs">{event.source}</p>
      <p className="mt-2 text-sm break-words">{event.summary}</p>
      {event.details.length > 0 && (
        <dl className="mt-1 flex flex-wrap gap-x-3 gap-y-1 text-sm">
          {event.details.slice(0, 3).map((detail, index) => (
            <div
              className="line-clamp-2 max-w-full min-w-0 break-words"
              key={`${detail.label}-${index}`}
              title={`${detail.label}: ${detail.value}`}
            >
              <dt className="inline font-medium">{detail.label}:</dt>{" "}
              <dd className="inline">{detail.value}</dd>
            </div>
          ))}
        </dl>
      )}
      {(event.actorId || event.targetId) && (
        <div className="mt-2 flex flex-wrap gap-x-3 gap-y-1 text-sm">
          {event.actorId && (
            <span>
              Actor: <Participant id={event.actorId} name={event.actorName} />
            </span>
          )}
          {event.targetId && event.targetId !== event.actorId && (
            <span>
              Related account:{" "}
              <Participant id={event.targetId} name={event.targetName} />
            </span>
          )}
        </div>
      )}
      <details
        className="mt-2 text-sm"
        onToggle={(event) => setIsDetailsOpen(event.currentTarget.open)}
      >
        <summary className="cursor-pointer">Record details</summary>
        {isDetailsOpen && (
          <dl className="mt-2 grid grid-cols-[auto_minmax(0,1fr)] gap-x-3 gap-y-1 break-words">
            <dt>Source</dt>
            <dd>{event.source}</dd>
            <dt>Record ID</dt>
            <dd className="break-all">{event.sourceId}</dd>
            {event.details.map((detail, index) => (
              <div className="contents" key={`${detail.label}-${index}`}>
                <dt>{detail.label}</dt>
                <dd>{detail.value}</dd>
              </div>
            ))}
          </dl>
        )}
      </details>
    </article>
  );
}

function Participant({ id, name }: { id: string; name: string | null }) {
  return (
    <Link
      className="font-semibold underline"
      href={`/userid/${encodeURIComponent(id)}`}
    >
      {name ?? "Unknown account"}
    </Link>
  );
}

type AuditEntry = RouterOutputs["staffAudit"]["getEvents"]["data"][number];
