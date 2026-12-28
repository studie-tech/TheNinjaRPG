"use client";

import { useState } from "react";
import { api } from "@/app/_trpc/client";
import { Button } from "@/components/ui/button";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import Loader from "@/layout/Loader";

/** Fetch daily counters on demand and display one UTC day of source rows at a time. */
export function EconomyPanel() {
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
