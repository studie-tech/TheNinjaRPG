"use client";

import { Info, RefreshCw, UsersRound } from "lucide-react";
import { useEffect, useState } from "react";
import { api, type RouterOutputs } from "@/app/_trpc/client";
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
import { humanizeConstant, humanizeIdentifier } from "@/utils/string";

/** Select a staff identity, then inspect its committed grants and transfers. */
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
      participantId: subjectId,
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
  const options = [
    { value: "all", label: "All staff activity" },
    ...(subjects.data ?? []).map((value) => ({
      value: `account:${value.userId}`,
      label: `${value.username} · ${value.role !== "USER" ? humanizeConstant(value.role) : value.staffAccount ? "Staff account" : "Recorded staff privileges"}${value.role !== "USER" && value.staffAccount ? ", staff account" : ""}`,
    })),
  ];
  return (
    <ContentBox
      title="Staff audit"
      subtitle="Benefits, privileges and transfers"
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
          Review recorded activity involving the selected member, including grants and
          transfers sent or received.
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
            Choose a staff member above, or browse all staff activity.
          </p>
        </div>
      ) : invalidDates ? (
        <p role="alert">Choose an end date on or after the start date.</p>
      ) : events.isPending ? (
        <Loader explanation="Loading committed audit events" />
      ) : (
        <>
          <div className="mb-2 flex flex-wrap items-baseline justify-between gap-2 border-t pt-3">
            <h2 className="font-semibold">
              {subjectKey === "all"
                ? "All staff activity"
                : subject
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
            <p className="text-muted-foreground py-4 text-sm">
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
  );
}

/** Keep the ledger's scope and privacy guidance available without displacing its activity. */
function AuditCoverage() {
  return (
    <Popover>
      <PopoverTrigger asChild>
        <Button
          variant="outline"
          size="icon"
          aria-label="About this ledger"
          hoverText="About this ledger"
        >
          <Info className="h-5 w-5" />
        </Button>
      </PopoverTrigger>
      <PopoverContent className="max-h-[var(--radix-popover-content-available-height)] w-96 max-w-[calc(100vw-2rem)] overflow-y-auto">
        <h2 className="mb-3 font-semibold">What this ledger covers</h2>
        <div className="space-y-3 text-sm">
          <p>
            Coverage begins when audit logging is deployed. Historical text logs are
            incomplete and are not presented as a verified transfer history. A missing
            entry cannot prove that no benefit occurred.
          </p>
          <p>
            Recorded sources: privileged profile and inventory edits, item and jutsu
            adjustments, badges, silver, reputation, ryo and experience awards, debug
            copies, staff appointments, bank and prestige transfers, reputation trades,
            auction sales and item exchanges. Privileged pet edits, leadership and forum
            access, support resets, staff reskins and swaps, crafting, warehouse
            activity, gifts, bounties, clan benefits and gameplay rewards are also
            recorded.
          </p>
          <p>
            Auction sale prices come from reserved bids; receipts show the seller’s net
            proceeds and separate escrow refunds. Item-exchange payments can also come
            from reserved offers.
          </p>
          <p>
            Content changes record definition versions and affected staff accounts; item
            splits and merges record their input and output copies. Recorded transfers
            from before an account became staff remain discoverable after promotion or
            demotion. Logging cannot reconstruct older activity or infer unknown
            alternate-account ownership.
          </p>
          <p>
            Designated staff accounts receive Diamond status through the game’s staff
            entitlement. Roles and the designated-account flag are shown separately. A
            listed grant or transfer may be legitimate support, testing or compensation.
          </p>
          <p>
            Private support reasons, balances, payment details, messages and
            account-security information are excluded. Copy IDs identify the owned item
            or jutsu at delivery. Merge receipts describe a shared pool of inputs and
            outputs rather than claiming individual units have a unique ancestry.
            Account deletion removes identifying attribution while retaining committed
            facts. This page does not determine misconduct. Dates and filters use UTC.
          </p>
        </div>
      </PopoverContent>
    </Popover>
  );
}

