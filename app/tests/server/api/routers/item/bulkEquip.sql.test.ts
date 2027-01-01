import { beforeEach, expect, it } from "bun:test";
import { eq, inArray } from "drizzle-orm";
import {
  huntingSession,
  item,
  itemLoadout,
  userData,
  userItem,
} from "@/drizzle/schema";
import { itemRouter } from "@/server/api/routers/item";
import { insertItems, insertUserItems, insertUsers } from "../../../../setup/factories";
import { beforeStatements, beforeTransaction } from "../../../../setup/statements";
import {
  callerFor,
  callerForDatabase,
  describeWithDatabase,
  getTestDatabase,
  recordQueries,
  resetTables,
} from "../../../../setup/testDatabase";

const userId = "bulk-equip-player";
const loadoutId = "bulk-equip-loadout";

const slots = async () =>
  Object.fromEntries(
    (
      await (
        await getTestDatabase()
      ).query.userItem.findMany({ where: eq(userItem.userId, userId) })
    ).map((row) => [row.id, row.equipped]),
  );

/** Admit a hunting encounter, which takes ownership of the carried inventory. */
const startHunt = async () =>
  (await getTestDatabase()).insert(huntingSession).values({
    userId,
    id: "bulk-equip-hunt",
    habitatId: "habitat",
    contractId: "contract",
    sector: 1,
    battleId: "bulk-equip-battle",
    startedAt: new Date(),
  });

const byId = <T extends { id: string }>(rows: T[] | undefined) =>
  [...(rows ?? [])].sort((a, b) => a.id.localeCompare(b.id));

const itemUpdates = (statements: string[]) =>
  statements.filter((statement) => /^\s*update\s+`UserItem`/i.test(statement));

