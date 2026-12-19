import { addDays, getUtcDayKey } from "@/utils/time";

type Flow = { day: string; source: string; reps: number; silver: number };
/** Compare adjacent snapshots only. A transfer releases escrow, creating no currency. */
export const reconcile = (rows: Flow[]) => {
  const stocks = rows.filter((r) => r.source === "Opening");
  return stocks.flatMap((start) => {
    const next = getUtcDayKey(addDays(new Date(start.day), 1));
    const end = stocks.find((r) => r.day === next);
    const escrow = (day: string) =>
      rows.find((r) => r.day === day && r.source === "Escrow")?.reps;
    const a = escrow(start.day),
      b = escrow(next);
    if (!end || a === undefined || b === undefined) return [];
    const flows = rows.filter(
      (r) =>
        r.day === start.day &&
        !["Market transfer", "Opening", "Escrow"].includes(r.source),
    );
    const gap = (key: "reps" | "silver") => {
      const delta = end[key] - start[key] + (key === "reps" ? b - a : 0);
      const net = flows.reduce((n, r) => n + r[key], 0);
      const gross = flows.reduce((n, r) => n + Math.abs(r[key]), 0);
      return { delta, net, gross, unexplained: delta - net };
    };
    return [{ day: start.day, reps: gap("reps"), silver: gap("silver") }];
  });
};
