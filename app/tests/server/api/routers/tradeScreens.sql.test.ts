/** Pin the Warehouse screen's reads: the viewer and their village arrive in one statement. */
import { beforeEach, expect, it } from "bun:test";
import {
  caravan,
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
import { insertUsers } from "../../../setup/factories";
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

    expect(await run(LONER)).toEqual([null, null, null]);
  });
});