describeWithDatabase("bulk item equipment", () => {
  beforeEach(async () => {
    await resetTables(huntingSession, itemLoadout, userItem, item, userData);
    await insertUsers([
      {
        userId,
        username: "BulkEquip",
        level: 10,
        status: "AWAKE",
        itemLoadout: loadoutId,
      },
    ]);
    await insertItems([
      { id: "helmet", itemType: "ARMOR", slot: "HEAD", cost: 300 },
      { id: "boots", itemType: "ARMOR", slot: "FEET", cost: 200 },
      { id: "cheap-boots", itemType: "ARMOR", slot: "FEET", cost: 10 },
      { id: "belt", itemType: "ARMOR", slot: "WAIST", cost: 100 },
      { id: "cape", itemType: "ARMOR", slot: "CHEST", cost: 50, hidden: true },
    ]);
    await insertUserItems([
      { id: "worn-helmet", userId, itemId: "helmet", equipped: "HEAD" },
      { id: "worn-cape", userId, itemId: "cape", equipped: "CHEST" },
      { id: "spare-boots", userId, itemId: "boots" },
      { id: "spare-cheap-boots", userId, itemId: "cheap-boots" },
      { id: "spare-belt", userId, itemId: "belt" },
    ]);
    await (await getTestDatabase()).insert(itemLoadout).values({
      id: loadoutId,
      userId,
      itemData: [{ userItemId: "worn-helmet", itemId: "helmet", slot: "HEAD" }],
      hotkeys: {},
    });
  });

  it("unequips every worn row in one statement and reports the cleared loadout", async () => {
    const api = await callerFor(itemRouter, userId);
    const measured = await recordQueries(() => api.unequipAllItems());
    expect(measured.result).toMatchObject({
      success: true,
      clearedLoadoutId: loadoutId,
    });
    expect(byId(measured.result.equipmentChanges)).toEqual([
      { id: "worn-cape", equipped: "NONE", beforeEquipped: "CHEST" },
      { id: "worn-helmet", equipped: "NONE", beforeEquipped: "HEAD" },
    ]);
    expect(itemUpdates(measured.statements)).toHaveLength(1);
    expect(await slots()).toMatchObject({ "worn-helmet": "NONE", "worn-cape": "NONE" });
    const loadout = await (await getTestDatabase()).query.itemLoadout.findFirst({
      where: eq(itemLoadout.id, loadoutId),
    });
    expect(loadout?.itemData).toEqual([]);
  });

  it("confirms that no loadout changed when the active loadout is already empty", async () => {
    await (await getTestDatabase())
      .update(itemLoadout)
      .set({ itemData: [] })
      .where(eq(itemLoadout.id, loadoutId));
    const api = await callerFor(itemRouter, userId);
    expect(await api.unequipAllItems()).toMatchObject({
      success: true,
      clearedLoadoutId: null,
    });
  });

  it("withholds the projection when a worn row enters an auction before the write", async () => {
    const db = await getTestDatabase();
    const auctionFirst = beforeStatements(db, userItem, [
      () =>
        db
          .update(userItem)
          .set({ isInAuction: true })
          .where(eq(userItem.id, "worn-cape")),
    ]);
    const api = callerForDatabase(itemRouter, userId, auctionFirst);
    const result = await api.unequipAllItems();
    expect(result.success).toBe(false);
    expect(result).not.toHaveProperty("equipmentChanges");
    expect(result).not.toHaveProperty("userPatch");
    expect(result.isPartiallySaved).toBe(true);
    expect(await slots()).toMatchObject({
      "worn-helmet": "NONE",
      "worn-cape": "CHEST",
    });
  });

  it("rejects unequip-all without saving once a hunting battle owns the inventory", async () => {
    const db = await getTestDatabase();
    const huntFirst = beforeStatements(db, userItem, [startHunt]);
    const api = callerForDatabase(itemRouter, userId, huntFirst);
    const result = await api.unequipAllItems();
    expect(result.success).toBe(false);
    expect(result.isPartiallySaved).toBe(false);
    expect(await slots()).toMatchObject({
      "worn-helmet": "HEAD",
      "worn-cape": "CHEST",
    });
  });

  /** Six worn potions, all in the active loadout, whose list is not in slot order. */
  const wearSix = async () => {
    const db = await getTestDatabase();
    const potions = ([1, 2, 3, 4, 5, 6] as const).map((place) => ({
      id: `potion-${place}`,
      itemId: `potion-${place}`,
      slot: `ITEM_${place}` as const,
    }));
    await insertItems(
      potions.map(({ itemId }) => ({
        id: itemId,
        name: itemId,
        itemType: "CONSUMABLE",
      })),
    );
    await insertUserItems(
      potions.map(({ id, itemId, slot }) => ({ id, itemId, userId, equipped: slot })),
    );
    const saved = potions.map(({ id, itemId, slot }) => ({
      userItemId: id,
      itemId,
      slot,
    }));
    await db
      .update(itemLoadout)
      .set({ itemData: [...saved].reverse() })
      .where(eq(itemLoadout.id, loadoutId));
    return saved;
  };

  it("takes the sixth pouch item out of an older loadout and says so once", async () => {
    const db = await getTestDatabase();
    const saved = await wearSix();
    const api = await callerFor(itemRouter, userId);
    expect(await api.selectItemLoadout({ id: loadoutId })).toMatchObject({
      success: true,
      message:
        "Loadout selected. Removed from this loadout: potion-6. The battle pouch now holds 5 items besides an accessory",
    });
    expect(await slots()).toMatchObject({ "potion-5": "ITEM_5", "potion-6": "NONE" });
    const kept = await db.query.itemLoadout.findFirst({
      where: eq(itemLoadout.id, loadoutId),
    });
    expect(kept?.itemData).toEqual(saved.slice(0, 5).reverse());
    expect(await api.selectItemLoadout({ id: loadoutId })).toMatchObject({
      success: true,
      message: "Loadout selected",
    });
  });

  it("names a sixth item taken off from outside once and keeps the rest of the loadout", async () => {
    const db = await getTestDatabase();
    const saved = await wearSix();
    const api = await callerFor(itemRouter, userId);
    // Still worn, so nothing has happened yet.
    expect((await api.trimItemLoadout()).removedFromPouch).toBeUndefined();
    await db
      .update(userItem)
      .set({ equipped: "NONE" })
      .where(eq(userItem.id, "potion-6"));
    expect(await api.trimItemLoadout()).toMatchObject({
      success: true,
      removedFromPouch: ["potion-6"],
    });
    const kept = await db.query.itemLoadout.findFirst({
      where: eq(itemLoadout.id, loadoutId),
    });
    expect(kept?.itemData).toEqual(saved.slice(0, 5).reverse());
    expect((await api.trimItemLoadout()).removedFromPouch).toBeUndefined();
  });

  it("names the sixth item even if one of the others can no longer be equipped", async () => {
    const db = await getTestDatabase();
    await wearSix();
    await db
      .update(userItem)
      .set({ equipped: "NONE" })
      .where(eq(userItem.id, "potion-6"));
    await db.update(item).set({ requiredLevel: 90 }).where(eq(item.id, "potion-1"));
    const api = await callerFor(itemRouter, userId);
    expect((await api.trimItemLoadout()).removedFromPouch).toEqual(["potion-6"]);
  });

  it("names nothing when another tab saved the selected loadout first", async () => {
    const db = await getTestDatabase();
    const saved = await wearSix();
    const savedFirst = beforeStatements(
      db,
      itemLoadout,
      [
        () =>
          db
            .update(itemLoadout)
            .set({ itemData: saved.slice(1) })
            .where(eq(itemLoadout.id, loadoutId)),
      ],
      { operations: ["update"] },
    );
    const result = await callerForDatabase(
      itemRouter,
      userId,
      savedFirst,
    ).selectItemLoadout({ id: loadoutId });
    expect(result).toMatchObject({ success: true, message: "Loadout selected" });
    const kept = await db.query.itemLoadout.findFirst({
      where: eq(itemLoadout.id, loadoutId),
    });
    expect(kept?.itemData).toEqual(saved.slice(1));
  });

  it("refuses a sixth pouch item equipped from two tabs at once", async () => {
    const db = await getTestDatabase();
    await wearSix();
    await db
      .update(userItem)
      .set({ equipped: "NONE" })
      .where(inArray(userItem.id, ["potion-5", "potion-6"]));
    const otherTabFirst = beforeStatements(
      db,
      userItem,
      [
        () =>
          db
            .update(userItem)
            .set({ equipped: "ITEM_5" })
            .where(eq(userItem.id, "potion-5")),
      ],
      { operations: ["update"] },
    );
    const api = callerForDatabase(itemRouter, userId, otherTabFirst);
    const result = await api.toggleEquip({ userItemId: "potion-6", slot: "ITEM_6" });
    expect(result.success).toBe(false);
    expect(await slots()).toMatchObject({ "potion-5": "ITEM_5", "potion-6": "NONE" });
    // Trading one for another and taking one off still work with a full pouch.
    const calm = await callerFor(itemRouter, userId);
    expect(
      await calm.toggleEquip({ userItemId: "potion-6", slot: "ITEM_2" }),
    ).toMatchObject({ success: true });
    expect(
      await calm.toggleEquip({ userItemId: "potion-6", slot: "ITEM_2" }),
    ).toMatchObject({ success: true });
    expect(await slots()).toMatchObject({ "potion-2": "NONE", "potion-6": "NONE" });
  });

  it("puts a purchase in the backpack when another tab filled the pouch first", async () => {
    const db = await getTestDatabase();
    await wearSix();
    await db
      .update(userItem)
      .set({ equipped: "NONE" })
      .where(inArray(userItem.id, ["potion-5", "potion-6"]));
    await insertItems([
      { id: "flask", name: "flask", itemType: "CONSUMABLE", cost: 1, inShop: true },
    ]);
    await db.update(userData).set({ money: 1000 }).where(eq(userData.userId, userId));
    // After the purchase chose its slot, before it is paid and delivered.
    const otherTabFirst = beforeTransaction(db, async () => {
      await db
        .update(userItem)
        .set({ equipped: "ITEM_5" })
        .where(eq(userItem.id, "potion-5"));
    });
    const buy = { itemId: "flask", stack: 1, villageId: null };
    const api = callerForDatabase(itemRouter, userId, otherTabFirst);
    expect(await api.buy(buy)).toMatchObject({ success: true });
    const flask = async () =>
      (await db.query.userItem.findMany({ where: eq(userItem.itemId, "flask") })).map(
        (row) => row.equipped,
      );
    expect(await flask()).toEqual(["NONE"]);
    // With room again the next one is worn at once.
    await db
      .update(userItem)
      .set({ equipped: "NONE" })
      .where(eq(userItem.id, "potion-5"));
    expect(await (await callerFor(itemRouter, userId)).buy(buy)).toMatchObject({
      success: true,
    });
    expect((await flask()).filter((slot) => slot !== "NONE")).toHaveLength(1);
  });

  it("keeps a loadout entry whose item goes home while the trim runs", async () => {
    const db = await getTestDatabase();
    const saved = await wearSix();
    await db
      .update(userItem)
      .set({ equipped: "NONE" })
      .where(eq(userItem.id, "potion-6"));
    const storedFirst = beforeStatements(
      db,
      itemLoadout,
      [
        () =>
          db
            .update(userItem)
            .set({ storedAtHome: true })
            .where(eq(userItem.id, "potion-6")),
      ],
      { operations: ["update"] },
    );
    const api = callerForDatabase(itemRouter, userId, storedFirst);
    expect((await api.trimItemLoadout()).removedFromPouch).toBeUndefined();
    const kept = await db.query.itemLoadout.findFirst({
      where: eq(itemLoadout.id, loadoutId),
    });
    expect(kept?.itemData).toHaveLength(saved.length);
  });

  it("takes no payment when neither the pouch nor the backpack has room", async () => {
    const db = await getTestDatabase();
    await wearSix();
    await db.delete(userItem).where(eq(userItem.id, "potion-6"));
    await db
      .update(userItem)
      .set({ equipped: "NONE" })
      .where(eq(userItem.id, "potion-5"));
    await insertItems([
      { id: "flask", name: "flask", itemType: "CONSUMABLE", cost: 1, inShop: true },
      { id: "charm", name: "charm", itemType: "CONSUMABLE" },
    ]);
    await insertUserItems(
      Array.from({ length: 400 }, (_, index) => ({
        id: `charm-${index}`,
        itemId: "charm",
        userId,
      })),
    );
    await db.update(userData).set({ money: 1000 }).where(eq(userData.userId, userId));
    const otherTabFirst = beforeTransaction(db, async () => {
      await db
        .update(userItem)
        .set({ equipped: "ITEM_5" })
        .where(eq(userItem.id, "potion-5"));
    });
    const result = await callerForDatabase(itemRouter, userId, otherTabFirst).buy({
      itemId: "flask",
      stack: 1,
      villageId: null,
    });
    expect(result.success).toBe(false);
    const buyer = await db.query.userData.findFirst({
      where: eq(userData.userId, userId),
    });
    expect(buyer?.money).toBe(1000);
    expect(
      await db.query.userItem.findMany({ where: eq(userItem.itemId, "flask") }),
    ).toEqual([]);
  });

  it("auto-equips nothing when another tab filled the pouch first", async () => {
    const db = await getTestDatabase();
    await wearSix();
    await db
      .update(userItem)
      .set({ equipped: "NONE" })
      .where(inArray(userItem.id, ["potion-5", "potion-6"]));
    const otherTabFirst = beforeStatements(
      db,
      userItem,
      [
        () =>
          db
            .update(userItem)
            .set({ equipped: "ITEM_6" })
            .where(eq(userItem.id, "potion-6")),
      ],
      { operations: ["update"] },
    );
    const result = await callerForDatabase(
      itemRouter,
      userId,
      otherTabFirst,
    ).autoEquipOptimal();
    expect(result.success).toBe(false);
    expect(await slots()).toMatchObject({ "potion-5": "NONE", "potion-6": "ITEM_6" });
  });

  it("keeps an item in the loadout that is still worn", async () => {
    const db = await getTestDatabase();
    const saved = await wearSix();
    // The first was used up and bought again: in the backpack, with the sixth still worn.
    await db
      .update(userItem)
      .set({ equipped: "NONE" })
      .where(eq(userItem.id, "potion-1"));
    const api = await callerFor(itemRouter, userId);
    expect((await api.trimItemLoadout()).removedFromPouch).toBeUndefined();
    const kept = await db.query.itemLoadout.findFirst({
      where: eq(itemLoadout.id, loadoutId),
    });
    expect(kept?.itemData).toEqual([...saved].reverse());
  });

  it("names the copy taken off when an older loadout knows only the item", async () => {
    const db = await getTestDatabase();
    const saved = await wearSix();
    // Two copies of one potion; the one taken off is read first.
    await db
      .update(userItem)
      .set({ itemId: "potion-1", equipped: "NONE", id: "a-copy" })
      .where(eq(userItem.id, "potion-6"));
    await db.update(item).set({ maxEquips: 2 }).where(eq(item.id, "potion-1"));
    await db
      .update(itemLoadout)
      .set({
        itemData: saved.map(({ itemId, slot }) => ({
          itemId: slot === "ITEM_6" ? "potion-1" : itemId,
          slot,
        })),
      })
      .where(eq(itemLoadout.id, loadoutId));
    const api = await callerFor(itemRouter, userId);
    expect((await api.trimItemLoadout()).removedFromPouch).toEqual(["potion-1"]);
  });

  it("keeps a loadout another equip saved after the read", async () => {
    const db = await getTestDatabase();
    const saved = await wearSix();
    await db
      .update(userItem)
      .set({ equipped: "NONE" })
      .where(eq(userItem.id, "potion-6"));
    const savedFirst = beforeStatements(db, itemLoadout, [
      () =>
        db
          .update(itemLoadout)
          .set({ itemData: saved.slice(0, 2) })
          .where(eq(itemLoadout.id, loadoutId)),
    ]);
    const result = await callerForDatabase(
      itemRouter,
      userId,
      savedFirst,
    ).trimItemLoadout();
    expect(result.removedFromPouch).toBeUndefined();
    const kept = await db.query.itemLoadout.findFirst({
      where: eq(itemLoadout.id, loadoutId),
    });
    expect(kept?.itemData).toEqual(saved.slice(0, 2));
  });

  it("auto-equips every assignment in one statement and reports the filled slots", async () => {
    const api = await callerFor(itemRouter, userId);
    const measured = await recordQueries(() => api.autoEquipOptimal());
    expect(measured.result).toMatchObject({
      success: true,
      message: "Equipped 2 items",
    });
    expect(byId(measured.result.equipmentChanges)).toEqual([
      { id: "spare-belt", equipped: "WAIST", beforeEquipped: "NONE" },
      { id: "spare-boots", equipped: "FEET", beforeEquipped: "NONE" },
    ]);
    expect(itemUpdates(measured.statements)).toHaveLength(1);
    expect(await slots()).toMatchObject({
      "spare-boots": "FEET",
      "spare-belt": "WAIST",
      "spare-cheap-boots": "NONE",
    });
  });

  it("says so when a slot is free but nothing in the backpack can fill one", async () => {
    const api = await callerFor(itemRouter, userId);
    await api.autoEquipOptimal();
    // The second pair of boots is left, with other slots still free.
    expect(await api.autoEquipOptimal()).toMatchObject({
      success: false,
      message: "Nothing in your backpack can be equipped in a free slot",
    });
  });

  it("equips the rows still available and withholds the projection when one moved home", async () => {
    const db = await getTestDatabase();
    const storeFirst = beforeStatements(db, userItem, [
      () =>
        db
          .update(userItem)
          .set({ storedAtHome: true })
          .where(eq(userItem.id, "spare-belt")),
    ]);
    const api = callerForDatabase(itemRouter, userId, storeFirst);
    const result = await api.autoEquipOptimal();
    expect(result).toMatchObject({ success: true, message: "Equipped 1 item" });
    expect(result.equipmentChanges).toBeUndefined();
    expect(await slots()).toMatchObject({
      "spare-boots": "FEET",
      "spare-belt": "NONE",
    });
  });

  it("leaves a slot to the item another equip placed in it after the read", async () => {
    const db = await getTestDatabase();
    const equipFirst = beforeStatements(db, userItem, [
      () =>
        db
          .update(userItem)
          .set({ equipped: "FEET" })
          .where(eq(userItem.id, "spare-cheap-boots")),
    ]);
    const api = callerForDatabase(itemRouter, userId, equipFirst);
    const result = await api.autoEquipOptimal();
    expect(result).toMatchObject({ success: true, message: "Equipped 1 item" });
    expect(result.equipmentChanges).toBeUndefined();
    expect(await slots()).toMatchObject({
      "spare-boots": "NONE",
      "spare-cheap-boots": "FEET",
      "spare-belt": "WAIST",
    });
  });

  it("rejects auto-equip without saving once a hunting battle owns the inventory", async () => {
    const db = await getTestDatabase();
    const huntFirst = beforeStatements(db, userItem, [startHunt]);
    const api = callerForDatabase(itemRouter, userId, huntFirst);
    const result = await api.autoEquipOptimal();
    expect(result.success).toBe(false);
    expect(result).not.toHaveProperty("equipmentChanges");
    expect(await slots()).toMatchObject({
      "spare-boots": "NONE",
      "spare-belt": "NONE",
    });
  });

  it("equips from the target and worn rows, swapping out the slot's current item", async () => {
    const api = await callerFor(itemRouter, userId);
    await api.toggleEquip({ userItemId: "spare-boots" });
    const swapped = await api.toggleEquip({ userItemId: "spare-cheap-boots" });
    expect(swapped.success).toBe(true);
    expect(byId(swapped.equipmentChanges)).toEqual([
      { id: "spare-boots", equipped: "NONE", beforeEquipped: "FEET" },
      { id: "spare-cheap-boots", equipped: "FEET", beforeEquipped: "NONE" },
    ]);
    expect(await slots()).toMatchObject({
      "spare-boots": "NONE",
      "spare-cheap-boots": "FEET",
    });
  });

  it("replaces a hidden slot occupant in the same write as the visible equip", async () => {
    await insertItems([{ id: "vest", name: "Vest", itemType: "ARMOR", slot: "CHEST" }]);
    await insertUserItems([{ id: "spare-vest", userId, itemId: "vest" }]);
    const api = await callerFor(itemRouter, userId);
    const measured = await recordQueries(() =>
      api.toggleEquip({ userItemId: "spare-vest" }),
    );
    expect(measured.result.success).toBe(true);
    expect(measured.result.equipmentChanges).toEqual([
      { id: "spare-vest", equipped: "CHEST", beforeEquipped: "NONE" },
    ]);
    expect(itemUpdates(measured.statements)).toHaveLength(1);
    expect(await slots()).toMatchObject({ "spare-vest": "CHEST", "worn-cape": "NONE" });
  });

  it("clears a hidden weapon instead of swapping it into the vacated hand", async () => {
    await insertItems([
      { id: "left", name: "Left", itemType: "WEAPON", slot: "HAND" },
      { id: "right", name: "Right", itemType: "WEAPON", slot: "HAND", hidden: true },
    ]);
    await insertUserItems([
      { id: "worn-left", userId, itemId: "left", equipped: "HAND_1" },
      { id: "worn-right", userId, itemId: "right", equipped: "HAND_2" },
    ]);
    const api = await callerFor(itemRouter, userId);
    const result = await api.toggleEquip({ userItemId: "worn-left", slot: "HAND_2" });
    expect(result.success).toBe(true);
    expect(await slots()).toMatchObject({
      "worn-left": "HAND_2",
      "worn-right": "NONE",
      "worn-cape": "CHEST",
    });
    const loadout = await (await getTestDatabase()).query.itemLoadout.findFirst({
      where: eq(itemLoadout.id, loadoutId),
    });
    expect(loadout?.itemData).toEqual([
      { userItemId: "worn-left", itemId: "left", slot: "HAND_2" },
      { userItemId: "worn-helmet", itemId: "helmet", slot: "HEAD" },
    ]);
  });

  it("refuses to displace gear added to an empty pouch slot in another tab", async () => {
    await insertItems([
      { id: "pill", name: "Pill", itemType: "CONSUMABLE", slot: "ITEM" },
      { id: "potion", name: "Potion", itemType: "CONSUMABLE", slot: "ITEM" },
    ]);
    await insertUserItems([
      { id: "loose-pill", userId, itemId: "pill" },
      { id: "worn-potion", userId, itemId: "potion", equipped: "ITEM_5" },
    ]);
    const api = await callerFor(itemRouter, userId);
    const input = {
      userItemId: "loose-pill",
      slot: "ITEM_5",
      expectedEquipped: "NONE",
      expectsEmptySlot: true,
    } as const;
    const stale = await recordQueries(() => api.toggleEquip(input));
    expect(stale.result).toMatchObject({ success: false, isInventoryStale: true });
    expect(itemUpdates(stale.statements)).toHaveLength(0);
    expect((await api.toggleEquip({ ...input, slot: "ITEM_4" })).success).toBe(true);
    expect(await slots()).toMatchObject({
      "loose-pill": "ITEM_4",
      "worn-potion": "ITEM_5",
    });
  });

  it("swaps worn weapons without letting a stale unequip or repeat undo the swap", async () => {
    await insertItems([
      { id: "left", name: "Left", itemType: "WEAPON", slot: "HAND", maxEquips: 1 },
      { id: "right", name: "Right", itemType: "WEAPON", slot: "HAND", maxEquips: 1 },
    ]);
    await insertUserItems([
      { id: "worn-left", userId, itemId: "left", equipped: "HAND_1" },
      { id: "worn-right", userId, itemId: "right", equipped: "HAND_2" },
    ]);
    const api = await callerFor(itemRouter, userId);
    const observed = { userItemId: "worn-left", expectedEquipped: "HAND_1" } as const;
    const moved = await api.toggleEquip({ ...observed, slot: "HAND_2" });
    expect(byId(moved.equipmentChanges)).toEqual([
      { id: "worn-left", equipped: "HAND_2", beforeEquipped: "HAND_1" },
      { id: "worn-right", equipped: "HAND_1", beforeEquipped: "HAND_2" },
    ]);
    for (const slot of ["HAND_1", "HAND_2"] as const) {
      const stale = await recordQueries(() => api.toggleEquip({ ...observed, slot }));
      expect(stale.result).toMatchObject({ success: false, isInventoryStale: true });
      expect(stale.statements.some((sql) => /^\s*update\b/i.test(sql))).toBe(false);
    }
    expect(await slots()).toMatchObject({
      "worn-left": "HAND_2",
      "worn-right": "HAND_1",
    });
  });

  const swap = { userItemId: "worn-left", slot: "HAND_2" } as const;
  const replace = { userItemId: "spare", slot: "HAND_1" } as const;

  it.each([
    {
      action: "swapping after a replacement",
      first: replace,
      stale: swap,
      right: "HAND_2",
      expected: { "worn-left": "NONE", "worn-right": "HAND_2", spare: "HAND_1" },
    },
    {
      action: "replacing after a swap",
      first: swap,
      stale: replace,
      right: "HAND_2",
      expected: { "worn-left": "HAND_2", "worn-right": "HAND_1", spare: "NONE" },
    },
    {
      action: "moving into a hand just filled",
      first: { userItemId: "spare", slot: "HAND_2" },
      stale: swap,
      right: "NONE",
      expected: { "worn-left": "HAND_1", "worn-right": "NONE", spare: "HAND_2" },
    },
  ] as const)(
    "rejects the entire stale write when $action",
    async ({ first, stale, right, expected }) => {
      await insertItems([
        { id: "left", name: "Left", itemType: "WEAPON", slot: "HAND", maxEquips: 1 },
        { id: "right", name: "Right", itemType: "WEAPON", slot: "HAND", maxEquips: 1 },
        { id: "spare", name: "Spare", itemType: "WEAPON", slot: "HAND", maxEquips: 1 },
      ]);
      await insertUserItems([
        { id: "worn-left", userId, itemId: "left", equipped: "HAND_1" },
        { id: "worn-right", userId, itemId: "right", equipped: right },
        { id: "spare", userId, itemId: "spare" },
      ]);
      const other = await callerFor(itemRouter, userId);
      const changed = beforeStatements(await getTestDatabase(), userItem, [
        async () => expect((await other.toggleEquip(first)).success).toBe(true),
      ]);
      const api = callerForDatabase(itemRouter, userId, changed);
      const result = await api.toggleEquip(stale);
      expect(await slots()).toMatchObject(expected);
      expect(result.success).toBe(false);
      expect(result).not.toHaveProperty("equipmentChanges");
    },
  );

  it("rejects NONE as a destination for an unequipped item", async () => {
    const api = await callerFor(itemRouter, userId);
    expect(
      (await api.toggleEquip({ userItemId: "spare-boots", slot: "NONE" })).success,
    ).toBe(false);
  });

  it("does not equip a hidden item", async () => {
    await insertUserItems([{ id: "spare-cape", userId, itemId: "cape" }]);
    const api = await callerFor(itemRouter, userId);
    expect(await api.toggleEquip({ userItemId: "spare-cape" })).toMatchObject({
      success: false,
      message: "User item not found",
    });
  });
});
