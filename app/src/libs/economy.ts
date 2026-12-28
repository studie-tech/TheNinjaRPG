import { groupBy } from "@/utils/grouping";
import { addDays, getUtcDayKey } from "@/utils/time";

type Flow = { day: string; source: string; reps: number; silver: number };
/** Compare adjacent snapshots only. A transfer releases escrow, creating no currency. */
export const reconcile = (rows: Flow[]) => {
  const byDay = groupBy(rows, "day");
  const stocks = rows.filter((r) => r.source === "Opening");
  return stocks.flatMap((start) => {
    const next = getUtcDayKey(addDays(new Date(start.day), 1));
    const today = byDay.get(start.day) ?? [];
    const tomorrow = byDay.get(next) ?? [];
    const end = tomorrow.find((r) => r.source === "Opening");
    const startEscrow = today.find((r) => r.source === "Escrow")?.reps;
    const endEscrow = tomorrow.find((r) => r.source === "Escrow")?.reps;
    if (!end || startEscrow === undefined || endEscrow === undefined) return [];
    const flows = today.filter(
      (r) => !["Market transfer", "Opening", "Escrow"].includes(r.source),
    );
    const gap = (key: "reps" | "silver") => {
      const delta =
        end[key] - start[key] + (key === "reps" ? endEscrow - startEscrow : 0);
      const net = flows.reduce((n, r) => n + r[key], 0);
      const gross = flows.reduce((n, r) => n + Math.abs(r[key]), 0);
      return { delta, net, gross, unexplained: delta - net };
    };
    return [{ day: start.day, reps: gap("reps"), silver: gap("silver") }];
  });
};
