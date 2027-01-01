import { describe, expect, it } from "bun:test";
import type { ItemSlot } from "@/drizzle/constants";
import type { UserItemWithRelations } from "@/drizzle/schema";
import { toggleEquipItem } from "@/server/api/routers/item";
import type { DrizzleClient } from "@/server/db";
import type { ZodAllTags } from "@/validators/combat";

// The equip path only builds its writes; nothing here awaits them.
const client = {
  select: () => ({ from: () => ({ where: () => ({}) }) }),
  update: () => ({
    set: () => ({ where: () => Promise.resolve({ rowsAffected: 1 }) }),
  }),
} as unknown as DrizzleClient;

const ninjutsuBuff = (power: number) =>
  ({
    type: "increasemastery",
    masteryTypes: ["Ninjutsu"],
    calculation: "static",
    power,
    powerPerLevel: 0,
  }) as ZodAllTags;

const chestArmor = (
  id: string,
  over: { equipped?: string; effects?: ZodAllTags[]; required?: number } = {},
) =>
  ({
    id,
    itemId: id,
    userId: "user",
    equipped: over.equipped ?? "NONE",
    quantity: 1,
    durability: 100,
    level: 1,
    storedAtHome: false,
    isInAuction: false,
    craftingFinishedAt: null,
    imbuements: [],
    item: {
      id,
      name: id,
      itemType: "ARMOR",
      slot: "CHEST",
      maxEquips: 1,
      requiredLevel: 1,
      bloodlineId: null,
      maxDurability: 100,
      canBeImbued: false,
      effects: over.effects ?? [],
      requiredNinjutsuMastery: over.required ?? null,
    },
  }) as unknown as UserItemWithRelations;

const equip = (
  useritems: UserItemWithRelations[],
  userItemId: string,
  mastery: number,
  slot?: ItemSlot,
) =>
  toggleEquipItem(
    client,
    userItemId,
    useritems,
    {
      userId: "user",
      level: 50,
      bloodlineId: null,
      isAi: false,
      ninjutsuMastery: mastery,
      genjutsuMastery: 10,
      taijutsuMastery: 10,
      bukijutsuMastery: 10,
      bloodlineMastery: 10,
      sageMastery: 10,
      bloodline: null,
      userSkills: [],
      items: useritems.filter((ui) => ui.equipped !== "NONE"),
    } as unknown as Parameters<typeof toggleEquipItem>[3],
    slot,
  );

describe("toggleEquipItem mastery gate", () => {
  it("rejects dedicated cosmetic items even when their target slot fits", async () => {
    const cosmetic = chestArmor("cosmetic");
    cosmetic.item.itemType = "COSMETIC";
    const result = await equip([cosmetic], "cosmetic", 100);
    expect(result.success).toBe(false);
    expect(result.message).toContain("Look on the Items page");
  });

  it("refuses gear whose mastery requirement is unmet", async () => {
    const result = await equip([chestArmor("gated", { required: 500 })], "gated", 100);
    expect(result).toMatchObject({
      success: false,
      message: "This item requires 500 Ninjutsu Mastery to equip",
    });
  });

  it("counts buffs from other worn gear", async () => {
    const helm = { ...chestArmor("helm", { effects: [ninjutsuBuff(400)] }) };
    helm.equipped = "HEAD";
    helm.item = { ...helm.item, slot: "HEAD" };
    const result = await equip(
      [helm, chestArmor("gated", { required: 500 })],
      "gated",
      100,
    );
    expect(result).toMatchObject({ success: true, message: "Equipped gated" });
  });

  it("ignores the buff of the gear the swap unequips", async () => {
    const worn = chestArmor("worn", {
      equipped: "CHEST",
      effects: [ninjutsuBuff(400)],
    });
    const result = await equip(
      [worn, chestArmor("gated", { required: 500 })],
      "gated",
      100,
    );
    expect(result).toMatchObject({ success: false });
  });
});

describe("toggleEquipItem slot choice", () => {
  const trinket = (id: string, equipped = "NONE") => {
    const row = chestArmor(id, { equipped });
    row.item = { ...row.item, slot: "ITEM", itemType: "CONSUMABLE", maxEquips: 9 };
    return row;
  };

  it("fills the last free compatible slot", async () => {
    const result = await equip([trinket("a"), trinket("b", "ITEM_6")], "a", 100);
    expect(result).toMatchObject({ success: true });
    const equipped = "newUserItems" in result ? result.newUserItems : [];
    expect(equipped.find((row) => row.id === "a")?.equipped).toBe("ITEM_5");
  });

  const slotsOf = (result: Awaited<ReturnType<typeof equip>>) =>
    Object.fromEntries(
      ("newUserItems" in result ? result.newUserItems : []).map((row) => [
        row.id,
        row.equipped,
      ]),
    );
  const five = [1, 2, 3, 4, 6].map((place) => trinket(`worn${place}`, `ITEM_${place}`));

  it("trades the last pouch item when the pouch is full and no slot is asked for", async () => {
    const result = await equip([trinket("a"), ...five], "a", 100);
    expect(result).toMatchObject({ success: true, expectedRowsAffected: 2 });
    expect(slotsOf(result)).toMatchObject({
      a: "ITEM_6",
      worn6: "NONE",
      worn4: "ITEM_4",
    });
  });

  it("replaces the requested item of a full pouch, but adds no sixth", async () => {
    const swap = await equip([trinket("a"), ...five], "a", 100, "ITEM_2");
    expect(slotsOf(swap)).toMatchObject({ a: "ITEM_2", worn2: "NONE" });
    const sixth = await equip([trinket("a"), ...five], "a", 100, "ITEM_5");
    expect(sixth).toMatchObject({
      success: false,
      message: "Your battle pouch holds 5 items besides an accessory",
    });
  });

  it("gives an accessory the place a full pouch leaves", async () => {
    const ring = trinket("ring");
    ring.item = { ...ring.item, itemType: "ACCESSORY" };
    const result = await equip([ring, ...five], "ring", 100);
    expect(slotsOf(result)).toMatchObject({ ring: "ITEM_5", worn6: "ITEM_6" });
  });

  it("refuses an item without a real slot type", async () => {
    const row = chestArmor("slotless");
    row.item = { ...row.item, slot: "NONE" };
    const result = await equip([row], "slotless", 100);
    expect(result).toMatchObject({ success: false, message: "No slot found" });
  });

  it("refuses a requested slot the item does not fit", async () => {
    const result = await equip([chestArmor("armor")], "armor", 100, "HEAD");
    expect(result).toMatchObject({
      success: false,
      message: "This item does not fit that slot",
    });
  });

  it("exchanges the hands in one write, whatever a new equip would need", async () => {
    const weapon = (id: string, equipped: string) => {
      const row = chestArmor(id, { equipped, required: 500 });
      row.item = { ...row.item, slot: "HAND", itemType: "WEAPON" };
      return row;
    };
    const result = await equip(
      [weapon("left", "HAND_1"), weapon("right", "HAND_2")],
      "left",
      100,
      "HAND_2",
    );
    expect(result).toMatchObject({ success: true, expectedRowsAffected: 2 });
    const rows = "newUserItems" in result ? result.newUserItems : [];
    expect(rows.map((row) => [row.id, row.equipped])).toEqual([
      ["left", "HAND_2"],
      ["right", "HAND_1"],
    ]);
  });

  it("unequips into any requested slot it already occupies", async () => {
    const result = await equip(
      [chestArmor("armor", { equipped: "CHEST" })],
      "armor",
      100,
      "CHEST",
    );
    expect(result).toMatchObject({ success: true, message: "Unequipped armor" });
  });
});
