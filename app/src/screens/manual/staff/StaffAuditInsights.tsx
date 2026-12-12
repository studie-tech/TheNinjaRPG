"use client";

import { useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { useLazyChart } from "@/hooks/useLazyChart";
import { LazyGraphUsers } from "@/layout/LazyGraphUsers";
import { SearchSelect } from "@/layout/SearchSelect";
import {
  AUDIT_CATEGORIES,
  type AuditCategory,
  summarizeAuditEvidence,
} from "@/libs/staffAuditInvestigation";
import type { StaffAuditEvent } from "@/validators/staffAudit";

/** A compact, drillable overview of the loaded evidence, without inferred misconduct scores. */
export function StaffAuditOverview({
  events,
  subjectId,
  onCategory,
  onDay,
  onAccount,
  onRelationship,
}: InsightProps) {
  const summary = summarizeAuditEvidence(events, subjectId);
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap gap-2">
        <Button size="sm" variant="outline" onClick={() => onRelationship("self")}>
          Self-directed records: {summary.self}
        </Button>
        <Button size="sm" variant="outline" onClick={() => onRelationship("unknown")}>
          Missing account: {summary.unknown}
        </Button>
        <span className="text-muted-foreground self-center text-xs">
          {summary.connections.length} connected accounts
        </span>
      </div>
      <ActivityChart summary={summary} onDay={onDay} />
      {/* @xl is 432px at the game's 12px root: two short lists fit the classic centre column. */}
      <div className="@container">
        <div className="grid gap-4 @xl:grid-cols-2">
          <div>
            <h3 className="mb-2 font-semibold">Most connected accounts</h3>
            {summary.connections.length ? (
              summary.connections
                .slice(0, 5)
                .map((row) => (
                  <CountButton
                    key={row.id}
                    label={row.name}
                    count={row.records}
                    maximum={summary.connections[0]?.records ?? 1}
                    onClick={() => onAccount(row.id)}
                  />
                ))
            ) : (
              <p className="text-muted-foreground text-sm">
                No explicit account-to-account links in this window.
              </p>
            )}
          </div>
          <div>
            <h3 className="mb-2 font-semibold">What changed?</h3>
            {[...summary.categories]
              .sort((a, b) => b[1] - a[1])
              .map(([category, count]) => (
                <CountButton
                  key={category}
                  label={AUDIT_CATEGORIES[category]}
                  count={count}
                  maximum={Math.max(...summary.categories.values())}
                  onClick={() => onCategory(category)}
                />
              ))}
            <p className="text-muted-foreground mt-1 text-xs">
              A record may involve more than one category.
            </p>
          </div>
        </div>
      </div>
    </div>
  );
}

/** Reuse the game's lazy account graph; bank-only mode never treats an edit as a funds transfer. */
export function StaffAuditConnections({
  events,
  subjectId,
  subjectName,
  selectedAccount,
  onAccount,
}: ConnectionProps) {
  const [mode, setMode] = useState("records");
  const summary = summarizeAuditEvidence(events, subjectId);
  const candidates = summary.connections
    .filter((row) => mode === "records" || row.ryoIn > 0 || row.ryoOut > 0)
    .sort((a, b) =>
      mode === "records"
        ? b.records - a.records
        : b.ryoIn + b.ryoOut - a.ryoIn - a.ryoOut,
    );
  const selected = candidates.find((row) => row.id === selectedAccount);
  const top = candidates.slice(0, 8);
  const shown =
    selected && !top.includes(selected) ? [...top.slice(0, 7), selected] : top;
  const edges = shown.flatMap((row) =>
    mode === "records"
      ? [
          ...(row.acted
            ? [
                {
                  source: subjectId,
                  target: row.id,
                  label: recordCount(row.acted),
                  weight: row.acted,
                },
              ]
            : []),
          ...(row.received
            ? [
                {
                  source: row.id,
                  target: subjectId,
                  label: recordCount(row.received),
                  weight: row.received,
                },
              ]
            : []),
        ]
      : [
          ...(row.ryoOut > 0
            ? [
                {
                  source: subjectId,
                  target: row.id,
                  label: `${row.ryoOut.toLocaleString()} ryo`,
                  weight: row.ryoOut,
                },
              ]
            : []),
          ...(row.ryoIn > 0
            ? [
                {
                  source: row.id,
                  target: subjectId,
                  label: `${row.ryoIn.toLocaleString()} ryo`,
                  weight: row.ryoIn,
                },
              ]
            : []),
        ],
  );
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap gap-2">
        <Button
          size="sm"
          variant={mode === "records" ? "default" : "outline"}
          onClick={() => setMode("records")}
        >
          Recorded interactions
        </Button>
        <Button
          size="sm"
          variant={mode === "ryo" ? "default" : "outline"}
          onClick={() => setMode("ryo")}
        >
          Bank ryo flow
        </Button>
      </div>
      <p className="text-muted-foreground text-sm">
        {mode === "records"
          ? "Arrows show the recorded actor and related account, not movement of funds. Select an account to inspect its evidence."
          : "Arrows and amounts use positive bank ryo transfer records only. Grants, prices, offers and payment receipts are excluded."}
      </p>
      <SearchSelect
        label="Related account in loaded records"
        value={selectedAccount}
        options={[
          { value: "", label: "All related accounts" },
          ...summary.connections.map((row) => ({
            value: row.id,
            label: `${row.name} (${row.records} records)`,
          })),
        ]}
        onChange={(id) => onAccount(id, mode === "ryo")}
        placeholder="Find a related account"
        searchLabel="Search related accounts"
      />
      {edges.length ? (
        <section
          className="h-[320px] overflow-hidden rounded-md border"
          aria-label="Account connections graph"
        >
          <LazyGraphUsers
            focusId={subjectId}
            hideSearch
            onNodeSelect={(id) => onAccount(id === subjectId ? "" : id, mode === "ryo")}
            nodes={[
              { id: subjectId, label: subjectName, img: null },
              ...shown.map((row) => ({ id: row.id, label: row.name, img: null })),
            ]}
            edges={edges}
          />
        </section>
      ) : (
        <p className="py-4 text-sm">
          No {mode === "ryo" ? "bank ryo flows" : "explicit account links"} in the
          loaded evidence.
        </p>
      )}
      <p className="text-muted-foreground text-xs">
        Showing {shown.length} of {candidates.length} accounts. Missing-account and self
        records do not form external links.
      </p>
      <div className="divide-y">
        {shown.map((row) => (
          <button
            type="button"
            key={row.id}
            onClick={() => onAccount(row.id, mode === "ryo")}
            className="hover:bg-muted focus-visible:ring-ring flex w-full flex-wrap items-center justify-between gap-2 rounded-sm py-2 text-left text-sm focus-visible:ring-2 focus-visible:outline-none"
          >
            <span className="min-w-0 font-semibold break-words">{row.name}</span>
            <span>
              {mode === "records"
                ? recordCount(row.records)
                : row.ryoIn.toLocaleString() +
                  " in / " +
                  row.ryoOut.toLocaleString() +
                  " out ryo"}
            </span>
          </button>
        ))}
      </div>
    </div>
  );
}

