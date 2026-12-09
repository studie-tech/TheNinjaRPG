"use client";

import { useState } from "react";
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
import { useDebouncedValue } from "@/hooks/useDebouncedValue";
import ContentBox from "@/layout/ContentBox";
import Link from "@/layout/Link";
import Loader from "@/layout/Loader";
import { humanizeConstant, humanizeIdentifier } from "@/utils/string";
import { STAFF_AUDIT_KINDS } from "@/validators/staffAudit";

/** Public gameplay receipts with participant, owned-copy and date filters. */
export function StaffAuditScreen() {
  const [search, setSearch] = useState("");
  const debouncedSearch = useDebouncedValue(search);
  const [kind, setKind] = useState("all");
  const [startDate, setStartDate] = useState("");
  const [endDate, setEndDate] = useState("");
  const invalidDates = !!startDate && !!endDate && startDate > endDate;
  const events = api.staffAudit.getEvents.useInfiniteQuery(
    {
      search: debouncedSearch.trim() || undefined,
      kind:
        kind === "all" ? undefined : STAFF_AUDIT_KINDS.find((value) => value === kind),
      startDate: startDate || undefined,
      endDate: endDate || undefined,
      limit: 20,
    },
    {
      enabled: !invalidDates,
      getNextPageParam: (page) => page.nextCursor,
      retry: false,
    },
  );
  const rows = events.data?.pages.flatMap((page) => page.data) ?? [];
  return (
    <>
      <ContentBox
        title="Staff audit"
        subtitle="Public grants and transfers"
        defaultBackHref="/manual/staff"
      >
        <p>
          Follow committed staff grants and transfers involving a staff role or
          designated staff account. Entries show the participants and their roles at the
          time the action was recorded.
        </p>
        <details className="mt-4 rounded-md border p-3">
          <summary className="cursor-pointer font-semibold">
            What this ledger covers
          </summary>
          <div className="mt-3 space-y-3 text-sm">
            <p>
              Coverage begins when audit logging is deployed. Historical text logs are
              incomplete and are not presented as a verified transfer history. A missing
              entry cannot prove that no benefit occurred.
            </p>
            <p>
              Recorded sources: privileged profile and inventory edits, item and jutsu
              adjustments, badges, silver, reputation, ryo and experience awards, debug
              copies, staff appointments, bank transfers, reputation trades, auction
              sales and item exchanges.
            </p>
            <p>
              Auction sale prices come from reserved bids; receipts show the seller’s
              net proceeds and separate escrow refunds. Item-exchange payments can also
              come from reserved offers.
            </p>
            <p>
              Normal gameplay rewards, purchases, account links, content balance changes
              and item stack merges are outside this ledger. Related account
              investigations need restricted evidence; this page does not identify
              alternate accounts or determine misconduct.
            </p>
            <p>
              Designated staff accounts receive Diamond status through the game’s staff
              entitlement. Roles and the designated-account flag are shown separately. A
              listed grant or transfer may be legitimate support, testing or
              compensation.
            </p>
            <p>
              Private support reasons, balances, payment details, messages and
              account-security information are excluded. Copy IDs identify the owned
              item or jutsu at delivery; stacking can subsequently replace an item copy.
              Dates and filters use UTC.
            </p>
          </div>
        </details>
      </ContentBox>
      <ContentBox title="Committed events" initialBreak>
        <div className="@container">
          {/* The classic centre column fits two controls at 432px; mobile keeps them stacked. */}
          <div className="grid grid-cols-1 gap-3 @xl:grid-cols-2">
            <label className="text-sm" htmlFor="audit-search">
              Player, source, correlation or copy ID
              <Input
                id="audit-search"
                value={search}
                maxLength={191}
                onChange={(event) => setSearch(event.target.value)}
                placeholder="Search the ledger"
              />
            </label>
            <div className="text-sm">
              <label htmlFor="audit-kind">Event type</label>
              <Select value={kind} onValueChange={setKind}>
                <SelectTrigger id="audit-kind">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">All event types</SelectItem>
                  {STAFF_AUDIT_KINDS.map((value) => (
                    <SelectItem key={value} value={value}>
                      {humanizeConstant(value)}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <label className="text-sm" htmlFor="audit-from">
              From (UTC)
              <Input
                type="date"
                id="audit-from"
                value={startDate}
                onChange={(event) => setStartDate(event.target.value)}
              />
            </label>
            <label className="text-sm" htmlFor="audit-through">
              Through (UTC)
              <Input
                type="date"
                id="audit-through"
                value={endDate}
                onChange={(event) => setEndDate(event.target.value)}
              />
            </label>
          </div>
        </div>
        <div className="my-3 flex flex-wrap gap-2">
          <Button
            variant="outline"
            disabled={events.isFetching || invalidDates}
            onClick={() => void events.refetch()}
          >
            Refresh
          </Button>
          <Button
            variant="outline"
            onClick={() => {
              setSearch("");
              setKind("all");
              setStartDate("");
              setEndDate("");
            }}
          >
            Reset filters
          </Button>
        </div>
        {invalidDates ? (
          <p role="alert">Choose an end date on or after the start date.</p>
        ) : events.isPending ? (
          <Loader explanation="Loading committed audit events" />
        ) : (
          <>
            {events.isError && (
              <p role="alert" className="mb-3">
                Could not load {rows.length ? "more" : "the"} events.{" "}
                <Button
                  variant="outline"
                  disabled={events.isFetching}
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
              <p>
                No committed events match these filters. Logging starts at deployment;
                older activity is not backfilled.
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
                disabled={events.isFetching}
                onClick={() => void events.fetchNextPage()}
              >
                {events.isFetchingNextPage ? "Loading…" : "Load more events"}
              </Button>
            )}
          </>
        )}
      </ContentBox>
    </>
  );
}

function AuditEvent({ event }: { event: AuditEntry }) {
  const [isDetailsOpen, setIsDetailsOpen] = useState(false);
  return (
    <article className="py-4 first:pt-1">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h3 className="font-semibold">{humanizeConstant(event.kind)}</h3>
        <time
          className="text-muted-foreground text-sm"
          dateTime={event.appliedAt?.toISOString()}
        >
          {event.appliedAt?.toISOString().replace("T", " ").slice(0, 19)} UTC
        </time>
      </div>
      <div className="my-2 flex flex-wrap gap-x-2 gap-y-1 text-sm">
        <Participant
          id={event.actorId}
          name={event.actorName}
          role={event.actorRole}
          staff={event.actorStaffAccount}
        />
        <span>to</span>
        <Participant
          id={event.targetId}
          name={event.targetName}
          role={event.targetRole}
          staff={event.targetStaffAccount}
        />
      </div>
      {event.changes.length > 0 && (
        <ul className="ml-5 list-disc text-sm">
          {event.changes.map((change, index) => (
            <li key={`${change.field}-${index}`}>
              <span className="font-medium">{auditFieldLabel(change.field)}</span>
              {change.party
                ? ` (${change.party === "actor" ? event.actorName : change.party === "target" ? event.targetName : "per player"})`
                : ""}
              :{" "}
              {change.effect === "delta"
                ? `${Number(change.after) > 0 ? "+" : ""}${formatValue(change.after)}`
                : change.effect === "price"
                  ? formatValue(change.after)
                  : change.effect === "set"
                    ? `set to ${formatValue(change.after)}`
                    : `${formatValue(change.before)} → ${formatValue(change.after)}`}
            </li>
          ))}
        </ul>
      )}
      <details
        className="mt-2 text-sm"
        onToggle={(event) => setIsDetailsOpen(event.currentTarget.open)}
      >
        <summary className="cursor-pointer">
          Receipt and asset details
          {event.assets.length ? ` (${event.assets.length})` : ""}
        </summary>
        <dl className="mt-2 grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 break-all">
          <dt>Receipt</dt>
          <dd>{event.id}</dd>
          <dt>Correlation</dt>
          <dd>{event.correlationId}</dd>
          {event.sourceId && (
            <>
              <dt>Source</dt>
              <dd>{event.sourceId}</dd>
            </>
          )}
          <dt>Policy</dt>
          <dd>{event.policyVersion}</dd>
        </dl>
        {/* Large receipts create asset rows only while their details are expanded. */}
        {(isDetailsOpen ? event.assets : []).map((asset, index) => (
          <div className="mt-2 border-l-2 pl-3" key={`${asset.instanceId}-${index}`}>
            <p>
              {asset.name ?? humanizeConstant(asset.type)}: {Math.abs(asset.quantity)}{" "}
              {asset.operation === "adjust"
                ? "affected by adjustment"
                : asset.operation === "transfer"
                  ? "transferred"
                  : asset.operation === "remove"
                    ? "removed"
                    : "granted"}
              {asset.party
                ? ` to ${asset.party === "actor" ? event.actorName : event.targetName}`
                : ""}
            </p>
            <p className="break-all">
              Definition: {asset.definitionId}
              <br />
              Copy: {asset.instanceId ?? "Not applicable"}
              {asset.definitionVersion && (
                <>
                  <br />
                  Definition version: {asset.definitionVersion}
                </>
              )}
              {asset.sourceInstanceId && (
                <>
                  <br />
                  Source copy: {asset.sourceInstanceId}
                </>
              )}
            </p>
          </div>
        ))}
      </details>
    </article>
  );
}

function Participant({
  id,
  name,
  role,
  staff,
}: {
  id: string | null;
  name: string;
  role: string | null;
  staff: boolean;
}) {
  return (
    <span>
      {id ? (
        <Link
          className="font-semibold underline"
          href={`/userid/${encodeURIComponent(id)}`}
        >
          {name}
        </Link>
      ) : (
        <strong>{name}</strong>
      )}
      {role && (
        <span className="text-muted-foreground">
          {" "}
          ({humanizeConstant(role)}
          {staff ? ", staff account" : ""})
        </span>
      )}
    </span>
  );
}

function auditFieldLabel(field: string) {
  const labels: Record<string, string> = {
    money: "Pocket ryo",
    bank: "Bank ryo",
    seichiSilver: "Seichi Silver",
    reputationPoints: "Reputation points",
    rankedLp: "Ranked LP",
    debugCopy: "Debug copy",
    auctionPrice: "Sale price",
  };
  return labels[field] ?? humanizeIdentifier(field);
}

function formatValue(value: string | number | boolean | null) {
  return value === null
    ? "None"
    : typeof value === "number"
      ? value.toLocaleString("en-US")
      : typeof value === "boolean"
        ? value
          ? "Yes"
          : "No"
        : value === "MONEY"
          ? "Ryo"
          : value === "REPUTATION"
            ? "Reputation points"
            : String(value);
}

type AuditEntry = RouterOutputs["staffAudit"]["getEvents"]["data"][number];