function AuditEvent({ event }: { event: AuditEntry }) {
  const [isDetailsOpen, setIsDetailsOpen] = useState(false);
  const assetSummaries = summarizeAssets(event);
  // Multi-receipt merge totals belong on the compact asset summary.
  const changes = event.changes.filter(
    (change) =>
      event.kind !== "ITEM_MERGE" ||
      (change.field !== "quantity" && change.field !== "inventory"),
  );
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
        {(!event.actorId || event.actorId !== event.targetId) && (
          <>
            <span>to</span>
            <Participant
              id={event.targetId}
              name={event.targetName}
              role={event.targetRole}
              staff={event.targetStaffAccount}
            />
          </>
        )}
      </div>
      {assetSummaries.length > 0 && (
        <p className="text-sm">
          {assetSummaries.slice(0, 2).join(" · ")}
          {assetSummaries.length > 2 ? ` · +${assetSummaries.length - 2} more` : ""}
        </p>
      )}
      {changes.length > 0 && (
        <ul className="ml-5 list-disc text-sm">
          {changes.map((change, index) => (
            <li key={`${change.field}-${index}`}>
              <span className="font-medium">
                {auditFieldLabel(change.field, change.effect)}
              </span>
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
              {asset.name ?? humanizeIdentifier(asset.type)}:{" "}
              {asset.quantityBefore !== undefined && asset.quantityAfter !== undefined
                ? `${formatValue(asset.quantityBefore)} → ${formatValue(asset.quantityAfter)}`
                : Math.abs(asset.quantity)}{" "}
              {asset.quantityBefore !== undefined
                ? "in stack"
                : asset.operation === "adjust"
                  ? "affected by adjustment"
                  : asset.operation === "transfer"
                    ? "transferred"
                    : asset.operation === "remove"
                      ? "removed"
                      : "granted"}
              {assetPartySuffix(asset, event)}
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
      {role && (id || name !== "Game system") && (
        <span className="text-muted-foreground">
          {" "}
          ({humanizeConstant(role)}
          {staff ? ", staff account" : ""})
        </span>
      )}
    </span>
  );
}

/** Summarize definitions without mounting the potentially thousands of owned-copy rows. */
function summarizeAssets(event: AuditEntry) {
  const isStackChange = event.kind === "ITEM_SPLIT" || event.kind === "ITEM_MERGE";
  const groups = new Map<
    string,
    [AuditEntry["assets"][number], ...AuditEntry["assets"]]
  >();
  for (const asset of event.assets) {
    const key = JSON.stringify([
      asset.type,
      asset.definitionId,
      ...(isStackChange ? [] : [asset.operation, asset.party]),
    ]);
    const group = groups.get(key);
    if (group) group.push(asset);
    else groups.set(key, [asset]);
  }
  return Array.from(groups.values(), (assets) => {
    const first = assets[0];
    const name = first.name ?? humanizeIdentifier(first.type);
    if (
      isStackChange &&
      assets.every(
        (asset) =>
          asset.quantityBefore !== undefined && asset.quantityAfter !== undefined,
      )
    ) {
      const quantityBefore = assets.reduce(
        (sum, asset) => sum + (asset.quantityBefore ?? 0),
        0,
      );
      const mergeQuantity = event.changes.find((change) => change.field === "quantity");
      const mergeStacks = event.changes.find((change) => change.field === "inventory");
      const hasMergeTotals =
        event.kind === "ITEM_MERGE" &&
        typeof mergeQuantity?.before === "number" &&
        typeof mergeStacks?.before === "number" &&
        typeof mergeStacks.after === "number";
      const quantity = hasMergeTotals ? mergeQuantity.before : quantityBefore;
      const inputs = hasMergeTotals
        ? mergeStacks.before
        : assets.filter((asset) => (asset.quantityBefore ?? 0) > 0).length;
      const outputs = hasMergeTotals
        ? mergeStacks.after
        : assets.filter((asset) => (asset.quantityAfter ?? 0) > 0).length;
      return `${name}: ${hasMergeTotals ? "merge total " : ""}${formatValue(quantity)} ${quantity === 1 ? "unit" : "units"}, ${formatValue(inputs)} ${inputs === 1 ? "stack" : "stacks"} → ${formatValue(outputs)} ${outputs === 1 ? "stack" : "stacks"}${hasMergeTotals ? " (partial receipt)" : ""}`;
    }
    const quantity = assets.reduce((sum, asset) => sum + Math.abs(asset.quantity), 0);
    const operation =
      first.operation === "adjust"
        ? "affected by adjustment"
        : first.operation === "transfer"
          ? "transferred"
          : first.operation === "remove"
            ? "removed"
            : "granted";
    return `${name}: ${formatValue(quantity)} ${operation}${assetPartySuffix(first, event)}`;
  });
}

function assetPartySuffix(asset: AuditEntry["assets"][number], event: AuditEntry) {
  if (!asset.party) return "";
  const direction =
    asset.operation === "remove" ? "from" : asset.operation === "adjust" ? "for" : "to";
  return ` ${direction} ${asset.party === "actor" ? event.actorName : event.targetName}`;
}

function auditFieldLabel(field: string, effect?: string) {
  const labels: Record<string, string> = {
    money: "Pocket ryo",
    bank: "Bank ryo",
    seichiSilver: "Seichi Silver",
    reputationPoints: "Reputation points",
    rankedLp: "Ranked LP",
    debugCopy: "Debug copy",
    auctionPrice: "Sale price",
    petPotential: "Pet potential",
    petGenerationAttempts: "Pet image allowance used",
    isKage: "Village leadership",
    reskinOwnership: "Reskin ownership",
    forumPermissions: "Forum permissions",
    warehouseAccess: "Warehouse access",
    federalStatus: "Federal status",
    definitionVersion: "Content version",
  };
  const label = labels[field] ?? humanizeIdentifier(field);
  return effect === "price" && (field === "money" || field === "reputationPoints")
    ? `${label} paid`
    : label;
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