function CountButton({
  label,
  count,
  maximum,
  onClick,
}: {
  label: string;
  count: number;
  maximum: number;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="hover:bg-muted focus-visible:ring-ring mb-1 w-full rounded-sm px-1 py-1 text-left text-sm focus-visible:ring-2 focus-visible:outline-none"
    >
      <span className="flex justify-between gap-2">
        <span className="min-w-0 truncate">{label}</span>
        <span>{count}</span>
      </span>
      <span className="bg-muted mt-1 block h-1.5 overflow-hidden rounded-full">
        <span
          className="bg-primary block h-full rounded-full"
          style={{ width: `${(100 * count) / maximum}%` }}
        />
      </span>
    </button>
  );
}

function ActivityChart({
  summary,
  onDay,
}: {
  summary: ReturnType<typeof summarizeAuditEvidence>;
  onDay: (day: string) => void;
}) {
  const ref = useRef<HTMLCanvasElement>(null);
  const failed = useLazyChart(
    ref,
    summary.activity.length
      ? (Chart, canvas) =>
          new Chart(canvas, {
            type: "bar",
            data: {
              labels: summary.activity.map((row) => row.date),
              datasets: [
                {
                  label: "Retained records",
                  data: summary.activity.map((row) => row.count),
                  backgroundColor: "#965522",
                  borderRadius: 2,
                },
              ],
            },
            options: {
              responsive: true,
              maintainAspectRatio: false,
              animation: false,
              plugins: { legend: { display: false } },
              scales: {
                y: { beginAtZero: true, ticks: { precision: 0 } },
                x: { ticks: { maxTicksLimit: 7 } },
              },
              onClick: (_event, elements) => {
                const row = summary.activity[elements[0]?.index ?? -1];
                if (row) onDay(row.date);
              },
            },
          })
      : null,
    [summary.activity, onDay],
  );
  return (
    <div>
      <div className="mb-1 flex flex-wrap items-baseline justify-between gap-1">
        <h3 className="font-semibold">Activity over time</h3>
        <span className="text-muted-foreground text-xs">
          Records per {summary.interval} · UTC
        </span>
      </div>
      {!failed && summary.activity.length > 0 && (
        <div className="h-36">
          <canvas ref={ref} aria-label="Recorded activity over time" role="img" />
        </div>
      )}
      <fieldset
        className="mt-2 flex min-w-0 flex-wrap gap-1"
        aria-label="Inspect activity dates"
      >
        {summary.activity
          .slice()
          .sort((a, b) => b.count - a.count)
          .slice(0, 4)
          .map((row) => (
            <Button
              key={row.date}
              size="sm"
              variant="outline"
              onClick={() => onDay(row.date)}
            >
              {row.date}: {recordCount(row.count)}
            </Button>
          ))}
      </fieldset>
      {failed && (
        <p className="text-sm">
          Chart unavailable. Use the activity-date buttons or evidence list.
        </p>
      )}
    </div>
  );
}

/** Counts describe stored evidence, not unique actions or a misconduct score. */
function recordCount(count: number) {
  return count === 1 ? "1 record" : `${count.toLocaleString()} records`;
}

type InsightProps = {
  events: StaffAuditEvent[];
  subjectId: string;
  onCategory: (category: AuditCategory) => void;
  onDay: (day: string) => void;
  onAccount: (id: string) => void;
  onRelationship: (relationship: string) => void;
};
type ConnectionProps = {
  events: StaffAuditEvent[];
  subjectId: string;
  subjectName: string;
  selectedAccount: string;
  onAccount: (id: string, bankOnly?: boolean) => void;
};
