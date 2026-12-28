import { expect, it } from "bun:test";
import { eq } from "drizzle-orm";
import { economyDaily, ryoTrade, storePurchase, userData } from "@/drizzle/schema";
import { reconcile } from "@/libs/economy";
import { listFlows, pruneFlows, recordReceiptFlow } from "@/queries/economy";
import { captureStock } from "@/server/utils/cleaner";
import { recordFlow } from "@/server/utils/economy";
import { addDays, getUtcDayKey } from "@/utils/time";
import { insertUsers } from "../setup/factories";
import {
  describeWithDatabase,
  getTestDatabase,
  resetTables,
} from "../setup/testDatabase";

describeWithDatabase("Daily currency counters", () => {
  it("records the granted receipt owner after a rename and separates sandbox credits", async () => {
    const db = await getTestDatabase();
    await resetTables(storePurchase, economyDaily);
    for (const id of ["first", "second", "pending", "sandbox", "federal"]) {
      await db.insert(storePurchase).values({
        id,
        transactionId: id,
        userId: "old",
        originalUserId: "old",
        store: "APPLE",
        productId: "points",
        reputationPoints: id === "federal" ? 0 : 20,
        rawData: {},
        purchasedAt: new Date(),
        isSandbox: id === "sandbox",
        grantedAt: id === "pending" ? null : new Date(),
      });
      await db
        .update(storePurchase)
        .set({ userId: "new" })
        .where(eq(storePurchase.id, id));
      await recordReceiptFlow(db, "Store", id);
    }
    expect(
      await db.select().from(economyDaily).orderBy(economyDaily.source),
    ).toMatchObject([
      { userId: "new", source: "Sandbox", events: 1, reps: 20 },
      { userId: "new", source: "Store", events: 2, reps: 40 },
    ]);
  });
  it("preserves gross movement when one account earns and loses both currencies", async () => {
    const db = await getTestDatabase();
    await resetTables(economyDaily, userData, ryoTrade);
    await insertUsers([{ userId: "one" }]);
    const day = getUtcDayKey();
    await captureStock(db, day);
    for (const reps of [10, -10]) {
      for (const silver of [100, -100]) {
        await recordFlow(db, "one", "Quests", reps, silver);
      }
    }
    await captureStock(db, getUtcDayKey(addDays(new Date(day), 1)));
    const rows = await listFlows(db, day);
    expect(reconcile(rows)).toMatchObject([
      {
        reps: { gross: 40, net: 0, unexplained: 0 },
        silver: { gross: 400, net: 0, unexplained: 0 },
      },
    ]);
    expect(
      rows.filter((r) => r.source.startsWith("Quests")).map((r) => r.events),
    ).toEqual([1, 1, 1, 1]);
  });
  it("coalesces repeated credits and preserves the first snapshot", async () => {
    const db = await getTestDatabase();
    await resetTables(economyDaily, userData, ryoTrade);
    await insertUsers([
      { userId: "one", username: "One", reputationPoints: 10 },
      { userId: "ai", isAi: true, reputationPoints: 20 },
    ]);
    const day = getUtcDayKey();
    await db.insert(ryoTrade).values({
      id: "reserved",
      creatorUserId: "one",
      repsForSale: 5,
      requestedRyo: 100,
      ryoPerRep: 20,
    });
    await captureStock(db, day);
    await db
      .update(userData)
      .set({ reputationPoints: 17 })
      .where(eq(userData.userId, "one"));
    await db
      .update(ryoTrade)
      .set({ repsForSale: 9 })
      .where(eq(ryoTrade.id, "reserved"));
    await captureStock(db, day);
    await Promise.all([1, 2].map((n) => recordFlow(db, "one", "Votes", n)));
    await db.insert(economyDaily).values([
      { day, userId: "one", source: "Stripe", reps: 4, silver: 0 },
      { day, userId: "ai", source: "Stripe", reps: 20, silver: 0 },
      { day, userId: "missing", source: "Stripe", reps: 30, silver: 0 },
    ]);
    const rows = await listFlows(db, day);
    expect(rows.filter((r) => r.source === "Stripe")).toMatchObject([
      { accounts: 1, reps: 4, events: 1 },
    ]);
    expect(rows).toHaveLength(4);
    expect(rows.find((r) => r.source === "Opening")?.reps).toBe(10);
    expect(rows.find((r) => r.source === "Escrow")?.reps).toBe(5);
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
