import { afterEach, beforeEach, expect, it, vi } from "bun:test";
import { eq, sql } from "drizzle-orm";
import { getEquippedInventory } from "@/deltas/item";
import {
  COST_EXTRA_ITEM_SLOT,
  COST_EXTRA_JUTSU_SLOT,
  DURABILITY_MAX_DEFAULT,
} from "@/drizzle/constants";
import {
  bloodline,
  bloodrightOption,
  item,
  itemLoadout,
  jutsu,
  jutsuLoadout,
  skillTree,
  title,
  userData,
  userItem,
  userItemImbuement,
  userQueue,
  userSkill,
  userTitle,
} from "@/drizzle/schema";
import { effectiveMasteries } from "@/libs/mastery";
import { calcEnergy, calcMaxEnergy } from "@/libs/profile";
import { fetchMasterySources } from "@/queries/skillTree";
import { blackMarketRouter } from "@/server/api/routers/blackmarket";
import { bloodrightRouter } from "@/server/api/routers/bloodright";
import { itemRouter } from "@/server/api/routers/item";
import { staffRouter } from "@/server/api/routers/staff";
import type { DrizzleClient } from "@/server/db";
import { DamageTag } from "@/validators/combat";
import { makeEffect } from "../../../setup/combat";
import { insertItems, insertUserItems, insertUsers } from "../../../setup/factories";
import { queueEnergy } from "../../../setup/queues";
import { resetServerModuleStubs, stubProfile } from "../../../setup/serverModules";
import { beforeStatements, overrideQuery } from "../../../setup/statements";
import {
  callerFor,
  callerForDatabase,
  describeWithDatabase,
  getTestDatabase,
  resetTables,
} from "../../../setup/testDatabase";
import { countUserReads } from "../../../setup/userReads";

const userId = "cache-equipment-player";

