import { beforeEach, expect, it } from "bun:test";
import { eq } from "drizzle-orm";
import { MAP_RESERVED_SECTORS } from "@/drizzle/constants";
import {
  caravan,
  clan,
  sector,
  sectorMap,
  tradeRoute,
  userData,
  village,
  villageStructure,
  war,
  warAlly,
} from "@/drizzle/schema";
import { insertCaravanWithinCapacity } from "@/queries/caravan";
import { insertTradeRoute } from "@/queries/tradeRoute";
import { clanRouter } from "@/server/api/routers/clan";
import { villageRouter } from "@/server/api/routers/village";
import {
  fetchPublishedSectorMaps,
  invalidatePublishedMapCache,
} from "@/server/utils/sectorMap";
import { insertClans, insertUsers } from "../../../../setup/factories";
import { huntingMap } from "../../../../setup/hunting";
import {
  beforeStatements,
  failStatements,
  inTransactions,
} from "../../../../setup/statements";
import {
  callerFor,
  callerForDatabase,
  describeWithDatabase,
  getTestDatabase,
  resetTables,
} from "../../../../setup/testDatabase";

const input = { clanId: "faction", sector: 1500 };

describeWithDatabase("Stronghold relocation", () => {
  beforeEach(async () => {
    await resetTables(
      caravan,
      tradeRoute,
      warAlly,
      war,
      sector,
      clan,
      userData,
      village,
      sectorMap,
      villageStructure,
    );
    invalidatePublishedMapCache();
    const db = await getTestDatabase();
    await db.insert(sectorMap).values(
      [1500, 1501].map((sector) => ({
        id: `map-${sector}`,
        sector,
        name: "Destination",
        status: "PUBLISHED" as const,
        width: 32,
        height: 32,
        normalizedJson: { ...huntingMap(), sector, width: 32, height: 32 },
      })),
    );

    await db.insert(village).values({
      id: "home",
      name: "Home",
      sector: 301,
      kageId: "leader",
      type: "STRONGHOLD",
    });
    await insertClans([
      {
        id: "faction",
        name: "Faction",
        villageId: "home",
        leaderId: "leader",
        hasHideout: true,
      },
    ]);
    await insertUsers([
      {
        userId: "leader",
        username: "Leader",
        villageId: "home",
        clanId: "faction",
        isOutlaw: true,
      },
      {
        userId: "member",
        username: "Member",
        villageId: "home",
        clanId: "faction",
        isOutlaw: true,
      },
    ]);
    await db.insert(sector).values([
      { sector: 301, villageId: "home", shrineLevel: 3 },
      { sector: 302, villageId: "home", shrineLevel: 2 },
    ]);
  });

  it("moves the home shrine once, preserves territory, balances and player positions", async () => {
    const db = await getTestDatabase();
    const caller = await callerFor(clanRouter, "leader");
    const original = await db.query.userData.findFirst();
    expect((await caller.relocateStronghold(input)).success).toBe(true);
    expect(await db.query.village.findFirst()).toMatchObject({
      sector: 1500,
      strongholdRelocatedAt: expect.any(Date),
    });
    expect(await db.query.sector.findMany()).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ sector: 1500, villageId: "home", shrineLevel: 3 }),
        expect.objectContaining({ sector: 302, villageId: "home", shrineLevel: 2 }),
      ]),
    );
    expect(await db.query.userData.findFirst()).toMatchObject({
      sector: original?.sector,
    });
    expect((await caller.relocateStronghold({ ...input, sector: 1501 })).success).toBe(
      false,
    );
    expect(await db.query.village.findFirst()).toMatchObject({ sector: 1500 });
  });

  it("relocates a stronghold whose home shrine is absent", async () => {
    const db = await getTestDatabase();
    await db.delete(sector).where(eq(sector.sector, 301));
    expect(
      (await (await callerFor(clanRouter, "leader")).relocateStronghold(input)).success,
    ).toBe(true);
    expect(await db.query.village.findFirst()).toMatchObject({ sector: 1500 });
    expect(await db.query.sector.findMany()).toHaveLength(1);
  });

  it("does not move a foreign-owned home shrine", async () => {
    const db = await getTestDatabase();
    await db.update(sector).set({ villageId: "enemy" }).where(eq(sector.sector, 301));
    expect(
      (await (await callerFor(clanRouter, "leader")).relocateStronghold(input)).success,
    ).toBe(false);
  });

  it("rejects missing maps and destinations too small for the settlement", async () => {
    const db = await getTestDatabase();
    const caller = await callerFor(clanRouter, "leader");
    expect((await caller.relocateStronghold({ ...input, sector: 1600 })).success).toBe(
      false,
    );
    await db.insert(villageStructure).values({
      id: "hall",
      villageId: "home",
      name: "Hall",
      route: "/townhall",
      image: "",
      longitude: 50,
      latitude: 50,
      hasPage: 1,
    });
    expect((await caller.relocateStronghold(input)).success).toBe(false);
    expect(await db.query.village.findFirst()).toMatchObject({
      sector: 301,
      strongholdRelocatedAt: null,
    });
  });

  it("rechecks a cached destination after another instance unpublishes it", async () => {
    const db = await getTestDatabase();
    await fetchPublishedSectorMaps(db, [1500]);
    await db
      .update(sectorMap)
      .set({ status: "ARCHIVED" })
      .where(eq(sectorMap.sector, 1500));
    expect(
      (await (await callerFor(clanRouter, "leader")).relocateStronghold(input)).success,
    ).toBe(false);
    expect(await db.query.village.findFirst()).toMatchObject({
      sector: 301,
      strongholdRelocatedAt: null,
    });
  });

  it("checks publication again inside the relocation write", async () => {
    const db = await getTestDatabase();
    const guarded = beforeStatements(
      db,
      village,
      [
        () =>
          db
            .update(sectorMap)
            .set({ status: "ARCHIVED" })
            .where(eq(sectorMap.sector, 1500)),
      ],
      { operations: ["execute"] },
    );
    expect(
      (await callerForDatabase(clanRouter, "leader", guarded).relocateStronghold(input))
        .success,
    ).toBe(false);
    expect(await db.query.village.findFirst()).toMatchObject({
      sector: 301,
      strongholdRelocatedAt: null,
    });
  });

  it("rejects an overlapping newer published map that no longer fits", async () => {
    const db = await getTestDatabase();
    await db.insert(villageStructure).values({
      id: "hall",
      villageId: "home",
      name: "Hall",
      route: "/townhall",
      image: "",
      longitude: 15,
      latitude: 15,
      hasPage: 1,
    });
    const guarded = beforeStatements(
      db,
      village,
      [
        () =>
          db.insert(sectorMap).values({
            id: "new-map",
            sector: 1500,
            name: "Smaller destination",
            version: 2,
            status: "PUBLISHED",
            width: 10,
            height: 10,
            normalizedJson: { ...huntingMap(), sector: 1500, width: 10, height: 10 },
          }),
      ],
      { operations: ["execute"] },
    );
    expect(
      (await callerForDatabase(clanRouter, "leader", guarded).relocateStronghold(input))
        .success,
    ).toBe(false);
    expect(await db.query.village.findFirst()).toMatchObject({
      sector: 301,
      strongholdRelocatedAt: null,
    });
  });

  it("closes active and proposed trade routes together with relocation", async () => {
    const db = await getTestDatabase();
    await db.insert(tradeRoute).values(
      ["ACTIVE", "PROPOSED"].map((status, i) => ({
        id: `route-${i}`,
        villageIdA: "home",
        villageIdB: `other-${i}`,
        openPair: `home:other-${i}`,
        status: status as "ACTIVE" | "PROPOSED",
        proposedByVillageId: "home",
        path: [301, 400 + i],
        createdAt: new Date(),
      })),
    );
    expect(
      (await (await callerFor(clanRouter, "leader")).relocateStronghold(input)).success,
    ).toBe(true);
    expect(await db.query.tradeRoute.findMany()).toEqual([
      expect.objectContaining({
        status: "CLOSED",
        openPair: null,
        closedAt: expect.any(Date),
      }),
      expect.objectContaining({
        status: "CLOSED",
        openPair: null,
        closedAt: expect.any(Date),
      }),
    ]);
  });

  it("rolls back the move and its one-use allowance if route closure fails", async () => {
    const db = await getTestDatabase();
    await db.insert(tradeRoute).values({
      id: "route",
      villageIdA: "home",
      villageIdB: "other",
      status: "ACTIVE",
      proposedByVillageId: "home",
      path: [301, 400],
      createdAt: new Date(),
    });
    const guarded = inTransactions(db, (tx) =>
      failStatements(tx, tradeRoute, 1, { operations: ["update"] }),
    );
    await expect(
      callerForDatabase(clanRouter, "leader", guarded).relocateStronghold(input),
    ).rejects.toThrow();
    expect(await db.query.village.findFirst()).toMatchObject({
      sector: 301,
      strongholdRelocatedAt: null,
    });
    expect(
      await db.query.sector.findFirst({ where: eq(sector.sector, 301) }),
    ).toMatchObject({ villageId: "home" });
    expect(await db.query.tradeRoute.findFirst()).toMatchObject({ status: "ACTIVE" });
  });

  it.each(["PREPARING", "TRAVELLING"] as const)(
    "waits for %s caravans without closing agreements",
    async (status) => {
      const db = await getTestDatabase();
      await db.insert(tradeRoute).values({
        id: "route",
        villageIdA: "home",
        villageIdB: "other",
        status: "ACTIVE",
        proposedByVillageId: "home",
        path: [301, 400],
        createdAt: new Date(),
      });
      await db.insert(caravan).values({
        id: "cargo",
        routeId: "route",
        originVillageId: status === "PREPARING" ? "home" : "other",
        destinationVillageId: status === "PREPARING" ? "other" : "home",
        status,
        cargo: [],
        path: [301, 400],
        createdAt: new Date(),
      });
      const caller = await callerFor(clanRouter, "leader");
      expect((await caller.relocateStronghold(input)).success).toBe(false);
      expect(await db.query.tradeRoute.findFirst()).toMatchObject({ status: "ACTIVE" });
      expect(await db.query.village.findFirst()).toMatchObject({
        sector: 301,
        strongholdRelocatedAt: null,
      });
      await db.update(caravan).set({ status: "DELIVERED" });
      expect((await caller.relocateStronghold(input)).success).toBe(true);
    },
  );

  it("rejects stale trade and caravan paths while allowing routes from the new home", async () => {
    const db = await getTestDatabase();
    await db
      .insert(village)
      .values({ id: "other", name: "Partner", sector: 400, kageId: "other" });
    expect(
      (await (await callerFor(clanRouter, "leader")).relocateStronghold(input)).success,
    ).toBe(true);
    const route = {
      id: "route",
      villageIdA: "home",
      villageIdB: "other",
      status: "PROPOSED" as const,
      proposedByVillageId: "home",
      path: [301, 400],
      createdAt: new Date(),
    };
    expect((await insertTradeRoute(db, route)).rowsAffected).toBe(0);
    expect(
      (await insertTradeRoute(db, { ...route, path: [1500, 400] })).rowsAffected,
    ).toBe(1);
    const cargo = {
      id: "cargo",
      routeId: "route",
      originVillageId: "home",
      destinationVillageId: "other",
      cargo: [],
      path: [301, 400],
      now: new Date(),
    };
    expect((await insertCaravanWithinCapacity(db, cargo, 1)).rowsAffected).toBe(0);
    await db.update(tradeRoute).set({ status: "ACTIVE" });
    expect((await insertCaravanWithinCapacity(db, cargo, 1)).rowsAffected).toBe(0);
    expect(
      (await insertCaravanWithinCapacity(db, { ...cargo, path: [1500, 400] }, 1))
        .rowsAffected,
    ).toBe(1);
  });

  it("allows only the current outlaw faction leader", async () => {
    const member = await callerFor(clanRouter, "member");
    expect((await member.relocateStronghold(input)).success).toBe(false);
    const db = await getTestDatabase();
    await db
      .update(userData)
      .set({ isOutlaw: false })
      .where(eq(userData.userId, "leader"));
    expect(
      (await (await callerFor(clanRouter, "leader")).relocateStronghold(input)).success,
    ).toBe(false);
  });

  it("rejects a hideout, reserved sectors, invalid sectors and the current home", async () => {
    const caller = await callerFor(clanRouter, "leader");
    for (const destination of [MAP_RESERVED_SECTORS[0]!, 1_000_000, 301]) {
      expect(
        (await caller.relocateStronghold({ ...input, sector: destination })).success,
      ).toBe(false);
    }
    await (await getTestDatabase()).update(village).set({ type: "HIDEOUT" });
    expect((await caller.relocateStronghold(input)).success).toBe(false);
  });

  it.each(["settlement", "territory"])(
    "rejects an occupied %s without consuming relocation",
    async (kind) => {
      const db = await getTestDatabase();
      if (kind === "settlement")
        await db
          .insert(village)
          .values({ id: "other", name: "Other", sector: 1500, kageId: "other" });
      else await db.insert(sector).values({ sector: 1500, villageId: "other" });
      expect(
        (await (await callerFor(clanRouter, "leader")).relocateStronghold(input))
          .success,
      ).toBe(false);
      expect(
        await db.query.village.findFirst({ where: eq(village.id, "home") }),
      ).toMatchObject({ sector: 301, strongholdRelocatedAt: null });
      expect(
        await db.query.sector.findFirst({ where: eq(sector.sector, 301) }),
      ).toMatchObject({ shrineLevel: 3 });
    },
  );

  it.each(["direct", "ally", "destination", "world"])(
    "blocks %s war participation",
    async (kind) => {
      const db = await getTestDatabase();
      await db.insert(war).values({
        id: "conflict",
        attackerVillageId: kind === "direct" ? "home" : "other",
        defenderVillageId: "enemy",
        status: "ACTIVE",
        type: kind === "world" ? "WORLD_WAR" : "SECTOR_WAR",
        sector: kind === "destination" ? 1500 : 400,
      });
      if (kind === "ally") {
        await db.insert(war).values({
          id: "finished",
          attackerVillageId: "other",
          defenderVillageId: "enemy",
          status: "DRAW",
          type: "SECTOR_WAR",
        });
        await db.insert(warAlly).values([
          {
            id: "active-ally",
            warId: "conflict",
            villageId: "home",
            supportVillageId: "other",
            tokensPaid: 0,
          },
          {
            id: "past-ally",
            warId: "finished",
            villageId: "home",
            supportVillageId: "other",
            tokensPaid: 0,
          },
        ]);
      }
      expect(
        (await (await callerFor(clanRouter, "leader")).relocateStronghold(input))
          .success,
      ).toBe(false);
    },
  );

  it("allows exactly one concurrent relocation", async () => {
    const caller = await callerFor(clanRouter, "leader");
    const results = await Promise.all([
      caller.relocateStronghold(input),
      caller.relocateStronghold({ ...input, sector: 1501 }),
    ]);
    expect(results.filter((result) => result.success)).toHaveLength(1);
    const db = await getTestDatabase();
    const home = await db.query.village.findFirst();
    expect(
      await db.query.sector.findFirst({ where: eq(sector.sector, home!.sector) }),
    ).toMatchObject({ villageId: "home", shrineLevel: 3 });
  });

  it("includes captured sectors and homes without shrine rows in globe ownership", async () => {
    const db = await getTestDatabase();
    await db
      .insert(village)
      .values({ id: "other", name: "Other", sector: 1500, kageId: "other" });
    const result = await (await callerFor(villageRouter, "leader")).getSectorOwnerships(
      { onlyOwnWar: true },
    );
    expect(result.sectors).toEqual(
      expect.arrayContaining([
        { sector: 301, villageId: "home" },
        { sector: 302, villageId: "home" },
        { sector: 1500, villageId: "other" },
      ]),
    );
    expect(result.sectors.filter((entry) => entry.sector === 301)).toHaveLength(1);
  });
});
