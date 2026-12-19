import { expect, it } from "bun:test";
import { economyDaily, ryoTrade, userData } from "@/drizzle/schema";
import { reconcile } from "@/libs/economy";
import { captureStock, listFlows, pruneFlows, recordFlow } from "@/queries/economy";
import { getUtcDayKey } from "@/utils/time";
import { insertUsers } from "../setup/factories";
import {
  describeWithDatabase,
  getTestDatabase,
  resetTables,
} from "../setup/testDatabase";

describeWithDatabase("Daily currency counters", () => {
  it("coalesces repeated credits and preserves the first snapshot", async () => {
    const db = await getTestDatabase();
    await resetTables(economyDaily, userData, ryoTrade);
    await insertUsers([{ userId: "one", username: "One", reputationPoints: 10 }]);
    const day = getUtcDayKey();
    await captureStock(db, day);
    await captureStock(db, day);
    await Promise.all([1, 2].map((n) => recordFlow(db, "one", "Votes", n)));
    const rows = await listFlows(db, day);
    expect(rows).toHaveLength(3);
    expect(rows.find((r) => r.source === "Votes")).toMatchObject({
      accounts: 1,
      reps: 3,
      events: 2,
    });
    await pruneFlows(db, "2999-01-01");
    expect(await listFlows(db, day)).toEqual([]);
  });
});
it("counts escrow once and omits missing days", () => {
  const day = "2026-01-01",
    next = "2026-01-02";
  const rows = [
    { day, source: "Opening", reps: 10 },
    { day, source: "Escrow", reps: 5 },
    { day, source: "Market transfer", reps: 5 },
    { day, source: "Votes", reps: 1 },
    { day: next, source: "Opening", reps: 16 },
    { day: next, source: "Escrow", reps: 0 },
  ].map((r) => ({ ...r, silver: 0 }));
  expect(reconcile(rows).map((r) => r.reps.unexplained)).toEqual([0]);
});