describeWithDatabase("committed profile cache patches", () => {
  beforeEach(async () => {
    const db = await getTestDatabase();
    await resetTables(
      bloodrightOption,
      userTitle,
      title,
      userQueue,
      userItemImbuement,
      userSkill,
      skillTree,
      jutsu,
      jutsuLoadout,
      itemLoadout,
      userItem,
      item,
      userData,
      bloodline,
    );
    await insertUsers([
      {
        userId,
        level: 10,
        rank: "JONIN",
        occupation: "CRAFTING",
        money: 10000,
        bank: 200,
        reputationPoints: 100,
        seichiSilver: 300,
        ninjutsuMastery: 100,
      },
    ]);
    const effects = [
      {
        type: "increasemastery" as const,
        power: 15,
        masteryTypes: ["Ninjutsu" as const],
      },
    ];
    await db.insert(title).values({ id: "cache-title", name: "Cache title", effects });
    await db.insert(userTitle).values({ userId, titleId: "cache-title", effects });
    await insertItems([
      {
        id: "cache-armor",
        itemType: "ARMOR",
        slot: "CHEST",
        maxDurability: 100,
        cost: 1000,
        requiredNinjutsuMastery: 110,
        effects: [
          makeEffect("increasemastery", { masteryTypes: ["Ninjutsu"], power: 50 }),
          makeEffect("increasemaxpools", { poolsAffected: ["Energy"], power: 200 }),
        ],
      },
    ]);
    await insertUserItems([
      {
        id: "worn-armor",
        userId,
        itemId: "cache-armor",
        equipped: "CHEST",
        durability: 0,
      },
    ]);
    stubProfile("fetchUser", async (_client: unknown, id: string) =>
      db.query.userData.findFirst({ where: eq(userData.userId, id) }),
    );
  });

  afterEach(() => {
    resetServerModuleStubs();
    vi.restoreAllMocks();
  });

  it("returns the staff caller's post-unequip masteries and maximum energy", async () => {
    const db = await getTestDatabase();
    await db.update(userData).set({ role: "OWNER" }).where(eq(userData.userId, userId));
    const result = await (await callerFor(staffRouter, userId)).unequipAllGear();
    const saved = (await db.query.userData.findFirst({
      where: eq(userData.userId, userId),
    }))!;
    const sources = await fetchMasterySources(db, userId);
    expect(result).toMatchObject({
      success: true,
      userPatch: {
        items: [],
        effectiveMasteries: effectiveMasteries({ ...saved, ...sources }),
        maxEnergy: calcMaxEnergy({ ...saved, ...sources }),
      },
    });
    expect(sources.items).toEqual([]);
  });

  it("returns the emptied active jutsu loadout after a staff mass unequip", async () => {
    const db = await getTestDatabase();
    await db
      .insert(jutsuLoadout)
      .values({ id: "staff-loadout", userId, name: "Staff", jutsuIds: ["equipped"] });
    await db
      .update(userData)
      .set({ role: "OWNER", jutsuLoadout: "staff-loadout" })
      .where(eq(userData.userId, userId));
    const result = await (await callerFor(staffRouter, userId)).unequipAllJutsus();
    expect(result).toMatchObject({
      success: true,
      userPatch: { loadout: { jutsuIds: [] } },
    });
    expect((await db.query.jutsuLoadout.findFirst())?.jutsuIds).toEqual([]);
  });

  it("returns confirmed slot deltas without needing an optional cache read", async () => {
    const db = await getTestDatabase();
    const failingCacheRead = overrideQuery(db, "userData", {
      findFirst: () => Promise.reject(new Error("Cache read unavailable")),
    });
    const caller = callerForDatabase(blackMarketRouter, userId, failingCacheRead);
    const result = await caller.buyItemSlot();
    expect(result.success).toBe(true);
    expect(result.userDelta).toEqual({
      reputationPoints: -COST_EXTRA_ITEM_SLOT,
      extraItemSlots: 1,
    });
    const stored = await db.query.userData.findFirst({
      where: eq(userData.userId, userId),
    });
    expect(stored?.extraItemSlots).toBe(1);
    expect(stored?.reputationPoints).toBe(100 - COST_EXTRA_ITEM_SLOT);
  });

  it("returns repaired worn gear with title-unlocked mastery and energy capacity", async () => {
    const db = await getTestDatabase();
    const counted = countUserReads(db);
    const caller = callerForDatabase(itemRouter, userId, counted.client);
    const result = await caller.repair({ userItemId: "worn-armor" });
    expect(result.success).toBe(true);
    expect(counted.getReads()).toBe(1);
    if (!("userPatch" in result) || !result.userPatch)
      throw new Error("Missing repair patch");
    const stored = await db.query.userData.findFirst({
      where: eq(userData.userId, userId),
    });
    expect(result.userDelta?.money).toBe((stored?.money ?? 0) - 10000);
    expect(result.userDelta?.money).toBeLessThan(0);
    expect(result.userPatch.money).toBeUndefined();
    expect(result.userPatch.items!.map((row) => [row.id, row.durability])).toEqual([
      ["worn-armor", 100],
    ]);
    expect(result.userPatch.maxEnergy).toBe(calcEnergy(10) + 200);
    expect(result.userPatch.effectiveMasteries!.ninjutsuMastery).toBe(165);

    const rejected = await caller.repair({ userItemId: "worn-armor" });
    expect(rejected.success).toBe(false);
    expect("data" in rejected).toBe(false);
  });

  it("removes gear bonuses and retains collected title mastery after unequipping", async () => {
    const db = await getTestDatabase();
    await db
      .update(userItem)
      .set({ durability: 100 })
      .where(eq(userItem.id, "worn-armor"));
    const caller = await callerFor(itemRouter, userId);
    const result = await caller.unequipAllItems();
    expect(result.success).toBe(true);
    if (!("userPatch" in result) || !result.userPatch || !("items" in result.userPatch))
      throw new Error("Missing unequip patch");
    expect(result.userPatch.items).toEqual([]);
    expect(result.userPatch.maxEnergy).toBe(calcEnergy(10));
    expect(result.userPatch.effectiveMasteries!.ninjutsuMastery).toBe(115);
  });

  it.each(["repairAll", "useRepairItem", "useRepairAll"] as const)(
    "projects confirmed %s without a postwrite profile read",
    async (method) => {
      const db = await getTestDatabase();
      await insertItems([
        {
          id: "cache-repair-kit",
          name: "Cache repair kit",
          itemType: "CONSUMABLE",
          maxDurability: 0,
          destroyOnUse: true,
          effects: [makeEffect("repair", { power: 100 })],
        },
      ]);
      await insertUserItems([
        {
          id: "worn-kit",
          userId,
          itemId: "cache-repair-kit",
          equipped: "ITEM_1",
          quantity: 1,
        },
      ]);
      const counted = countUserReads(db);
      const caller = callerForDatabase(itemRouter, userId, counted.client);
      const result =
        method === "useRepairItem"
          ? await caller.useRepairItem({
              repairItemId: "worn-kit",
              targetItemId: "worn-armor",
            })
          : await caller[method]();
      expect(result.success).toBe(true);
      expect(counted.getReads()).toBe(1);
      expect(
        result.userPatch?.items?.find((row) => row.id === "worn-armor")?.durability,
      ).toBe(100);
      expect(result.userPatch?.effectiveMasteries?.ninjutsuMastery).toBe(165);
      expect(result.userPatch?.maxEnergy).toBe(calcEnergy(10) + 200);
      expect(result.userPatch?.items?.some((row) => row.id === "worn-kit")).toBe(
        method === "repairAll",
      );
      if (method !== "repairAll")
        expect(result).toMatchObject({
          inventoryChanges: [
            {
              id: "worn-kit",
              itemId: "cache-repair-kit",
              beforeQuantity: 1,
              quantity: 0,
            },
          ],
        });
      const stored = await db.query.userData.findFirst({
        where: eq(userData.userId, userId),
      });
      expect(result.userDelta?.money).toBe((stored?.money ?? 0) - 10000);
    },
  );

  it("refreshes partial bulk repairs instead of projecting the raced inventory", async () => {
    const db = await getTestDatabase();
    await insertItems([
      { id: "cache-second-armor", name: "Cache second armor", maxDurability: 100 },
    ]);
    await insertUserItems([
      { id: "second-armor", userId, itemId: "cache-second-armor", durability: 0 },
    ]);
    let movePromise: Promise<void> | undefined;
    const moveBeforeRepair = async () => {
      movePromise ??= db
        .update(userItem)
        .set({ storedAtHome: true, equipped: "NONE" })
        .where(eq(userItem.id, "worn-armor"))
        .then(() => {});
      await movePromise;
    };
    // Both parallel writes must await the inventory move, regardless of row order.
    const interleaved = beforeStatements(db, userItem, [
      moveBeforeRepair,
      moveBeforeRepair,
    ]);
    const counted = countUserReads(interleaved);
    const result = await callerForDatabase(
      itemRouter,
      userId,
      counted.client,
    ).repairAll();
    expect(result.success).toBe(true);
    expect(result.userPatch).toBeUndefined();
    expect(result.userDelta).toBeUndefined();
    expect(counted.getReads()).toBe(1);
    expect(
      (await db.query.userItem.findFirst({ where: eq(userItem.id, "worn-armor") }))
        ?.durability,
    ).toBe(0);
  });

  it.each([
    { equipped: "NONE" as const },
    { quantity: 2 },
    { level: 2 },
    { experience: 10 },
  ])(
    "rejects a repair when its projected ownership state changes: %j",
    async (change) => {
      const db = await getTestDatabase();
      const client = beforeStatements(db, userItem, [
        async () => {
          await db.update(userItem).set(change).where(eq(userItem.id, "worn-armor"));
        },
      ]);
      const result = await callerForDatabase(itemRouter, userId, client).repair({
        userItemId: "worn-armor",
      });
      expect(result.success).toBe(false);
      expect(result.userPatch).toBeUndefined();
      expect(result.userDelta).toBeUndefined();
      expect(
        (await db.query.userItem.findFirst({ where: eq(userItem.id, "worn-armor") }))
          ?.durability,
      ).toBe(0);
      expect(
        (await db.query.userData.findFirst({ where: eq(userData.userId, userId) }))
          ?.money,
      ).toBe(10000);
    },
  );

  it("reconciles when the initial worn-gear and target reads have different progression", async () => {
    const db = await getTestDatabase();
    const read = db.query.userData.findFirst.bind(db.query.userData);
    vi.spyOn(db.query.userData, "findFirst").mockImplementation((async (
      options: Parameters<typeof read>[0],
    ) => {
      const snapshot = await read(options);
      if (snapshot && "items" in snapshot && Array.isArray(snapshot.items)) {
        const worn = snapshot.items.find(
          (row: { id: string }) => row.id === "worn-armor",
        );
        if (worn) worn.level = 2;
      }
      return snapshot;
    }) as never);
    const result = await (await callerFor(itemRouter, userId)).repair({
      userItemId: "worn-armor",
    });
    expect(result.success).toBe(true);
    expect(result.userPatch).toBeUndefined();
    expect(result.userDelta).toBeUndefined();
    const saved = await db.query.userItem.findFirst({
      where: eq(userItem.id, "worn-armor"),
    });
    expect(saved).toMatchObject({ level: 1, durability: 100 });
  });

  it("rolls back a repair when its worn kit changes slots before consumption", async () => {
    const db = await getTestDatabase();
    await insertItems([
      {
        id: "cache-repair-kit",
        name: "Cache repair kit",
        itemType: "CONSUMABLE",
        maxDurability: 0,
        destroyOnUse: true,
        effects: [makeEffect("repair", { power: 100 })],
      },
    ]);
    await insertUserItems([
      {
        id: "worn-kit",
        userId,
        itemId: "cache-repair-kit",
        equipped: "ITEM_1",
        quantity: 2,
      },
    ]);
    const client = beforeStatements(db, userItem, [
      async () => {},
      async () => {
        await db
          .update(userItem)
          .set({ equipped: "NONE" })
          .where(eq(userItem.id, "worn-kit"));
      },
    ]);
    const result = await callerForDatabase(itemRouter, userId, client).useRepairItem({
      repairItemId: "worn-kit",
      targetItemId: "worn-armor",
    });
    expect(result.success).toBe(false);
    expect(result.userPatch).toBeUndefined();
    expect(
      (await db.query.userItem.findFirst({ where: eq(userItem.id, "worn-armor") }))
        ?.durability,
    ).toBe(0);
    expect(
      (await db.query.userItem.findFirst({ where: eq(userItem.id, "worn-kit") }))
        ?.quantity,
    ).toBe(2);
  });

  it.each([
    ["moved home", { storedAtHome: true }],
    ["listed in an auction", { isInAuction: true }],
    ["crafting", { craftingFinishedAt: new Date(Date.now() + 3_600_000) }],
    ["imbuing", undefined],
  ] as const)(
    "leaves gear unequipped when it is %s between the loadout snapshot and the write",
    async (_, change) => {
      const db = await getTestDatabase();
      await db
        .update(userItem)
        .set({ durability: 100, equipped: "NONE" })
        .where(eq(userItem.id, "worn-armor"));
      await db.insert(itemLoadout).values({
        id: "cache-loadout",
        userId,
        name: "Cache",
        itemData: [{ userItemId: "worn-armor", itemId: "cache-armor", slot: "CHEST" }],
      });
      const client = beforeStatements(
        db,
        userItem,
        [
          async () => {
            if (change)
              await db
                .update(userItem)
                .set(change)
                .where(eq(userItem.id, "worn-armor"));
            else
              await db.insert(userItemImbuement).values({
                id: "busy-imbuement",
                userItemId: "worn-armor",
                imbuementItemId: "cache-armor",
                craftingFinishedAt: new Date(Date.now() + 3_600_000),
              });
          },
        ],
        { operations: ["update"] },
      );
      await callerForDatabase(itemRouter, userId, client).selectItemLoadout({
        id: "cache-loadout",
      });
      expect(
        (await db.query.userItem.findFirst({ where: eq(userItem.id, "worn-armor") }))
          ?.equipped,
      ).toBe("NONE");
    },
  );

  it.each([
    ["moved home", { storedAtHome: true }],
    ["imbuing", undefined],
  ] as const)(
    "auto-equip leaves gear unequipped when it is %s after the snapshot",
    async (_, change) => {
      const db = await getTestDatabase();
      await db
        .update(userItem)
        .set({ durability: 100, equipped: "NONE" })
        .where(eq(userItem.id, "worn-armor"));
      const client = beforeStatements(
        db,
        userItem,
        [
          async () => {
            if (change)
              await db
                .update(userItem)
                .set(change)
                .where(eq(userItem.id, "worn-armor"));
            else
              await db.insert(userItemImbuement).values({
                id: "busy-imbuement",
                userItemId: "worn-armor",
                imbuementItemId: "cache-armor",
                craftingFinishedAt: new Date(Date.now() + 3_600_000),
              });
          },
        ],
        { operations: ["update"] },
      );
      await callerForDatabase(itemRouter, userId, client).autoEquipOptimal();
      expect(
        (await db.query.userItem.findFirst({ where: eq(userItem.id, "worn-armor") }))
          ?.equipped,
      ).toBe("NONE");
    },
  );

  it("reuses the loadout's committed slots without another profile read", async () => {
    const db = await getTestDatabase();
    await db
      .update(userItem)
      .set({ durability: 100, equipped: "NONE" })
      .where(eq(userItem.id, "worn-armor"));
    await db.insert(itemLoadout).values({
      id: "cache-loadout",
      userId,
      name: "Cache",
      itemData: [{ userItemId: "worn-armor", itemId: "cache-armor", slot: "CHEST" }],
    });
    const before = await db.select().from(userItem).where(eq(userItem.userId, userId));
    const reads = vi.spyOn(db.query.userData, "findFirst");
    const result = await (await callerFor(itemRouter, userId)).selectItemLoadout({
      id: "cache-loadout",
    });
    expect(result.success).toBe(true);
    // One user read carries the mastery sources before writes; it is not repeated.
    expect(reads).toHaveBeenCalledTimes(1);
    expect(result.userPatch?.itemLoadout).toBe("cache-loadout");
    expect(result.userPatch?.items?.map((row) => row.equipped)).toEqual(["CHEST"]);
    expect(
      getEquippedInventory(before, result.equipmentChanges)?.map(
        ({ id, equipped }) => ({ id, equipped }),
      ),
    ).toEqual(
      (await db.select().from(userItem).where(eq(userItem.userId, userId))).map(
        ({ id, equipped }) => ({ id, equipped }),
      ),
    );
    expect(result.userPatch?.maxEnergy).toBe(calcEnergy(10) + 200);
    expect(result.userPatch?.effectiveMasteries?.ninjutsuMastery).toBe(165);
  });

  it("withholds inventory slots when the committed loadout readback exposes a changed stack", async () => {
    const db = await getTestDatabase();
    await db
      .update(userItem)
      .set({ durability: 100, equipped: "NONE" })
      .where(eq(userItem.id, "worn-armor"));
    await db.insert(itemLoadout).values({
      id: "cache-loadout",
      userId,
      name: "Cache",
      itemData: [{ userItemId: "worn-armor", itemId: "cache-armor", slot: "CHEST" }],
    });
    const client = beforeStatements(db, userItem, [
      async () => {
        await db
          .update(userItem)
          .set({ quantity: 2 })
          .where(eq(userItem.id, "worn-armor"));
      },
    ]);
    const result = await callerForDatabase(
      itemRouter,
      userId,
      client,
    ).selectItemLoadout({ id: "cache-loadout" });
    expect(result.success).toBe(true);
    expect(result.equipmentChanges).toBeUndefined();
    expect(result.userPatch?.items?.[0]?.quantity).toBe(2);
  });

  it("keeps reconciliation when the loadout pointer write cannot confirm the user", async () => {
    const db = await getTestDatabase();
    await db
      .insert(itemLoadout)
      .values({ id: "cache-loadout", userId, name: "Cache", itemData: [] });
    const client = beforeStatements(db, userData, [
      async () => {
        await db.delete(userData).where(eq(userData.userId, userId));
      },
    ]);
    const result = await callerForDatabase(
      itemRouter,
      userId,
      client,
    ).selectItemLoadout({ id: "cache-loadout" });
    expect(result.success).toBe(true);
    expect(result.userPatch).toBeUndefined();
  });

  it("does not read the profile again when nothing is equipped", async () => {
    const db = await getTestDatabase();
    await db
      .update(userItem)
      .set({ equipped: "NONE" })
      .where(eq(userItem.id, "worn-armor"));
    const reads = vi.spyOn(db.query.userData, "findFirst");
    const caller = await callerFor(itemRouter, userId);
    const result = await caller.unequipAllItems();
    expect(result).toMatchObject({ success: true, userPatch: {} });
    expect(reads).toHaveBeenCalledTimes(1);
  });

  it("auto-equips title-unlocked purchases and preserves hidden worn gear without a readback", async () => {
    const db = await getTestDatabase();
    await db
      .update(userData)
      .set({ villageId: "cache-home" })
      .where(eq(userData.userId, userId));
    await db.update(item).set({ hidden: true }).where(eq(item.id, "cache-armor"));
    await db
      .update(userItem)
      .set({ durability: 100 })
      .where(eq(userItem.id, "worn-armor"));
    await insertItems([
      {
        id: "cache-purchased",
        name: "Cache purchased armor",
        itemType: "ARMOR",
        slot: "HEAD",
        inShop: true,
        cost: 40,
        repsCost: 2,
        seichiSilverCost: 3,
        maxDurability: 500,
        requiredNinjutsuMastery: 160,
        effects: [
          makeEffect("increasemastery", { masteryTypes: ["Ninjutsu"], power: 25 }),
          makeEffect("increasemaxpools", {
            poolsAffected: ["Energy"],
            power: 100,
            powerPerLevel: 1,
          }),
        ],
      },
    ]);
    const counted = countUserReads(db);
    const result = await callerForDatabase(itemRouter, userId, counted.client).buy({
      itemId: "cache-purchased",
      villageId: "cache-home",
      stack: 1,
    });
    expect(result.success).toBe(true);
    // Only the initial equipment snapshot and independent quest snapshot read userData.
    expect(counted.getReads()).toBe(2);
    expect(result.userDelta).toEqual({
      money: -40,
      reputationPoints: -2,
      seichiSilver: -3,
    });
    const purchased = result.userPatch?.items?.find(
      (row) => row.itemId === "cache-purchased",
    );
    expect(purchased?.equipped).toBe("HEAD");
    expect(purchased?.durability).toBe(DURABILITY_MAX_DEFAULT);
    expect(purchased?.level).toBe(1);
    expect(result.userPatch?.items?.some((row) => row.id === "worn-armor")).toBe(true);
    expect(result.userPatch?.maxEnergy).toBe(calcEnergy(10) + 301);
    expect(result.userPatch?.effectiveMasteries?.ninjutsuMastery).toBe(190);
    const stored = await db.query.userItem.findFirst({
      where: eq(userItem.itemId, "cache-purchased"),
      with: { item: true, imbuements: { with: { item: true } } },
    });
    expect(purchased).toEqual(stored);
  });

  it("keeps purchase refreshes when queued training makes equipment projection unsafe", async () => {
    const db = await getTestDatabase();
    await db
      .update(userData)
      .set({ villageId: "cache-home" })
      .where(eq(userData.userId, userId));
    await queueEnergy(userId, [{ stat: "offence", energy: 10 }]);
    await insertItems([
      {
        id: "cache-purchased",
        name: "Cache purchased armor",
        itemType: "ARMOR",
        slot: "HEAD",
        inShop: true,
        cost: 40,
      },
    ]);
    const result = await (await callerFor(itemRouter, userId)).buy({
      itemId: "cache-purchased",
      villageId: "cache-home",
      stack: 1,
    });
    expect(result.success).toBe(true);
    expect(result.userPatch).toBeUndefined();
    expect(result.userDelta).toBeUndefined();
  });

  it("returns confirmed slot deltas without a postwrite user read", async () => {
    const db = await getTestDatabase();
    await db
      .update(userData)
      .set({
        reputationPoints: sql`${userData.reputationPoints} + 7`,
        extraItemSlots: 2,
      })
      .where(eq(userData.userId, userId));
    const reads = vi.spyOn(db.query.userData, "findFirst");
    const caller = await callerFor(blackMarketRouter, userId);
    const result = await caller.buyItemSlot();
    expect(result.success).toBe(true);
    expect(result.userDelta).toEqual({
      reputationPoints: -COST_EXTRA_ITEM_SLOT,
      extraItemSlots: 1,
    });
    expect(reads).toHaveBeenCalledTimes(1);
    const stored = await db.query.userData.findFirst({
      where: eq(userData.userId, userId),
    });
    expect(stored).toMatchObject({
      reputationPoints: 107 - COST_EXTRA_ITEM_SLOT,
      extraItemSlots: 3,
    });
  });

  it("keeps full refreshes for pending energy queue settlement", async () => {
    await queueEnergy(userId, [{ stat: "offence", energy: 10 }]);
    const caller = await callerFor(blackMarketRouter, userId);
    expect((await caller.buyItemSlot()).userDelta).toBeUndefined();
    const repaired = await (await callerFor(itemRouter, userId)).repair({
      userItemId: "worn-armor",
    });
    expect(repaired.success).toBe(true);
    expect(repaired.userPatch).toBeUndefined();
    expect(repaired.userDelta).toBeUndefined();
  });

  it("prevents slot purchases from spending the same reputation snapshot twice", async () => {
    const db = await getTestDatabase();
    const caller = await callerFor(blackMarketRouter, userId);
    for (const [endpoint, cost, field] of [
      ["buyItemSlot", COST_EXTRA_ITEM_SLOT, "extraItemSlots"],
      ["buyJutsuSlot", COST_EXTRA_JUTSU_SLOT, "extraJutsuSlots"],
    ] as const) {
      await db
        .update(userData)
        .set({ reputationPoints: cost, [field]: 0 })
        .where(eq(userData.userId, userId));
      const snapshot = await db.query.userData.findFirst({
        where: eq(userData.userId, userId),
      });
      stubProfile("fetchUser", async () => snapshot);
      const results = await Promise.all([caller[endpoint](), caller[endpoint]()]);
      expect(results.filter((result) => result.success)).toHaveLength(1);
      const stored = await db.query.userData.findFirst({
        where: eq(userData.userId, userId),
      });
      expect(stored?.reputationPoints).toBe(0);
      expect(stored?.[field]).toBe(1);
    }
  });

  it("allows concurrent funded slot purchases and reports each confirmed increment", async () => {
    const db = await getTestDatabase();
    const caller = await callerFor(blackMarketRouter, userId);
    for (const [endpoint, cost, field] of [
      ["buyItemSlot", COST_EXTRA_ITEM_SLOT, "extraItemSlots"],
      ["buyJutsuSlot", COST_EXTRA_JUTSU_SLOT, "extraJutsuSlots"],
    ] as const) {
      await db
        .update(userData)
        .set({ reputationPoints: cost * 2, [field]: 0 })
        .where(eq(userData.userId, userId));
      const snapshot = await db.query.userData.findFirst({
        where: eq(userData.userId, userId),
      });
      stubProfile("fetchUser", async () => snapshot);
      const results = await Promise.all([caller[endpoint](), caller[endpoint]()]);
      expect(results.every((result) => result.success)).toBe(true);
      for (const result of results)
        expect(result.userDelta).toEqual({ reputationPoints: -cost, [field]: 1 });
      const stored = await db.query.userData.findFirst({
        where: eq(userData.userId, userId),
      });
      expect(stored?.reputationPoints).toBe(0);
      expect(stored?.[field]).toBe(2);
    }
  });

  it("returns confirmed Bloodright deltas and guarded arrays without another user read", async () => {
    const db = await getTestDatabase();
    await db.insert(bloodline).values({
      id: "cache-line",
      name: "Cache Line",
      rank: "D",
      image: "",
      description: "Fixture",
      effects: [],
    });
    await db
      .update(userData)
      .set({ bloodlineId: "cache-line" })
      .where(eq(userData.userId, userId));
    const damage = DamageTag.parse({ power: 20 });
    await db.insert(jutsu).values({
      id: "cache-br-jutsu",
      name: "Cache BR Jutsu",
      battleDescription: "Cache BR Jutsu",
      target: "OPPONENT",
      range: 3,
      requiredRank: "STUDENT",
      jutsuType: "BLOODLINE",
      image: "",
      description: "Fixture",
      effects: [damage],
      bloodlineId: "cache-line",
    });
    await db.insert(bloodrightOption).values({
      id: "cache-tier",
      name: "Cache Option",
      description: "Fixture",
      bloodlineId: "cache-line",
      jutsuId: "cache-br-jutsu",
      seichiSilverCost: 100,
      hidden: false,
      changes: [{ tagIndex: 0, tag: damage, field: "power", mode: "FLAT", value: 1 }],
    });
    let requiresUserRefresh = false;
    stubProfile("fetchUpdatedUser", async ({ client }: { client: DrizzleClient }) => ({
      user: await client.query.userData.findFirst({
        where: eq(userData.userId, userId),
      }),
      requiresUserRefresh,
    }));
    const counted = countUserReads(db);
    const caller = callerForDatabase(bloodrightRouter, userId, counted.client);
    const purchased = await caller.purchase({ optionId: "cache-tier" });
    expect(purchased.userPatch).toEqual({
      bloodright: [{ optionId: "cache-tier", cost: 100 }],
    });
    expect(purchased.userDelta).toEqual({ bloodrightSpent: 100, seichiSilver: -100 });
    expect(counted.getReads()).toBe(1);
    const refunded = await caller.refund({ optionId: "cache-tier" });
    expect(refunded.userPatch).toEqual({ bloodright: [] });
    expect(refunded.userDelta).toEqual({ bloodrightSpent: -100, seichiSilver: 100 });
    expect(counted.getReads()).toBe(2);
    await caller.purchase({ optionId: "cache-tier" });
    const reset = await caller.reset();
    const stored = await db.query.userData.findFirst({
      where: eq(userData.userId, userId),
    });
    expect(reset.userPatch).toEqual({
      bloodright: [],
      bloodrightSpent: 0,
      monthlySkillResets: stored?.monthlySkillResets,
    });
    expect(reset.userDelta).toEqual({ seichiSilver: 100 });
    expect(reset.userPatch?.monthlySkillResets?.count).toBe(1);
    expect(counted.getReads()).toBe(4);
    expect(stored?.seichiSilver).toBe(300);
    requiresUserRefresh = true;
    expect(
      (await caller.purchase({ optionId: "cache-tier" })).userDelta,
    ).toBeUndefined();
    expect((await caller.refund({ optionId: "cache-tier" })).userDelta).toBeUndefined();
    await caller.purchase({ optionId: "cache-tier" });
    expect((await caller.reset()).userDelta).toBeUndefined();
  });

  it("rejects a changed invested amount before confirming a Bloodright reset refund", async () => {
    const db = await getTestDatabase();
    await db
      .update(userData)
      .set({
        bloodright: [{ optionId: "cache-tier", cost: 100 }],
        bloodrightSpent: 100,
      })
      .where(eq(userData.userId, userId));
    stubProfile("fetchUpdatedUser", async () => ({
      user: await db.query.userData.findFirst({ where: eq(userData.userId, userId) }),
      requiresUserRefresh: false,
    }));
    const client = beforeStatements(db, userData, [
      async () => {
        await db
          .update(userData)
          .set({ bloodrightSpent: 101 })
          .where(eq(userData.userId, userId));
      },
    ]);
    const result = await callerForDatabase(bloodrightRouter, userId, client).reset();
    expect(result.success).toBe(false);
    expect(result.userDelta).toBeUndefined();
    const stored = await db.query.userData.findFirst({
      where: eq(userData.userId, userId),
    });
    expect(stored?.seichiSilver).toBe(300);
    expect(stored?.bloodrightSpent).toBe(101);
    expect(stored?.bloodright).toEqual([{ optionId: "cache-tier", cost: 100 }]);
  });
});
