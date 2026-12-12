"use client";

import { useEffect, useMemo, useState } from "react";
import { api, type RouterOutputs } from "@/app/_trpc/client";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { useRequireRole } from "@/hooks/useRequireRole";
import Link from "@/layout/Link";
import Loader from "@/layout/Loader";
import {
  getStaffAuditFilter,
  type StaffAuditFilteringState,
} from "@/layout/StaffAuditFiltering";
import {
  auditCounterparty,
  describeAuditEvent,
  filterAuditEvidence,
} from "@/libs/staffAuditInvestigation";
import {
  StaffAuditConnections,
  StaffAuditOverview,
} from "@/screens/manual/staff/StaffAuditInsights";
import { isStaffRole } from "@/utils/permissions";
import { humanizeConstant } from "@/utils/string";

/** Inspect retained activity records for a selected staff identity. */
export function StaffAuditScreen({
  subject,
  filters,
}: {
  subject: { userId: string; username: string };
  filters: StaffAuditFilteringState;
}) {
  const { hasAccess } = useRequireRole(isStaffRole);
  const [view, setView] = useState("overview");
  const [counterparty, setCounterparty] = useState("");
  const [day, setDay] = useState("");
  const [bankOnly, setBankOnly] = useState(false);
  const [recordPage, setRecordPage] = useState(0);
  const [largestFirst, setLargestFirst] = useState(false);
  const subjectId = subject.userId;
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
  const events = api.staffAudit.getEvents.useInfiniteQuery(
    {
      ...input,
      participantId: subjectId,
      limit: 50,
    },
    {
      enabled: hasAccess && !invalidDates && !invalidAppliedDates,
      getNextPageParam: (page) => page.nextCursor,
      retry: false,
    },
  );
  const rows = useMemo(
    () => events.data?.pages.flatMap((page) => page.data) ?? [],
    [events.data],
  );
  const amountUnit =
    applied.unit === "all" ? (bankOnly ? "Ryo" : undefined) : applied.unit;
  const focused = useMemo(
    () =>
      filterAuditEvidence(rows, subjectId, {
        text: applied.text,
        category: applied.category === "all" ? undefined : applied.category,
        relationship: applied.relationship === "all" ? undefined : applied.relationship,
        evidence: applied.evidence === "all" ? undefined : applied.evidence,
        unit: amountUnit,
        bankOnly,
        minimum: applied.minimum,
        counterparty,
        day,
      }),
    [
      rows,
      subjectId,
      applied.text,
      applied.category,
      applied.relationship,
      applied.evidence,
      amountUnit,
      bankOnly,
      applied.minimum,
      counterparty,
      day,
    ],
  );
  const ordered = useMemo(() => {
    if (!largestFirst || !amountUnit) return focused;
    const amounts = new Map(
      focused.map((event) => [
        event.id,
        Math.abs(
          describeAuditEvent(event).amounts.find((x) => x.unit === amountUnit)
            ?.amount ?? 0,
        ),
      ]),
    );
    return focused.slice().sort((a, b) => {
      const difference = (amounts.get(b.id) ?? 0) - (amounts.get(a.id) ?? 0);
      if (difference) return difference;
      return a.id.localeCompare(b.id);
    });
  }, [focused, largestFirst, amountUnit]);
  const lastRecordPage = Math.max(0, Math.ceil(ordered.length / 20) - 1);
  const currentRecordPage = Math.min(recordPage, lastRecordPage);
  useEffect(() => {
    setRecordPage((page) => Math.min(page, lastRecordPage));
  }, [lastRecordPage]);
  useEffect(
    () => setRecordPage(0),
    [
      subjectId,
      applied.search,
      applied.kind,
      applied.startDate,
      applied.endDate,
      applied.text,
      applied.category,
      applied.relationship,
      applied.evidence,
      applied.unit,
      applied.minimum,
      counterparty,
      day,
      largestFirst,
      bankOnly,
      applied.order,
    ],
  );
  if (!hasAccess) return <Loader explanation="Loading staff audit" />;
  const counterpartName = rows
    .map((row) => auditCounterparty(row, subjectId))
    .find((row) => row?.id === counterparty)?.name;
  return (
    <>
      {invalidDates ? (
        <p role="alert">Choose an end date on or after the start date.</p>
      ) : events.isPending ? (
        <Loader explanation="Loading recorded activity" />
      ) : (
        <>
          <div className="mb-2 flex flex-wrap items-baseline justify-between gap-2">
            <h2 className="font-semibold">{subject.username}’s activity</h2>
            <span className="text-muted-foreground text-xs">
              {applied.order === "oldest" ? "Oldest" : "Newest"} first · UTC
            </span>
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
          {rows.length > 0 && (
            <>
              <div
                className="bg-muted/40 mb-3 rounded-md border px-3 py-2 text-sm"
                role="status"
              >
                <strong>
                  {focused.length} matching / {rows.length} loaded entries.
                </strong>{" "}
                {events.hasNextPage
                  ? "More history is available; load more to widen every view."
                  : "All matching retained history is loaded."}
                <p className="text-muted-foreground mt-1 text-xs">
                  Charts and evidence filters use this loaded window.
                </p>
              </div>
              <div className="mb-3 flex flex-wrap gap-2">
                {(counterparty || day || bankOnly) && (
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => {
                      setCounterparty("");
                      setDay("");
                      setBankOnly(false);
                    }}
                  >
                    Clear drill-down{counterpartName ? `: ${counterpartName}` : ""}
                    {day ? ` ${day}` : ""}
                    {bankOnly ? " (bank ryo)" : ""}
                  </Button>
                )}
                {applied.category !== "all" && (
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => filters.setters.category("all")}
                  >
                    Clear activity focus
                  </Button>
                )}
                {applied.relationship !== "all" && (
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => filters.setters.relationship("all")}
                  >
                    Clear account focus
                  </Button>
                )}
              </div>
              {applied.minimum !== undefined && !amountUnit && (
                <p role="alert" className="mb-2 text-sm">
                  Choose a recorded-amount currency to apply the minimum amount.
                </p>
              )}
              <Tabs value={view} onValueChange={setView}>
                <TabsList aria-label="Investigation view" className="mb-3">
                  <TabsTrigger value="overview">Overview</TabsTrigger>
                  <TabsTrigger value="connections">Connections</TabsTrigger>
                  <TabsTrigger value="records">Evidence ({focused.length})</TabsTrigger>
                </TabsList>
                <TabsContent value="overview">
                  <StaffAuditOverview
                    events={focused}
                    subjectId={subjectId}
                    onCategory={(category) => {
                      filters.setters.category(category);
                      setView("records");
                    }}
                    onRelationship={(relationship) => {
                      filters.setters.relationship(
                        relationship as typeof filters.values.relationship,
                      );
                      setView("records");
                    }}
                    onDay={(date) => {
                      setDay(date);
                      setView("records");
                    }}
                    onAccount={(id) => {
                      setCounterparty(id);
                      setBankOnly(false);
                      setView("records");
                    }}
                  />
                </TabsContent>
                <TabsContent value="connections">
                  <StaffAuditConnections
                    events={focused}
                    subjectId={subjectId}
                    subjectName={subject.username}
                    selectedAccount={counterparty}
                    onAccount={(id, isBankFlow) => {
                      setCounterparty(id);
                      setBankOnly(!!isBankFlow && !!id);
                      if (id) setView("records");
                    }}
                  />
                </TabsContent>
                <TabsContent value="records">
                  <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                    <p className="text-muted-foreground text-sm">
                      Select a record for its exact source and details.
                    </p>
                    <Button
                      size="sm"
                      variant={largestFirst ? "default" : "outline"}
                      disabled={!amountUnit}
                      aria-pressed={largestFirst && !!amountUnit}
                      onClick={() => setLargestFirst((value) => !value)}
                    >
                      Largest {amountUnit ?? "amount (choose currency)"} first
                    </Button>
                  </div>
                  {focused.length === 0 && (
                    <p className="py-4 text-sm">
                      No loaded evidence matches. Broaden the evidence filters or load
                      more history.
                    </p>
                  )}
                  <div className="divide-y">
                    {ordered
                      .slice(currentRecordPage * 20, (currentRecordPage + 1) * 20)
                      .map((event) => (
                        <AuditEvent key={event.id} event={event} />
                      ))}
                  </div>
                  {ordered.length > 20 && (
                    <div className="mt-3 flex items-center justify-between gap-2">
                      <Button
                        size="sm"
                        variant="outline"
                        disabled={currentRecordPage === 0}
                        onClick={() => setRecordPage(currentRecordPage - 1)}
                      >
                        Previous evidence
                      </Button>
                      <span className="text-sm">
                        {currentRecordPage * 20 + 1}–
                        {Math.min((currentRecordPage + 1) * 20, ordered.length)} of{" "}
                        {ordered.length}
                      </span>
                      <Button
                        size="sm"
                        variant="outline"
                        disabled={(currentRecordPage + 1) * 20 >= ordered.length}
                        onClick={() => setRecordPage(currentRecordPage + 1)}
                      >
                        Next evidence
                      </Button>
                    </div>
                  )}
                </TabsContent>
              </Tabs>
            </>
          )}
          {events.hasNextPage && (
            <Button
              className="mt-4"
              disabled={events.isFetching || hasPendingFilters}
              onClick={() => void events.fetchNextPage()}
            >
              {events.isFetchingNextPage
                ? "Loading…"
                : "Load 50 more entries into every view"}
            </Button>
          )}
        </>
      )}
    </>
  );
}

function AuditEvent({ event }: { event: AuditEntry }) {
  const [isDetailsOpen, setIsDetailsOpen] = useState(false);
  const description = describeAuditEvent(event);
  const preview = event.details.filter(
    (detail) => detail.label !== "Recorded action" && detail.label !== "Entity",
  );
  return (
    <article className="py-4 first:pt-1">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <h3 className="min-w-0 font-semibold break-words">{description.title}</h3>
          <Badge variant="outline">
            {event.source === "ActionLog" ? "Logged" : humanizeConstant(event.status)}
          </Badge>
        </div>
        <time
          className="text-muted-foreground text-sm"
          dateTime={event.at.toISOString()}
        >
          {event.at.toISOString().replace("T", " ").slice(0, 19)} UTC
        </time>
      </div>
      <p className="text-muted-foreground mt-1 text-xs">
        <span>{humanizeConstant(event.kind)}</span> · <span>{event.source}</span>
      </p>

      {preview.length > 0 && (
        <dl className="mt-1 flex flex-wrap gap-x-3 gap-y-1 text-sm">
          {preview.slice(0, 3).map((detail, index) => (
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
