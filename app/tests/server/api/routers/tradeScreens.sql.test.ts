/** Pin the Warehouse screen's reads: the viewer and their village arrive in one statement. */
import { beforeEach, expect, it } from "bun:test";
import { eq } from "drizzle-orm";
import {
  caravan,
  clan,
  tradeRoute,
  tradeRouteMarker,
  userData,
  village,
  villageStructure,
  villageWarehouse,
  warehouseDepositLedger,
  warehouseMember,
  warehouseStock,
} from "@/drizzle/schema";
import { caravanRouter } from "@/server/api/routers/caravan";
import { tradeRouteRouter } from "@/server/api/routers/tradeRoute";
import { warehouseRouter } from "@/server/api/routers/warehouse";
import { deferred } from "../../../setup/deferred";
import { insertUsers } from "../../../setup/factories";
import { overrideQuery, pollUntil } from "../../../setup/statements";
import {
  callerForDatabase,
  describeWithDatabase,
  getTestDatabase,
  recordQueries,
  resetTables,
} from "../../../setup/testDatabase";

const KAGE = "trade-kage";
const LONER = "trade-loner";

/** Statements that read a village on its own, outside the viewer read. */
const villageReads = (statements: string[]) =>
  statements.filter((statement) =>
    /^select .* from `Village` `village` where/i.test(statement),
  );

describeWithDatabase("trade screen reads", () => {
  beforeEach(async () => {
    await resetTables(
      caravan,
      clan,
      tradeRoute,
      tradeRouteMarker,
      userData,
      village,
      villageStructure,
      villageWarehouse,
      warehouseDepositLedger,
      warehouseMember,
      warehouseStock,
    );
    const db = await getTestDatabase();
    await db.insert(village).values({
      id: "trade-home",
      name: "Trade Home",
      sector: 41,
      kageId: KAGE,
      tokens: 900,
    });
    await db.insert(villageStructure).values({
      id: "trade-home/warehouse",
      name: "Warehouse",
      route: "/warehouse",
      image: "/warehouse.png",
      villageId: "trade-home",
      level: 1,
    });
    await db.insert(villageWarehouse).values({
      villageId: "trade-home",
      productionItemIds: [],
      productionSettledAt: new Date(),
      updatedAt: new Date(),
    });
    await insertUsers([
      { userId: KAGE, username: KAGE, villageId: "trade-home" },
      { userId: LONER, username: LONER, villageId: null },
    ]);
  });

  it("starts village reads while inventory is still pending", async () => {
    const db = await getTestDatabase();
    const inventory = deferred();
    let inventoryStarted = false;
    let villageStarted = false;
    const observed = overrideQuery(
      overrideQuery(db, "userItem", {
        findMany: async (read, ...args) => {
          inventoryStarted = true;
          await inventory.promise;
          return read(...args);
        },
      }),
      "villageWarehouse",
      {
        findFirst: (read, ...args) => {
          villageStarted = true;
          return read(...args);
        },
      },
    );
    const request = callerForDatabase(warehouseRouter, KAGE, observed).getWarehouse();
    try {
      expect(await pollUntil(() => inventoryStarted && villageStarted)).toBe(true);
    } finally {
      inventory.resolve();
      await request;
    }
  });

  it("propagates inventory failure while observing a later village-read rejection", async () => {
    const db = await getTestDatabase();
    const inventory = deferred();
    const villageRead = deferred();
    const villageFinished = deferred();
    let villageStarted = false;
    const observed = overrideQuery(
      overrideQuery(db, "userItem", {
        findMany: async (read, ...args) => {
          await read(...args);
          await inventory.promise;
          throw new Error("Inventory unavailable");
        },
      }),
      "villageWarehouse",
      {
        findFirst: async (read, ...args) => {
          await read(...args);
          villageStarted = true;
          await villageRead.promise;
          villageFinished.resolve();
          throw new Error("Village unavailable");
        },
      },
    );
    const request = callerForDatabase(warehouseRouter, KAGE, observed).getWarehouse();
    try {
      expect(await pollUntil(() => villageStarted)).toBe(true);
      inventory.resolve();
      await expect(request).rejects.toThrow("Inventory unavailable");
    } finally {
      inventory.resolve();
      villageRead.resolve();
      await request.catch(() => undefined);
      if (villageStarted) await villageFinished.promise;
    }
  });

  it("loads faction funds from the viewer's clan", async () => {
    const db = await getTestDatabase();
    await db
      .update(village)
      .set({ type: "HIDEOUT" })
      .where(eq(village.id, "trade-home"));
    await db
      .update(userData)
      .set({ clanId: "trade-clan" })
      .where(eq(userData.userId, KAGE));
    await db.insert(clan).values({
      id: "trade-clan",
      name: "Trade Clan",
      image: "clan.png",
      villageId: "trade-home",
      founderId: KAGE,
      leaderId: KAGE,
      leaderOrderId: KAGE,
      points: 321,
    });
    const { result, statements, roundTrips } = await recordQueries(() =>
      callerForDatabase(warehouseRouter, KAGE, db).getWarehouse(),
    );
    expect(result).toMatchObject({
      village: { id: "trade-home", funds: 321, usesClanPoints: true },
      isLeader: true,
    });
    expect(villageReads(statements)).toHaveLength(0);
    expect(roundTrips).toBeLessThanOrEqual(3);
  });

  it("reads the viewer with the village, then the village's rows together", async () => {
    const run = (userId: string) => {
      const db = getTestDatabase();
      return Promise.all([
        db.then((client) =>
          callerForDatabase(warehouseRouter, userId, client).getWarehouse(),
        ),
        db.then((client) =>
          callerForDatabase(tradeRouteRouter, userId, client).getRoutes(),
        ),
        db.then((client) =>
          callerForDatabase(caravanRouter, userId, client).getCaravans(),
        ),
      ]);
    };
    const { result, statements, roundTrips } = await recordQueries(() => run(KAGE));
    const [warehouse, routes, caravans] = result;
    expect(warehouse).toMatchObject({
      village: { id: "trade-home", name: "Trade Home", funds: 900 },
      structure: { id: "trade-home/warehouse", level: 1 },
      isLeader: true,
    });
    expect(routes).toMatchObject({ canManage: true, fundsLabel: "village tokens" });
    expect(caravans).toMatchObject({ canManage: true });
    expect(villageReads(statements)).toHaveLength(0);
    expect(
      statements.filter((statement) =>
        /from `UserData` `userData` where/i.test(statement),
      ),
    ).toHaveLength(3);
    // Viewer and player-keyed reads, then village-keyed reads and production settlement.
    expect(roundTrips).toBeLessThanOrEqual(3);

    const loner = await recordQueries(() => run(LONER));
    expect(loner.result).toEqual([null, null, null]);
    expect(
      loner.statements.some((statement) => /from `VillageWarehouse`/i.test(statement)),
    ).toBe(false);
  });
});
