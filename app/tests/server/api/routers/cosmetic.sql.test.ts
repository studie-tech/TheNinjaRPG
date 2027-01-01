import { beforeEach, expect, it } from "bun:test";
import { eq } from "drizzle-orm";
import { getInventoryQuantities } from "@/deltas/item";
import {
  item,
  itemHistory,
  itemVariant,
  userCosmetic,
  userCosmeticSlot,
  userData,
  userItem,
  userItemVariant,
} from "@/drizzle/schema";
import { cosmeticRouter } from "@/server/api/routers/cosmetic";
import { insertItems, insertUserItems, insertUsers } from "../../../setup/factories";
import {
  callerFor,
  describeWithDatabase,
  getTestDatabase,
  resetTables,
} from "../../../setup/testDatabase";

describeWithDatabase("cosmetic ownership and selection", () => {
  beforeEach(async () => {
    await resetTables(
      itemHistory,
      userCosmeticSlot,
      userCosmetic,
      userItemVariant,
      itemVariant,
      userItem,
      item,
      userData,
    );
    await insertUsers([{ userId: "cosmetic-owner", status: "AWAKE" }]);
    await insertItems([
      {
        id: "cosmetic-hat",
        name: "Cosmetic hat",
        slot: "HEAD",
        itemType: "ARMOR",
        trackHistory: true,
      },
    ]);
    await insertUserItems([
      {
        id: "hat-stack",
        userId: "cosmetic-owner",
        itemId: "cosmetic-hat",
        quantity: 2,
        equipped: "NONE",
      },
    ]);
  });

  it("reads only worn gear for previews and reflects equipment changes", async () => {
    const caller = await callerFor(cosmeticRouter, "cosmetic-owner");
    expect((await caller.getPreviewOutfit())?.items).toEqual([]);
    const db = await getTestDatabase();
    await db
      .update(userItem)
      .set({ equipped: "HEAD" })
      .where(eq(userItem.id, "hat-stack"));
    expect((await caller.getPreviewOutfit())?.items).toMatchObject([
      {
        id: "hat-stack",
        equipped: "HEAD",
        item: { id: "cosmetic-hat", itemType: expect.any(String) },
      },
    ]);
  });

  it("consumes one copy exactly once across concurrent requests", async () => {
    const caller = await callerFor(cosmeticRouter, "cosmetic-owner");
    const results = await Promise.all([
      caller.make({ userItemId: "hat-stack", expectedQuantity: 2 }),
      caller.make({ userItemId: "hat-stack", expectedQuantity: 2 }),
    ]);
    expect(results.filter((result) => result.success)).toHaveLength(1);
    const committed = results.find((result) => "inventoryChanges" in result)!;
    expect(committed.inventoryChanges).toEqual([
      {
        id: "hat-stack",
        itemId: "cosmetic-hat",
        beforeQuantity: 2,
        quantity: 1,
      },
    ]);
    const cached = [
      { id: "hat-stack", itemId: "cosmetic-hat", quantity: 2, variants: ["red"] },
    ];
    expect(getInventoryQuantities(cached, committed.inventoryChanges)).toEqual([
      { ...cached[0]!, quantity: 1 },
    ]);
    expect(
      getInventoryQuantities(
        [{ ...cached[0]!, quantity: 1 }],
        committed.inventoryChanges,
      ),
    ).toBeUndefined();
    expect(
      getInventoryQuantities(
        [{ ...cached[0]!, itemId: "other-hat" }],
        committed.inventoryChanges,
      ),
    ).toBeUndefined();
    const db = await getTestDatabase();
    expect(
      (await db.query.userItem.findFirst({ where: eq(userItem.id, "hat-stack") }))
        ?.quantity,
    ).toBe(1);
    expect(await db.query.userCosmetic.findMany()).toHaveLength(1);
    expect(await db.select().from(itemHistory)).toMatchObject([
      {
        userId: "cosmetic-owner",
        itemId: "cosmetic-hat",
        referenceId: "hat-stack",
        kind: "CONSUME",
        quantity: 1,
      },
    ]);
  });

  it("rolls back ownership when the source quantity changed", async () => {
    const caller = await callerFor(cosmeticRouter, "cosmetic-owner");
    expect(
      (await caller.make({ userItemId: "hat-stack", expectedQuantity: 1 })).success,
    ).toBe(false);
    const db = await getTestDatabase();
    expect(await db.query.userCosmetic.findMany()).toHaveLength(0);
    expect(await db.select().from(itemHistory)).toHaveLength(0);
    expect((await db.query.userItem.findFirst())?.quantity).toBe(2);
  });

  it("removes the last real copy and retains ownership after clearing a slot", async () => {
    const db = await getTestDatabase();
    await db.update(userItem).set({ quantity: 1 }).where(eq(userItem.id, "hat-stack"));
    const caller = await callerFor(cosmeticRouter, "cosmetic-owner");
    const result = await caller.make({ userItemId: "hat-stack", expectedQuantity: 1 });
    expect(result.success).toBe(true);
    if (!("inventoryChanges" in result)) throw new Error("Missing inventory changes");
    expect(result.inventoryChanges).toEqual([
      {
        id: "hat-stack",
        itemId: "cosmetic-hat",
        beforeQuantity: 1,
        quantity: 0,
      },
    ]);
    expect(
      getInventoryQuantities(
        [{ id: "hat-stack", itemId: "cosmetic-hat", quantity: 1 }],
        result.inventoryChanges,
      ),
    ).toEqual([]);
    expect(await db.query.userItem.findMany()).toHaveLength(0);
    expect(
      (await caller.select({ slot: "HEAD", itemId: "cosmetic-hat" })).success,
    ).toBe(true);
    expect(
      (await caller.select({ slot: "FEET", itemId: "cosmetic-hat" })).success,
    ).toBe(false);
    expect(
      (
        await caller.select({
          slot: "HEAD",
          itemId: "cosmetic-hat",
          variantId: "locked",
        })
      ).success,
    ).toBe(false);
    expect((await caller.select({ slot: "HEAD", itemId: null })).success).toBe(true);
    expect((await caller.get()).slots).toHaveLength(0);
    expect((await caller.get()).owned).toHaveLength(1);
    expect(
      (await caller.select({ slot: "HEAD", itemId: "cosmetic-hat" })).success,
    ).toBe(true);
  });
  it("uses later variant unlocks and rejects variants belonging to another item", async () => {
    const db = await getTestDatabase();
    const caller = await callerFor(cosmeticRouter, "cosmetic-owner");
    await caller.make({ userItemId: "hat-stack", expectedQuantity: 2 });
    await insertItems([
      { id: "other-hat", name: "Other hat", slot: "HEAD", itemType: "ARMOR" },
    ]);
    await db.insert(itemVariant).values([
      {
        id: "hat-red",
        itemId: "cosmetic-hat",
        name: "Red hat",
        image: "https://example.com/red.png",
        costType: "MONEY",
      },
      {
        id: "other-red",
        itemId: "other-hat",
        name: "Other hat",
        image: "https://example.com/other.png",
        costType: "MONEY",
      },
    ]);
    expect(
      (
        await caller.select({
          slot: "HEAD",
          itemId: "cosmetic-hat",
          variantId: "hat-red",
        })
      ).success,
    ).toBe(false);
    await db.insert(userItemVariant).values([
      { id: "unlock-red", userId: "cosmetic-owner", variantId: "hat-red" },
      { id: "unlock-other", userId: "cosmetic-owner", variantId: "other-red" },
    ]);
    expect(
      (
        await caller.select({
          slot: "HEAD",
          itemId: "cosmetic-hat",
          variantId: "hat-red",
        })
      ).success,
    ).toBe(true);
    expect(
      (
        await caller.select({
          slot: "HEAD",
          itemId: "cosmetic-hat",
          variantId: "other-red",
        })
      ).success,
    ).toBe(false);
    expect((await caller.get()).slots[0]?.variant?.id).toBe("hat-red");
  });
  it.each([
    { slot: "HEAD", target: "HEAD" },
    { slot: "HAND", target: "HAND_2" },
    { slot: "ITEM", target: "ITEM_6" },
  ] as const)(
    "unlocks dedicated cosmetics targeting $slot",
    async ({ slot, target }) => {
      const db = await getTestDatabase();
      await db
        .update(item)
        .set({ itemType: "COSMETIC", slot })
        .where(eq(item.id, "cosmetic-hat"));
      const caller = await callerFor(cosmeticRouter, "cosmetic-owner");
      expect(
        (await caller.make({ userItemId: "hat-stack", expectedQuantity: 2 })).success,
      ).toBe(true);
      expect(
        (await caller.select({ slot: target, itemId: "cosmetic-hat" })).success,
      ).toBe(true);
      expect((await caller.get()).slots[0]?.slot).toBe(target);
      expect((await db.query.userItem.findFirst())?.quantity).toBe(1);
    },
  );
});
