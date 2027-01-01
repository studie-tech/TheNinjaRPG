import { describe, expect, it } from "bun:test";
import type { ItemSlot, MasteryName } from "@/drizzle/constants";
import {
  CARDS_BASE_SLOTS,
  COOKING_BASE_SLOTS,
  DURABILITY_POINT_PRICE_PERCENT,
  FED_COOKING_SLOTS,
  FED_INVENTORY_SLOTS,
  ItemSlots,
  ItemTypes,
  KESSEN_CARD_SELL_VALUES,
  KESSEN_FIRST_BUNDLE_ITEM_ID,
  MATERIALS_BASE_SLOTS,
  MasteryNames,
  NonActionItemTypes,
} from "@/drizzle/constants";
import type {
  UserData,
  UserItemWithRelations,
  VillageStructure,
} from "@/drizzle/schema";
import {
  buildItemLoadoutData,
  calcItemRepairCost,
  calcItemSellingPrice,
  calcMaxCookingItems,
  calcMaxHouseSpecialItems,
  calcMaxItems,
  calcMaxMaterials,
  canEquipAdditional,
  checkEquipConstraints,
  compatibleEquipSlots,
  computeAutoEquipAssignments,
  computeLoadoutAssignments,
  cosmeticSlotsForItem,
  countMergeableStackTypes,
  countsTowardInventoryStorage,
  type EquipConstraintInfo,
  type EquippedAssignment,
  type EquippedConstraintState,
  findFreeEquipSlot,
  finishedImbuementItems,
  finishedImbuements,
  getHomeStorageBucket,
  getHomeStorageBucketFullMessage,
  getInventoryBucket,
  getInventoryBucketCapacity,
  getInventoryBucketFullMessage,
  getItemStackMergeBucketKey,
  isEquippableUserItem,
  isImbuing,
  isUnsellableCard,
  showsItemLevelBadge,
  userItemActionBadges,
  userItemDisplay,
} from "@/libs/item";
import type { MasteryRequirementFields } from "@/libs/mastery";
import type { ZodAllTags } from "@/validators/combat";
import { DEFAULT_CARD_DATA } from "@/validators/itemCard";

const NOW = new Date("2026-06-17T00:00:00Z");
const PAST = new Date("2026-06-16T00:00:00Z");
const FUTURE = new Date("2026-06-18T00:00:00Z");

describe("findFreeEquipSlot", () => {
  it("returns the last free compatible slot", () => {
    expect(findFreeEquipSlot("ITEM", [])).toBe("ITEM_6");
    expect(findFreeEquipSlot("ITEM", [{ equipped: "ITEM_6" }])).toBe("ITEM_5");
    expect(findFreeEquipSlot("HEAD", [{ equipped: "HEAD" }])).toBeUndefined();
  });
  it("never resolves the NONE sentinel", () => {
    expect(findFreeEquipSlot("NONE", [])).toBeUndefined();
    expect(compatibleEquipSlots("NONE")).toEqual([]);
  });
});

describe("isEquippableUserItem", () => {
  it("accepts a carried, non-auction, non-crafting item", () => {
    expect(
      isEquippableUserItem(
        { storedAtHome: false, isInAuction: false, craftingFinishedAt: null },
        NOW,
      ),
    ).toBe(true);
  });
  it("rejects a home-stored item", () => {
    expect(
      isEquippableUserItem(
        { storedAtHome: true, isInAuction: false, craftingFinishedAt: null },
        NOW,
      ),
    ).toBe(false);
  });
  it("rejects an in-auction item", () => {
    expect(
      isEquippableUserItem(
        { storedAtHome: false, isInAuction: true, craftingFinishedAt: null },
        NOW,
      ),
    ).toBe(false);
  });
  it("rejects an item still being crafted, accepts a finished one", () => {
    expect(
      isEquippableUserItem(
        { storedAtHome: false, isInAuction: false, craftingFinishedAt: FUTURE },
        NOW,
      ),
    ).toBe(false);
    expect(
      isEquippableUserItem(
        { storedAtHome: false, isInAuction: false, craftingFinishedAt: PAST },
        NOW,
      ),
    ).toBe(true);
  });
  it("treats an item whose crafting finishes exactly now as equippable", () => {
    // Matches toggleEquipItem and the imbuement check, which both use `> now`.
    expect(
      isEquippableUserItem(
        { storedAtHome: false, isInAuction: false, craftingFinishedAt: NOW },
        NOW,
      ),
    ).toBe(true);
  });
});

describe("userItemActionBadges", () => {
  it("shows both quantity and level badges for a stack of leveling equipment", () => {
    const badges = userItemActionBadges([
      {
        id: "stacked-weapon",
        quantity: 5,
        level: 12,
        item: { itemType: "WEAPON", slot: "HAND" },
      },
    ]);

    expect(badges.counts).toEqual([{ id: "stacked-weapon", quantity: 5 }]);
    expect(badges.levels).toEqual([{ id: "stacked-weapon", level: 12 }]);
  });

  it("does not show a quantity badge for a single leveling item", () => {
    const badges = userItemActionBadges([
      {
        id: "single-weapon",
        quantity: 1,
        level: 12,
        item: { itemType: "WEAPON", slot: "HAND" },
      },
    ]);

    expect(badges.counts).toEqual([]);
    expect(badges.levels).toEqual([{ id: "single-weapon", level: 12 }]);
  });
});

const info = (over: Partial<EquipConstraintInfo>): EquipConstraintInfo => ({
  itemId: "i1",
  bloodlineId: null,
  itemType: "WEAPON",
  slot: "HEAD",
  maxEquips: 1,
  ...over,
});

const equipped = (over: Partial<EquippedConstraintState>): EquippedConstraintState => ({
  slot: "ITEM_1",
  itemType: "WEAPON",
  bloodlineId: null,
  ...over,
});

describe("canEquipAdditional", () => {
  it("refuses cards, which belong to the card collection", () => {
    expect(
      canEquipAdditional({ itemType: "CARD", slot: "NONE", bloodlineId: null }, []),
    ).toMatch(/card collection/);
  });

  it("allows an item when nothing is equipped", () => {
    expect(canEquipAdditional(info({}), [])).toBeNull();
  });
  it("rejects furniture even when its catalog row has an equipment slot", () => {
    expect(
      canEquipAdditional(info({ itemType: "FURNITURE", slot: "HEAD" }), []),
    ).toMatch(/Furniture.*cannot be equipped/);
  });
  it("blocks a second bloodline item", () => {
    expect(
      canEquipAdditional(info({ bloodlineId: "bl1" }), [
        equipped({ bloodlineId: "bl1" }),
      ]),
    ).toMatch(/one item with a bloodline/);
  });
  it("blocks a second ARMOR item in hand slots", () => {
    expect(
      canEquipAdditional(info({ itemType: "ARMOR", slot: "HAND" }), [
        equipped({ slot: "HAND_1", itemType: "ARMOR" }),
      ]),
    ).toMatch(/one armor item in your hand/);
  });
  it("allows a non-armor hand item alongside an armor hand item", () => {
    expect(
      canEquipAdditional(info({ itemType: "WEAPON", slot: "HAND" }), [
        equipped({ slot: "HAND_1", itemType: "ARMOR" }),
      ]),
    ).toBeNull();
  });
  it("blocks a second ACCESSORY", () => {
    expect(
      canEquipAdditional(info({ itemType: "ACCESSORY", slot: "ITEM" }), [
        equipped({ itemType: "ACCESSORY" }),
      ]),
    ).toMatch(/one accessory/);
  });
  it("holds five pouch items, whatever their type, beside one accessory", () => {
    const pouch = (
      ["WEAPON", "ARMOR", "CONSUMABLE", "CONSUMABLE", "WEAPON"] as const
    ).map((itemType, index) => equipped({ slot: `ITEM_${index + 1}`, itemType }));
    const ring = equipped({ slot: "ITEM_6", itemType: "ACCESSORY" });
    const potion = info({ itemType: "CONSUMABLE", slot: "ITEM" });
    expect(canEquipAdditional(potion, pouch)).toMatch(/holds 5 items/);
    expect(canEquipAdditional(potion, [...pouch.slice(1), ring])).toBeNull();
    expect(canEquipAdditional(potion, [...pouch, ring], "ITEM_2")).toBeNull();
    expect(canEquipAdditional(potion, [...pouch, ring], "ITEM_6")).toMatch(
      /holds 5 items/,
    );
    expect(
      canEquipAdditional(info({ itemType: "ACCESSORY", slot: "ITEM" }), pouch),
    ).toBeNull();
    // Thrown and hand gear have slots of their own.
    for (const slot of ["THROWN", "HAND"])
      expect(
        canEquipAdditional(info({ itemType: "CONSUMABLE", slot }), pouch),
      ).toBeNull();
  });
  it("does not enforce maxEquips (callers own that check)", () => {
    // Two already-equipped instances of the same item — still null here.
    expect(
      canEquipAdditional(info({ itemId: "i1", maxEquips: 1 }), [
        equipped({ slot: "ITEM_1" }),
        equipped({ slot: "ITEM_2" }),
      ]),
    ).toBeNull();
  });
});

describe("checkEquipConstraints", () => {
  it("allows an item when nothing is equipped", () => {
    expect(checkEquipConstraints(info({}), [])).toBeNull();
  });
  it("blocks exceeding maxEquips for the same item", () => {
    const current: EquippedAssignment[] = [
      { slot: "ITEM_1", info: info({ itemId: "i1", maxEquips: 1 }) },
    ];
    expect(
      checkEquipConstraints(info({ itemId: "i1", maxEquips: 1 }), current),
    ).toMatch(/No more than 1/);
  });
  it("allows a second instance up to maxEquips", () => {
    const current: EquippedAssignment[] = [
      { slot: "ITEM_1", info: info({ itemId: "i1", maxEquips: 2 }) },
    ];
    expect(
      checkEquipConstraints(info({ itemId: "i1", maxEquips: 2 }), current),
    ).toBeNull();
  });
  it("delegates category limits to canEquipAdditional", () => {
    const current: EquippedAssignment[] = [
      {
        slot: "ITEM_1",
        info: info({ itemId: "acc1", itemType: "ACCESSORY", slot: "ITEM" }),
      },
    ];
    expect(
      checkEquipConstraints(
        info({ itemId: "acc2", itemType: "ACCESSORY", slot: "ITEM" }),
        current,
      ),
    ).toMatch(/one accessory/);
  });
});

// Minimal user-item factory; only the fields the function reads are set.
const ui = (over: {
  id: string;
  itemId: string;
  name?: string;
  slotType?: string;
  maxEquips?: number;
  hidden?: boolean;
  requiredLevel?: number;
  bloodlineId?: string | null;
  itemType?: string;
  storedAtHome?: boolean;
  isInAuction?: boolean;
  craftingFinishedAt?: Date | null;
  equipped?: ItemSlot;
  cost?: number;
  imbuements?: Array<{ craftingFinishedAt: Date | null }>;
  effects?: ZodAllTags[];
  requirements?: MasteryRequirementFields;
}): UserItemWithRelations =>
  ({
    id: over.id,
    itemId: over.itemId,
    equipped: over.equipped ?? "NONE",
    storedAtHome: over.storedAtHome ?? false,
    isInAuction: over.isInAuction ?? false,
    craftingFinishedAt: over.craftingFinishedAt ?? null,
    imbuements: over.imbuements ?? [],
    durability: 100,
    level: 1,
    item: {
      id: over.itemId,
      name: over.name ?? over.itemId,
      hidden: over.hidden ?? false,
      requiredLevel: over.requiredLevel ?? 1,
      bloodlineId: over.bloodlineId ?? null,
      itemType: over.itemType ?? "WEAPON",
      slot: over.slotType ?? "ITEM",
      maxEquips: over.maxEquips ?? 1,
      cost: over.cost ?? 0,
      maxDurability: 100,
      canBeImbued: false,
      effects: over.effects ?? [],
      ...over.requirements,
    },
  }) as unknown as UserItemWithRelations;

const MASTERIES = Object.fromEntries(MasteryNames.map((name) => [name, 10])) as Record<
  MasteryName,
  number
>;
const USER = { level: 50, bloodlineId: "bl1", ...MASTERIES };

/** A worn-gear mastery buff, as content authors would configure it. */
const ninjutsuBuff = (power: number): ZodAllTags =>
  ({
    type: "increasemastery",
    masteryTypes: ["Ninjutsu"],
    calculation: "static",
    power,
    powerPerLevel: 0,
  }) as ZodAllTags;

describe("buildItemLoadoutData", () => {
  it("serializes the unique inventory row id for equipped rows only", () => {
    expect(
      buildItemLoadoutData([
        { id: "r1", itemId: "i1", equipped: "HEAD" },
        { id: "r2", itemId: "i1", equipped: "NONE" },
      ]),
    ).toEqual([{ userItemId: "r1", itemId: "i1", slot: "HEAD" }]);
  });
});

describe("battle pouch in loadouts and auto equip", () => {
  const potions = [1, 2, 3, 4, 5, 6].map((place) =>
    ui({
      id: `potion-${place}`,
      itemId: `p${place}`,
      name: `Potion ${place}`,
      itemType: "CONSUMABLE",
      slotType: "ITEM",
      cost: 100 - place,
    }),
  );
  const ring = ui({
    id: "ring",
    itemId: "ring",
    itemType: "ACCESSORY",
    slotType: "ITEM",
  });

  it("leaves out what an older loadout has in its last slot, in whatever order saved", () => {
    const saved = potions
      .map(({ itemId }, index) => ({
        itemId,
        slot: `ITEM_${index + 1}` as ItemSlot,
      }))
      .reverse();
    const out = computeLoadoutAssignments(saved, potions, USER, NOW);
    expect(out.assignments.map((a) => a.slot)).toEqual([
      "ITEM_1",
      "ITEM_2",
      "ITEM_3",
      "ITEM_4",
      "ITEM_5",
    ]);
    expect(out.invalidItems).toEqual([]);
    expect(out.overPouch).toEqual([{ entry: saved[0]!, userItem: potions[5]! }]);
  });

  it("drops the last slot even if an earlier item cannot be worn right now", () => {
    const [first, ...rest] = potions;
    const locked = { ...first!, item: { ...first!.item, requiredLevel: 90 } };
    const saved = potions.map(({ itemId }, index) => ({
      itemId,
      slot: `ITEM_${index + 1}` as ItemSlot,
    }));
    const out = computeLoadoutAssignments(saved, [locked, ...rest], USER, NOW);
    expect(out.overPouch.map(({ entry }) => entry.slot)).toEqual(["ITEM_6"]);
    expect(out.assignments).toHaveLength(4);
    expect(out.invalidItems).toEqual(["Potion 1 requires level 90"]);
  });

  it.each([2, 6])(
    "drops nothing for a hidden item in place %s, which takes none",
    (place) => {
      const owned = potions.map((row, index) =>
        index + 1 === place ? { ...row, item: { ...row.item, hidden: true } } : row,
      );
      const saved = potions.map(({ itemId }, index) => ({
        itemId,
        slot: `ITEM_${index + 1}` as ItemSlot,
      }));
      const out = computeLoadoutAssignments(saved, owned, USER, NOW);
      expect(out.overPouch).toEqual([]);
      expect(out.assignments).toHaveLength(5);
      expect(out.invalidItems).toEqual([`Potion ${place} is hidden`]);
    },
  );

  it("keeps a sixth entry whose item is at home until the item is back", () => {
    const stored = { ...potions[5]!, storedAtHome: true };
    const saved = potions.map(({ itemId }, index) => ({
      itemId,
      slot: `ITEM_${index + 1}` as ItemSlot,
    }));
    const out = computeLoadoutAssignments(
      saved,
      [...potions.slice(0, 5), stored],
      USER,
      NOW,
    );
    expect(out.assignments).toHaveLength(5);
    expect(out.overPouch).toEqual([]);
    expect(out.invalidItems).toEqual(["Potion 6 is stored at home"]);
  });

  it("fills five places and leaves the sixth to a cheaper accessory", () => {
    const out = computeAutoEquipAssignments([...potions, ring], USER, NOW);
    expect(out.assignments.map((a) => a.userItemId)).toEqual([
      "potion-1",
      "potion-2",
      "potion-3",
      "potion-4",
      "potion-5",
      "ring",
    ]);
  });
});

describe("computeLoadoutAssignments", () => {
  it("skips stale furniture entries while equipping the remaining loadout", () => {
    const items = [
      ui({ id: "chair-row", itemId: "chair", itemType: "FURNITURE", slotType: "HEAD" }),
      ui({ id: "armor-row", itemId: "armor", itemType: "ARMOR", slotType: "HEAD" }),
    ];
    const out = computeLoadoutAssignments(
      [
        { itemId: "chair", slot: "HEAD" },
        { itemId: "armor", slot: "HEAD" },
      ],
      items,
      USER,
      NOW,
    );
    expect(out.assignments).toEqual([{ userItemId: "armor-row", slot: "HEAD" }]);
    expect(out.invalidItems).toEqual([
      "chair: Furniture belongs in your home and cannot be equipped",
    ]);
  });

  it("assigns a simple valid loadout", () => {
    const items = [ui({ id: "r1", itemId: "i1", slotType: "HEAD" })];
    const out = computeLoadoutAssignments(
      [{ itemId: "i1", slot: "HEAD" }],
      items,
      USER,
    );
    expect(out.assignments).toEqual([{ userItemId: "r1", slot: "HEAD" }]);
    expect(out.invalidItems).toEqual([]);
  });

  it("selects the exact saved inventory copy when duplicates exist", () => {
    const items = [
      ui({ id: "r2", itemId: "i1", slotType: "HEAD" }),
      ui({ id: "r1", itemId: "i1", slotType: "HEAD" }),
    ];
    const out = computeLoadoutAssignments(
      [{ userItemId: "r1", itemId: "i1", slot: "HEAD" }],
      items,
      USER,
    );
    expect(out.assignments).toEqual([{ userItemId: "r1", slot: "HEAD" }]);
    expect(out.invalidItems).toEqual([]);
  });

  it("substitutes a duplicate when the saved copy is unavailable", () => {
    const items = [
      ui({ id: "r2", itemId: "i1", slotType: "HEAD" }),
      ui({ id: "r1", itemId: "i1", slotType: "HEAD", storedAtHome: true }),
    ];
    const out = computeLoadoutAssignments(
      [{ userItemId: "r1", itemId: "i1", slot: "HEAD" }],
      items,
      USER,
    );
    expect(out.assignments).toEqual([{ userItemId: "r2", slot: "HEAD" }]);
    expect(out.invalidItems).toEqual([]);
  });

  it("falls back by item id when the saved inventory row no longer exists", () => {
    const items = [ui({ id: "r2", itemId: "i1", slotType: "HEAD" })];
    const out = computeLoadoutAssignments(
      [{ userItemId: "deleted", itemId: "i1", slot: "HEAD" }],
      items,
      USER,
    );
    expect(out.assignments).toEqual([{ userItemId: "r2", slot: "HEAD" }]);
    expect(out.invalidItems).toEqual([]);
  });

  it("falls back to another copy when an earlier entry consumed the saved row", () => {
    const items = [
      ui({ id: "r1", itemId: "i1", slotType: "ITEM", maxEquips: 2 }),
      ui({ id: "r2", itemId: "i1", slotType: "ITEM", maxEquips: 2 }),
    ];
    const out = computeLoadoutAssignments(
      [
        { userItemId: "r1", itemId: "i1", slot: "ITEM_1" },
        { userItemId: "r1", itemId: "i1", slot: "ITEM_2" },
      ],
      items,
      USER,
    );
    expect(out.assignments).toEqual([
      { userItemId: "r1", slot: "ITEM_1" },
      { userItemId: "r2", slot: "ITEM_2" },
    ]);
    expect(out.invalidItems).toEqual([]);
  });

  it("does not pick the same row twice for a duplicated itemId", () => {
    // Loadout references i1 twice but the user owns only one unit.
    const items = [ui({ id: "r1", itemId: "i1", slotType: "ITEM", maxEquips: 2 })];
    const out = computeLoadoutAssignments(
      [
        { itemId: "i1", slot: "ITEM_1" },
        { itemId: "i1", slot: "ITEM_2" },
      ],
      items,
      USER,
    );
    expect(out.assignments).toEqual([{ userItemId: "r1", slot: "ITEM_1" }]);
    expect(out.invalidItems.length).toBe(1);
  });

  it("never assigns two items to the same slot", () => {
    const items = [
      ui({ id: "r1", itemId: "i1", slotType: "HEAD" }),
      ui({ id: "r2", itemId: "i2", slotType: "HEAD" }),
    ];
    const out = computeLoadoutAssignments(
      [
        { itemId: "i1", slot: "HEAD" },
        { itemId: "i2", slot: "HEAD" },
      ],
      items,
      USER,
    );
    const slots = out.assignments.map((a) => a.slot);
    expect(new Set(slots).size).toBe(slots.length);
    expect(out.assignments.length).toBe(1);
  });

  it("falls back to a free slot when two same-type items share a stale slot", () => {
    // Two different ITEM-slot items both saved at a stale ITEM_1. The first
    // takes ITEM_1; the second must fall back to a free compatible slot rather
    // than be dropped as "slot already in use" while ITEM_2 is still open.
    const items = [
      ui({ id: "r1", itemId: "i1", slotType: "ITEM" }),
      ui({ id: "r2", itemId: "i2", slotType: "ITEM" }),
    ];
    const out = computeLoadoutAssignments(
      [
        { itemId: "i1", slot: "ITEM_1" },
        { itemId: "i2", slot: "ITEM_1" },
      ],
      items,
      USER,
    );
    expect(out.invalidItems).toEqual([]);
    expect(out.assignments.length).toBe(2);
    expect(new Set(out.assignments.map((a) => a.slot)).size).toBe(2);
    expect(out.assignments).toContainEqual({ userItemId: "r1", slot: "ITEM_1" });
  });

  it("skips a hidden item with a clear warning", () => {
    const items = [ui({ id: "r1", itemId: "i1", name: "Ghost Blade", hidden: true })];
    const out = computeLoadoutAssignments(
      [{ itemId: "i1", slot: "HEAD" }],
      items,
      USER,
    );
    expect(out.assignments).toEqual([]);
    expect(out.invalidItems[0]).toMatch(/Ghost Blade is hidden/);
  });

  it("enforces maxEquips across two owned units", () => {
    const items = [
      ui({ id: "r1", itemId: "i1", slotType: "ITEM", maxEquips: 1 }),
      ui({ id: "r2", itemId: "i1", slotType: "ITEM", maxEquips: 1 }),
    ];
    const out = computeLoadoutAssignments(
      [
        { itemId: "i1", slot: "ITEM_1" },
        { itemId: "i1", slot: "ITEM_2" },
      ],
      items,
      USER,
    );
    expect(out.assignments.length).toBe(1);
    expect(out.invalidItems.length).toBe(1);
  });

  it("enforces a single accessory across the loadout", () => {
    const items = [
      ui({
        id: "r1",
        itemId: "acc1",
        name: "Ring A",
        slotType: "ITEM",
        itemType: "ACCESSORY",
      }),
      ui({
        id: "r2",
        itemId: "acc2",
        name: "Ring B",
        slotType: "ITEM",
        itemType: "ACCESSORY",
      }),
    ];
    const out = computeLoadoutAssignments(
      [
        { itemId: "acc1", slot: "ITEM_1" },
        { itemId: "acc2", slot: "ITEM_2" },
      ],
      items,
      USER,
    );
    expect(out.assignments).toEqual([{ userItemId: "r1", slot: "ITEM_1" }]);
    expect(out.invalidItems[0]).toMatch(/one accessory/);
  });

  it("skips home / level / bloodline / auction items", () => {
    const items = [
      ui({ id: "r1", itemId: "home", slotType: "HEAD", storedAtHome: true }),
      ui({ id: "r2", itemId: "high", slotType: "CHEST", requiredLevel: 999 }),
      ui({ id: "r3", itemId: "bl", slotType: "LEGS", bloodlineId: "other" }),
      ui({ id: "r4", itemId: "auc", slotType: "FEET", isInAuction: true }),
    ];
    const out = computeLoadoutAssignments(
      [
        { itemId: "home", slot: "HEAD" },
        { itemId: "high", slot: "CHEST" },
        { itemId: "bl", slot: "LEGS" },
        { itemId: "auc", slot: "FEET" },
      ],
      items,
      USER,
    );
    expect(out.assignments).toEqual([]);
    expect(out.invalidItems.length).toBe(4);
  });

  it("returns empty assignments for an empty loadout", () => {
    const out = computeLoadoutAssignments([], [], USER);
    expect(out.assignments).toEqual([]);
    expect(out.invalidItems).toEqual([]);
  });

  it("rejects an item currently being imbued (future craftingFinishedAt)", () => {
    const items = [
      ui({
        id: "r1",
        itemId: "i1",
        name: "Imbued Blade",
        slotType: "HEAD",
        imbuements: [{ craftingFinishedAt: FUTURE }],
      }),
    ];
    const out = computeLoadoutAssignments(
      [{ itemId: "i1", slot: "HEAD" }],
      items,
      USER,
      NOW,
    );
    expect(out.assignments).toEqual([]);
    expect(out.invalidItems.length).toBe(1);
    expect(out.invalidItems[0]).toMatch(/is being imbued/);
  });

  it("accepts an item whose imbuing has already finished (past craftingFinishedAt)", () => {
    const items = [
      ui({
        id: "r1",
        itemId: "i1",
        name: "Imbued Blade",
        slotType: "HEAD",
        imbuements: [{ craftingFinishedAt: PAST }],
      }),
    ];
    const out = computeLoadoutAssignments(
      [{ itemId: "i1", slot: "HEAD" }],
      items,
      USER,
      NOW,
    );
    expect(out.assignments).toEqual([{ userItemId: "r1", slot: "HEAD" }]);
    expect(out.invalidItems).toEqual([]);
  });

  it("prefers a clean duplicate row over a sibling that is being imbued", () => {
    // Two owned units of i1: r1 is mid-imbue, r2 is clean. The clean unit must
    // be chosen rather than skipping the entry as invalid.
    const items = [
      ui({
        id: "r1",
        itemId: "i1",
        slotType: "HEAD",
        imbuements: [{ craftingFinishedAt: FUTURE }],
      }),
      ui({ id: "r2", itemId: "i1", slotType: "HEAD" }),
    ];
    const out = computeLoadoutAssignments(
      [{ itemId: "i1", slot: "HEAD" }],
      items,
      USER,
      NOW,
    );
    expect(out.assignments).toEqual([{ userItemId: "r2", slot: "HEAD" }]);
    expect(out.invalidItems).toEqual([]);
  });

  it("recovers a saved NONE-sentinel slot to a real slot instead of assigning NONE", () => {
    // "NONE" is a valid ItemSlots member (the unequipped sentinel), so a saved
    // entry carrying it must not be taken at face value via the primary branch.
    const items = [ui({ id: "r1", itemId: "i1", slotType: "HEAD" })];
    const out = computeLoadoutAssignments(
      [{ itemId: "i1", slot: "NONE" }],
      items,
      USER,
      NOW,
    );
    expect(out.assignments).toEqual([{ userItemId: "r1", slot: "HEAD" }]);
    expect(out.invalidItems).toEqual([]);
  });

  it("does not resolve a NONE slot type to the NONE sentinel slot", () => {
    // An invalid saved slot forces the fallback resolver; an item whose
    // slot type is NONE must be rejected, never assigned the NONE sentinel.
    const items = [ui({ id: "r1", itemId: "i1", name: "Junk", slotType: "NONE" })];
    const out = computeLoadoutAssignments(
      [{ itemId: "i1", slot: "ITEM_99" as unknown as ItemSlot }],
      items,
      USER,
      NOW,
    );
    expect(out.assignments).toEqual([]);
    expect(out.invalidItems[0]).toMatch(/invalid slot/);
  });

  it("re-resolves a saved slot incompatible with the item's slot type", () => {
    // A stale/corrupt loadout can carry a valid-enum slot ("CHEST") that does
    // not match the item's slot type ("HEAD"). It must not be equipped into
    // CHEST; the fallback resolver recovers a compatible HEAD slot instead.
    const items = [ui({ id: "r1", itemId: "i1", slotType: "HEAD" })];
    const out = computeLoadoutAssignments(
      [{ itemId: "i1", slot: "CHEST" }],
      items,
      USER,
      NOW,
    );
    expect(out.assignments).toEqual([{ userItemId: "r1", slot: "HEAD" }]);
    expect(out.invalidItems).toEqual([]);
  });

  describe("mastery gates", () => {
    const gatedBlade = ui({
      id: "blade",
      itemId: "blade",
      name: "Gated Blade",
      slotType: "HAND",
      requirements: { requiredNinjutsuMastery: 500 },
    });
    const buffArmor = (id: string, requirement?: number, slotType = "CHEST") =>
      ui({
        id,
        itemId: id,
        name: id,
        slotType,
        itemType: "ARMOR",
        effects: [ninjutsuBuff(600)],
        requirements: requirement ? { requiredNinjutsuMastery: requirement } : {},
      });

    it("rejects an item whose mastery requirement is unmet", () => {
      const out = computeLoadoutAssignments(
        [{ itemId: "blade", slot: "HAND_1" }],
        [gatedBlade],
        USER,
        NOW,
      );
      expect(out.assignments).toEqual([]);
      expect(out.invalidItems).toEqual(["Gated Blade requires 500 Ninjutsu Mastery"]);
    });

    it("assigns the item once the stored mastery meets it", () => {
      const out = computeLoadoutAssignments(
        [{ itemId: "blade", slot: "HAND_1" }],
        [gatedBlade],
        { ...USER, ninjutsuMastery: 500 },
        NOW,
      );
      expect(out.assignments).toEqual([{ userItemId: "blade", slot: "HAND_1" }]);
    });

    it("counts a mastery buff from armor in the same loadout", () => {
      const out = computeLoadoutAssignments(
        [
          { itemId: "armor", slot: "CHEST" },
          { itemId: "blade", slot: "HAND_1" },
        ],
        [buffArmor("armor"), gatedBlade],
        USER,
        NOW,
      );
      expect(out.assignments).toEqual([
        { userItemId: "armor", slot: "CHEST" },
        { userItemId: "blade", slot: "HAND_1" },
      ]);
    });

    it("ignores the buff of armor worn now but left out of the loadout", () => {
      const worn = { ...buffArmor("armor"), equipped: "CHEST" as const };
      const out = computeLoadoutAssignments(
        [{ itemId: "blade", slot: "HAND_1" }],
        [worn, gatedBlade],
        USER,
        NOW,
      );
      expect(out.assignments).toEqual([]);
    });

    it("counts a mastery buff from the equipped bloodline", () => {
      const out = computeLoadoutAssignments(
        [{ itemId: "blade", slot: "HAND_1" }],
        [gatedBlade],
        { ...USER, bloodline: { effects: [ninjutsuBuff(600)] } },
        NOW,
      );
      expect(out.assignments).toEqual([{ userItemId: "blade", slot: "HAND_1" }]);
    });

    it("does not let gated armor unlock itself", () => {
      const out = computeLoadoutAssignments(
        [{ itemId: "armor", slot: "CHEST" }],
        [buffArmor("armor", 500)],
        USER,
        NOW,
      );
      expect(out.assignments).toEqual([]);
    });

    it("does not let two gated pieces unlock each other", () => {
      const out = computeLoadoutAssignments(
        [
          { itemId: "armor", slot: "CHEST" },
          { itemId: "helm", slot: "HEAD" },
        ],
        [buffArmor("armor", 500), buffArmor("helm", 500, "HEAD")],
        USER,
        NOW,
      );
      expect(out.assignments).toEqual([]);
      expect(out.invalidItems).toHaveLength(2);
    });
  });
});

describe("computeAutoEquipAssignments", () => {
  it("does not let costly furniture occupy an equipment slot", () => {
    const items = [
      ui({
        id: "chair-row",
        itemId: "chair",
        itemType: "FURNITURE",
        slotType: "HEAD",
        cost: 999,
      }),
      ui({
        id: "armor-row",
        itemId: "armor",
        itemType: "ARMOR",
        slotType: "HEAD",
        cost: 10,
      }),
    ];
    const out = computeAutoEquipAssignments(items, USER, NOW);
    expect(out.assignments).toEqual([{ userItemId: "armor-row", slot: "HEAD" }]);
  });

  it("assigns the highest-cost item to a contended slot", () => {
    const items = [
      ui({ id: "cheap", itemId: "c", slotType: "HEAD", cost: 10 }),
      ui({ id: "dear", itemId: "d", slotType: "HEAD", cost: 500 }),
    ];
    const out = computeAutoEquipAssignments(items, USER, NOW);
    expect(out.assignments).toEqual([{ userItemId: "dear", slot: "HEAD" }]);
    expect(out.hasUnequipped).toBe(true);
    expect(out.hasAvailableSlots).toBe(true);
  });

  it("never assigns two items to the same slot", () => {
    const items = [
      ui({ id: "r1", itemId: "i1", slotType: "HEAD", cost: 20 }),
      ui({ id: "r2", itemId: "i2", slotType: "HEAD", cost: 10 }),
    ];
    const out = computeAutoEquipAssignments(items, USER, NOW);
    const slots = out.assignments.map((a) => a.slot);
    expect(new Set(slots).size).toBe(slots.length);
    expect(out.assignments.length).toBe(1);
  });

  it("does not steal an already-occupied slot", () => {
    const items = [
      ui({ id: "worn", itemId: "i1", slotType: "HEAD", equipped: "HEAD", cost: 1 }),
      ui({ id: "spare", itemId: "i2", slotType: "HEAD", cost: 999 }),
    ];
    const out = computeAutoEquipAssignments(items, USER, NOW);
    expect(out.assignments).toEqual([]);
    expect(out.hasUnequipped).toBe(true);
    expect(out.hasAvailableSlots).toBe(true);
  });

  it("fills distinct compatible slots in ItemSlots order", () => {
    const items = [
      ui({ id: "r1", itemId: "i1", slotType: "ITEM", cost: 30 }),
      ui({ id: "r2", itemId: "i2", slotType: "ITEM", cost: 20 }),
    ];
    const out = computeAutoEquipAssignments(items, USER, NOW);
    expect(out.assignments).toEqual([
      { userItemId: "r1", slot: "ITEM_1" },
      { userItemId: "r2", slot: "ITEM_2" },
    ]);
  });

  it("lets a cheaper item take a slot when the costlier one fails validation", () => {
    const items = [
      ui({
        id: "locked",
        itemId: "high",
        slotType: "HEAD",
        cost: 999,
        requiredLevel: 999,
      }),
      ui({ id: "ok", itemId: "low", slotType: "HEAD", cost: 1 }),
    ];
    const out = computeAutoEquipAssignments(items, USER, NOW);
    expect(out.assignments).toEqual([{ userItemId: "ok", slot: "HEAD" }]);
  });

  it("prefers a cheaper armor the user can wear over a costlier mastery-gated one", () => {
    const items = [
      ui({
        id: "gated",
        itemId: "gated",
        slotType: "CHEST",
        itemType: "ARMOR",
        cost: 999,
        requirements: { requiredTaijutsuMastery: 50_000 },
      }),
      ui({
        id: "usable",
        itemId: "usable",
        slotType: "CHEST",
        itemType: "ARMOR",
        cost: 1,
      }),
    ];
    const out = computeAutoEquipAssignments(items, USER, NOW);
    expect(out.assignments).toEqual([{ userItemId: "usable", slot: "CHEST" }]);

    const trained = computeAutoEquipAssignments(
      items,
      { ...USER, taijutsuMastery: 50_000 },
      NOW,
    );
    expect(trained.assignments).toEqual([{ userItemId: "gated", slot: "CHEST" }]);
  });

  it("enforces a single accessory across already-equipped and new assignments", () => {
    const items = [
      ui({
        id: "worn",
        itemId: "acc1",
        slotType: "ITEM",
        itemType: "ACCESSORY",
        equipped: "ITEM_1",
        cost: 1,
      }),
      ui({
        id: "spare",
        itemId: "acc2",
        slotType: "ITEM",
        itemType: "ACCESSORY",
        cost: 999,
      }),
    ];
    const out = computeAutoEquipAssignments(items, USER, NOW);
    expect(out.assignments).toEqual([]);
  });

  it("enforces maxEquips against already-equipped instances", () => {
    const items = [
      ui({
        id: "worn",
        itemId: "i1",
        slotType: "ITEM",
        maxEquips: 1,
        equipped: "ITEM_1",
        cost: 1,
      }),
      ui({ id: "spare", itemId: "i1", slotType: "ITEM", maxEquips: 1, cost: 999 }),
    ];
    const out = computeAutoEquipAssignments(items, USER, NOW);
    expect(out.assignments).toEqual([]);
  });

  it("skips home / auction / crafting / imbuing / bloodline items", () => {
    const items = [
      ui({ id: "home", itemId: "h", slotType: "HEAD", storedAtHome: true, cost: 9 }),
      ui({ id: "auc", itemId: "a", slotType: "CHEST", isInAuction: true, cost: 9 }),
      ui({
        id: "craft",
        itemId: "c",
        slotType: "LEGS",
        craftingFinishedAt: FUTURE,
        cost: 9,
      }),
      ui({
        id: "imbue",
        itemId: "i",
        slotType: "FEET",
        imbuements: [{ craftingFinishedAt: FUTURE }],
        cost: 9,
      }),
      ui({
        id: "bl",
        itemId: "b",
        slotType: "WAIST",
        bloodlineId: "other",
        cost: 9,
      }),
    ];
    const out = computeAutoEquipAssignments(items, USER, NOW);
    expect(out.assignments).toEqual([]);
    expect(out.hasUnequipped).toBe(true);
  });

  it("reports no unequipped items when everything is already worn", () => {
    const items = [ui({ id: "r1", itemId: "i1", slotType: "HEAD", equipped: "HEAD" })];
    const out = computeAutoEquipAssignments(items, USER, NOW);
    expect(out.hasUnequipped).toBe(false);
    expect(out.assignments).toEqual([]);
  });

  it("allows two hand weapons but only one hand armor", () => {
    const weapons = computeAutoEquipAssignments(
      [
        ui({ id: "w1", itemId: "w1", slotType: "HAND", itemType: "WEAPON", cost: 2 }),
        ui({ id: "w2", itemId: "w2", slotType: "HAND", itemType: "WEAPON", cost: 1 }),
      ],
      USER,
      NOW,
    );
    expect(weapons.assignments).toEqual([
      { userItemId: "w1", slot: "HAND_1" },
      { userItemId: "w2", slot: "HAND_2" },
    ]);

    const armor = computeAutoEquipAssignments(
      [
        ui({ id: "a1", itemId: "a1", slotType: "HAND", itemType: "ARMOR", cost: 2 }),
        ui({ id: "a2", itemId: "a2", slotType: "HAND", itemType: "ARMOR", cost: 1 }),
      ],
      USER,
      NOW,
    );
    expect(armor.assignments).toEqual([{ userItemId: "a1", slot: "HAND_1" }]);
  });

  it("does not assign the NONE sentinel for a NONE slot type", () => {
    const items = [
      ui({ id: "r1", itemId: "i1", name: "Junk", slotType: "NONE", cost: 9 }),
    ];
    const out = computeAutoEquipAssignments(items, USER, NOW);
    expect(out.assignments).toEqual([]);
    expect(out.hasUnequipped).toBe(true);
  });
});

describe("COSMETIC item type", () => {
  it("keeps dedicated cosmetics out of automatic and saved equipment loadouts", () => {
    const items = [
      ui({
        id: "cosmetic-row",
        itemId: "cosmetic",
        itemType: "COSMETIC",
        slotType: "HEAD",
        cost: 999,
      }),
      ui({
        id: "helmet-row",
        itemId: "helmet",
        itemType: "ARMOR",
        slotType: "HEAD",
        cost: 10,
      }),
    ];
    expect(computeAutoEquipAssignments(items, USER, NOW).assignments).toEqual([
      { userItemId: "helmet-row", slot: "HEAD" },
    ]);
    const loadout = computeLoadoutAssignments(
      [
        { itemId: "cosmetic", slot: "HEAD" },
        { itemId: "helmet", slot: "HEAD" },
      ],
      items,
      USER,
      NOW,
    );
    expect(loadout.assignments).toEqual([{ userItemId: "helmet-row", slot: "HEAD" }]);
    expect(loadout.invalidItems[0]).toContain("Make Cosmetic");
  });

  it("keeps target slots while preventing normal equipment and progression", () => {
    expect(ItemTypes).toContain("COSMETIC");
    expect(NonActionItemTypes).toContain("COSMETIC");
    expect(cosmeticSlotsForItem({ itemType: "COSMETIC", slot: "HAND" })).toEqual([
      "HAND_1",
      "HAND_2",
    ]);
    expect(cosmeticSlotsForItem({ itemType: "COSMETIC", slot: "HEAD" })).toEqual([
      "HEAD",
    ]);
    expect(cosmeticSlotsForItem({ itemType: "COSMETIC", slot: "ITEM" })).toHaveLength(
      6,
    );
    expect(cosmeticSlotsForItem({ itemType: "COSMETIC", slot: "NONE" })).toEqual([]);
    expect(
      canEquipAdditional(info({ itemType: "COSMETIC", slot: "HAND" }), []),
    ).toContain("Look on the Items page");
    expect(showsItemLevelBadge({ itemType: "COSMETIC", slot: "HAND" })).toBe(false);
  });
});

describe("FURNITURE item type", () => {
  it("keeps ordinary inventory and home capacity without equipment progression", () => {
    expect(ItemTypes).toContain("FURNITURE");
    expect(NonActionItemTypes).toContain("FURNITURE");
    const furniture = { itemType: "FURNITURE", slot: "NONE" };
    expect(getInventoryBucket(furniture)).toBe("normal");
    expect(getHomeStorageBucket(furniture)).toBe("furniture");
    expect(showsItemLevelBadge(furniture)).toBe(false);
    expect(
      userItemActionBadges([
        { id: "chair-row", quantity: 2, level: 20, item: furniture },
      ]),
    ).toEqual({
      counts: [{ id: "chair-row", quantity: 2 }],
      levels: [],
    });
  });
});

describe("COOKING item type", () => {
  it("is part of ItemTypes and NonActionItemTypes", () => {
    expect(ItemTypes).toContain("COOKING");
    expect(NonActionItemTypes).toContain("COOKING");
  });

  it("hides level badges like materials", () => {
    expect(showsItemLevelBadge({ itemType: "COOKING", slot: "ITEM" })).toBe(false);
    expect(showsItemLevelBadge({ itemType: "MATERIAL", slot: "ITEM" })).toBe(false);
    expect(showsItemLevelBadge({ itemType: "WEAPON", slot: "HAND" })).toBe(true);
  });
});

describe("backpack storage usage", () => {
  it("names the slots held by listings, offers and crafts in a full inventory", () => {
    const held = (auction: number, crafting: number) => ({ auction, crafting });
    expect(getInventoryBucketFullMessage("normal")).toBe("Inventory is full");
    expect(getInventoryBucketFullMessage("normal", held(0, 0))).toBe(
      "Inventory is full",
    );
    expect(getInventoryBucketFullMessage("normal", held(1, 0))).toBe(
      "Inventory is full (1 slot is held by an auction listing or trade offer)",
    );
    expect(getInventoryBucketFullMessage("materials", held(3, 0))).toBe(
      "Materials inventory is full (3 slots are held by auction listings or trade offers)",
    );
    expect(getInventoryBucketFullMessage("normal", held(0, 1))).toBe(
      "Inventory is full (1 slot is held by an unfinished craft)",
    );
    expect(getInventoryBucketFullMessage("cooking", held(0, 2))).toBe(
      "Cooking inventory is full (2 slots are held by unfinished crafts)",
    );
    expect(getInventoryBucketFullMessage("normal", held(1, 1))).toBe(
      "Inventory is full (2 slots are held: 1 by an auction listing or trade offer, 1 by an unfinished craft)",
    );
    expect(getInventoryBucketFullMessage("normal", held(2, 1))).toBe(
      "Inventory is full (3 slots are held: 2 by auction listings or trade offers, 1 by an unfinished craft)",
    );
  });

  it.each(ItemSlots.filter((slot) => slot !== "NONE"))(
    "excludes stacks equipped in %s",
    (equipped) => {
      expect(countsTowardInventoryStorage({ storedAtHome: false, equipped })).toBe(
        false,
      );
    },
  );

  it("counts unequipped carried stacks and excludes home storage", () => {
    expect(
      countsTowardInventoryStorage({ storedAtHome: false, equipped: "NONE" }),
    ).toBe(true);
    expect(countsTowardInventoryStorage({ storedAtHome: true, equipped: "NONE" })).toBe(
      false,
    );
  });
});

describe("inventory and home storage buckets", () => {
  it("prioritizes dedicated types over event flag", () => {
    expect(getInventoryBucket({ itemType: "COOKING", isEventItem: true })).toBe(
      "cooking",
    );
    expect(getInventoryBucket({ itemType: "MATERIAL", isEventItem: true })).toBe(
      "materials",
    );
    expect(getInventoryBucket({ itemType: "CONSUMABLE", isEventItem: true })).toBe(
      "event",
    );
    expect(getInventoryBucket({ itemType: "WEAPON", isEventItem: false })).toBe(
      "normal",
    );
  });

  it("maps home storage with event items using ordinary capacity", () => {
    expect(getHomeStorageBucket({ itemType: "COOKING" })).toBe("cooking");
    expect(getHomeStorageBucket({ itemType: "MATERIAL" })).toBe("materials");
    expect(getHomeStorageBucket({ itemType: "CONSUMABLE" })).toBe("normal");
  });

  it("keeps cards in their own capped bucket, event flag or not", () => {
    expect(getInventoryBucket({ itemType: "CARD", isEventItem: true })).toBe("cards");
    expect(getInventoryBucketCapacity("cards", {} as never)).toBe(CARDS_BASE_SLOTS);
  });

  it("keeps cooking out of normal and materials buckets", () => {
    const cooking = { itemType: "COOKING", isEventItem: false };
    expect(getInventoryBucket(cooking)).not.toBe("normal");
    expect(getInventoryBucket(cooking)).not.toBe("materials");
    expect(getInventoryBucket(cooking)).not.toBe("event");
  });
});

describe("cooking capacity", () => {
  const user = (over: Partial<UserData> = {}) =>
    ({
      staffAccount: false,
      federalStatus: "NONE",
      extraItemSlots: 0,
      ...over,
    }) as UserData;

  it("mirrors materials base, federal, and purchased extras", () => {
    expect(calcMaxCookingItems(user())).toBe(COOKING_BASE_SLOTS);
    expect(calcMaxCookingItems(user({ federalStatus: "NORMAL" }))).toBe(
      COOKING_BASE_SLOTS + FED_COOKING_SLOTS.NORMAL,
    );
    expect(calcMaxCookingItems(user({ federalStatus: "SILVER" }))).toBe(
      COOKING_BASE_SLOTS + FED_COOKING_SLOTS.SILVER,
    );
    expect(calcMaxCookingItems(user({ federalStatus: "GOLD" }))).toBe(
      COOKING_BASE_SLOTS + FED_COOKING_SLOTS.GOLD,
    );
    expect(calcMaxCookingItems(user({ extraItemSlots: 3 }))).toBe(
      COOKING_BASE_SLOTS + 3,
    );
    expect(calcMaxCookingItems(user())).toBe(calcMaxMaterials(user()));
    expect(calcMaxCookingItems(user())).toBe(MATERIALS_BASE_SLOTS);
  });

  it("uses homeStorage - 10 for house materials and cooking capacity", () => {
    expect(calcMaxHouseSpecialItems(25)).toBe(15);
    expect(calcMaxHouseSpecialItems(5)).toBe(0);
  });

  it("reports cooking-specific full messages and capacity", () => {
    expect(getInventoryBucketFullMessage("cooking")).toBe("Cooking inventory is full");
    expect(getInventoryBucketCapacity("cooking", user({ federalStatus: "GOLD" }))).toBe(
      COOKING_BASE_SLOTS + FED_COOKING_SLOTS.GOLD,
    );
    expect(getHomeStorageBucketFullMessage("cooking")).toBe(
      "Your home cooking storage is full",
    );
  });

  it("does not consume normal or materials capacity for cooking items", () => {
    const cooking = { itemType: "COOKING" as const, isEventItem: false };
    expect(getInventoryBucket(cooking)).toBe("cooking");
    expect(getHomeStorageBucket(cooking)).toBe("cooking");
    expect(getInventoryBucketFullMessage(getInventoryBucket(cooking))).not.toBe(
      "Inventory is full",
    );
    expect(getInventoryBucketFullMessage(getInventoryBucket(cooking))).not.toBe(
      "Materials inventory is full",
    );
  });
});

describe("getItemStackMergeBucketKey", () => {
  const row = {
    storedAtHome: false,
    equipped: "NONE" as const,
    activeVariantId: null,
    level: 1,
  };

  it("groups consumables across ownership levels", () => {
    const item = { itemType: "CONSUMABLE" as const };
    expect(getItemStackMergeBucketKey(item, row)).toBe(
      getItemStackMergeBucketKey(item, { ...row, level: 15 }),
    );
  });

  it("keeps equipment ownership levels separate", () => {
    const item = { itemType: "WEAPON" as const };
    expect(getItemStackMergeBucketKey(item, row)).not.toBe(
      getItemStackMergeBucketKey(item, { ...row, level: 15 }),
    );
  });

  it("keeps storage, equipment slots and cosmetic selections separate", () => {
    const item = { itemType: "CONSUMABLE" as const };
    for (const other of [
      { ...row, storedAtHome: true },
      { ...row, equipped: "HAND_1" as const },
      { ...row, activeVariantId: "variant-id" },
    ]) {
      expect(getItemStackMergeBucketKey(item, row)).not.toBe(
        getItemStackMergeBucketKey(item, other),
      );
    }
  });
});

describe("countMergeableStackTypes", () => {
  const now = new Date("2026-11-12T12:00:00Z");
  const stack = (quantity: number, overrides: Record<string, unknown> = {}) => ({
    itemId: "kunai",
    quantity,
    storedAtHome: false,
    isInAuction: false,
    craftingFinishedAt: null,
    equipped: "NONE" as const,
    activeVariantId: null,
    level: 1,
    imbuements: [],
    item: { itemType: "CONSUMABLE" as const, stackSize: 10 },
    ...overrides,
  });

  it.each([[[25]], [[25, 3]]])(
    "skips stacks %p holding more than their rows can at the stack size",
    (quantities) => {
      expect(
        countMergeableStackTypes(
          quantities.map((quantity) => stack(quantity)),
          false,
          now,
        ),
      ).toBe(0);
    },
  );

  it("counts stacks above the stack size whose total exactly fills their rows", () => {
    expect(countMergeableStackTypes([stack(25), stack(3), stack(1)], false, now)).toBe(
      1,
    );
  });

  it("counts an item type whose carried stacks can be packed tighter", () => {
    expect(countMergeableStackTypes([stack(4), stack(3)], false, now)).toBe(1);
    expect(countMergeableStackTypes([stack(7), stack(7)], false, now)).toBe(1);
  });

  it("skips stacks that are already packed", () => {
    expect(countMergeableStackTypes([stack(10), stack(5)], false, now)).toBe(0);
    expect(countMergeableStackTypes([stack(4)], false, now)).toBe(0);
  });

  it("counts each item type once", () => {
    const shuriken = { itemId: "shuriken" };
    const rows = [stack(1), stack(1), stack(1), stack(1, shuriken), stack(1, shuriken)];
    expect(countMergeableStackTypes(rows, false, now)).toBe(2);
  });

  it("leaves out rows the merge does not touch", () => {
    for (const other of [
      { storedAtHome: true },
      { isInAuction: true },
      { imbuements: [{}] },
      { craftingFinishedAt: new Date("2026-11-12T13:00:00Z") },
      { equipped: "HAND_1" as const },
      { item: { itemType: "CONSUMABLE" as const, stackSize: 1 } },
    ]) {
      expect(countMergeableStackTypes([stack(1), stack(1, other)], false, now)).toBe(0);
    }
  });

  it("checks home storage on its own", () => {
    const home = { storedAtHome: true };
    expect(countMergeableStackTypes([stack(1, home), stack(1, home)], true, now)).toBe(
      1,
    );
    expect(countMergeableStackTypes([stack(1), stack(1)], true, now)).toBe(0);
  });
});

describe("userItemDisplay", () => {
  const ui = {
    item: { name: "Blade" },
    durability: 7,
    level: 3,
    experience: 40,
    imbuements: [
      { craftingFinishedAt: null, item: { name: "Fire Seal" } },
      {
        craftingFinishedAt: new Date(NOW.getTime() + 1000),
        item: { name: "Water Seal" },
      },
    ],
  };

  it("carries the owned stats and finished imbuements onto the item", () => {
    expect(userItemDisplay(ui, ui.item, NOW)).toEqual({
      name: "Blade",
      imbuements: [{ name: "Fire Seal" }],
      curDurability: 7,
      level: 3,
      experience: 40,
    });
  });

  it("shows a variant in place of the base item", () => {
    expect(userItemDisplay(ui, { name: "Gilded Blade" }, NOW).name).toBe(
      "Gilded Blade",
    );
  });
});

describe("finishedImbuements", () => {
  it("keeps the rows finished at or before now", () => {
    const row = (id: string, craftingFinishedAt: Date | null) => ({
      id,
      craftingFinishedAt,
    });
    const ui = {
      imbuements: [
        row("done", new Date(NOW.getTime() - 1)),
        row("boundary", NOW),
        row("legacy", null),
        row("active", new Date(NOW.getTime() + 1)),
      ],
    };
    expect(finishedImbuements(ui, NOW).map((i) => i.id)).toEqual([
      "done",
      "boundary",
      "legacy",
    ]);
  });

  it("counts an item as imbuing only while an imbuement finishes after now", () => {
    const at = (craftingFinishedAt: Date | null) => ({
      imbuements: [{ craftingFinishedAt }],
    });
    expect(isImbuing(at(new Date(NOW.getTime() + 1)), NOW)).toBe(true);
    expect(isImbuing(at(NOW), NOW)).toBe(false);
    expect(isImbuing(at(null), NOW)).toBe(false);
    expect(isImbuing({ imbuements: [] }, NOW)).toBe(false);
  });
});

describe("finishedImbuementItems", () => {
  it("returns the items of finished imbuements and skips ones still crafting", () => {
    const ui = {
      imbuements: [
        { craftingFinishedAt: null, item: { name: "Fire Seal" } },
        {
          craftingFinishedAt: new Date(NOW.getTime() - 1000),
          item: { name: "Wind Seal" },
        },
        {
          craftingFinishedAt: new Date(NOW.getTime() + 1000),
          item: { name: "Water Seal" },
        },
      ],
    };
    expect(finishedImbuementItems(ui, NOW).map((i) => i.name)).toEqual([
      "Fire Seal",
      "Wind Seal",
    ]);
  });

  it("returns an empty list for items without imbuements", () => {
    expect(finishedImbuementItems({ imbuements: [] }, NOW)).toEqual([]);
  });
});

describe("item economy values", () => {
  const user = {
    staffAccount: false,
    federalStatus: "NONE",
    extraItemSlots: 0,
    anbuId: null,
  } as unknown as UserData;
  const owned = (item: Record<string, unknown>) =>
    ({
      quantity: 1,
      durability: 0,
      item: { cost: 1000, isEventItem: false, effects: [], maxDurability: 10, ...item },
    }) as unknown as Parameters<typeof calcItemRepairCost>[0];

  it("starts the carried inventory at 20 slots", () => {
    expect(calcMaxItems(user)).toBe(20 + FED_INVENTORY_SLOTS.NONE);
  });

  it("sells at the 80% base discount, capped at 95%", () => {
    expect(calcItemSellingPrice(user, owned({}), undefined)).toBe(200);
    expect(
      calcItemSellingPrice(user, owned({ effects: [{ type: "heal" }] }), undefined),
    ).toBe(50);
  });

  it.each([
    ["COMMON", 50],
    ["RARE", 200],
    ["EPIC", 400],
    ["LEGENDARY", 800],
    ["UNKNOWN", 0],
    ["constructor", 0],
  ])("prices %s repairs from their base cost", (rarity, base) => {
    expect(calcItemRepairCost(owned({ rarity }))).toBe(
      Math.ceil(base * 10 * DURABILITY_POINT_PRICE_PERCENT),
    );
  });
});

describe("card sale values", () => {
  const anbu = { anbuId: "anbu-squad" } as unknown as UserData;
  const plain = { anbuId: null } as unknown as UserData;
  const discountHall = [
    {
      level: 5,
      temporaryLevelBonus: 0,
      temporaryLevelBonusExpiresAt: null,
      raidBoostExpiresAt: null,
      itemDiscountPerLvl: 2,
    },
  ] as unknown as VillageStructure[];
  const ownedCard = (
    rarity: string,
    cardData: Record<string, unknown> = {},
    quantity = 1,
  ) =>
    ({
      quantity,
      item: {
        id: `card-${rarity}`,
        itemType: "CARD",
        rarity,
        cost: 1500,
        isEventItem: false,
        inShop: true,
        effects: [],
        cardData: { ...DEFAULT_CARD_DATA, ...cardData },
      },
    }) as unknown as Parameters<typeof calcItemSellingPrice>[1];

  it.each([
    ["COMMON", plain, undefined],
    ["RARE", anbu, undefined],
    ["EPIC", plain, discountHall],
    ["LEGENDARY", anbu, discountHall],
  ] as const)(
    "pays the fixed %s value whatever the stall price, ANBU or village discounts",
    (rarity, user, structures) => {
      expect(calcItemSellingPrice(user, ownedCard(rarity, {}, 3), structures)).toBe(
        KESSEN_CARD_SELL_VALUES[rarity] * 3,
      );
    },
  );

  it("pays nothing for leaders, Forbidden variants or an unknown rarity", () => {
    const leader = ownedCard("COMMON", { kind: "LEADER", row: null });
    const forbidden = ownedCard("LEGENDARY", {
      variant: "FORBIDDEN",
      baseCardId: "kessen-moonprowler",
    });
    expect(calcItemSellingPrice(plain, leader, undefined)).toBe(0);
    expect(calcItemSellingPrice(plain, forbidden, undefined)).toBe(0);
    expect(calcItemSellingPrice(plain, ownedCard("constructor"), undefined)).toBe(0);
  });

  it("marks leaders, Forbidden variants and the First Bundle unsellable", () => {
    const item = (patch: Record<string, unknown>) => ({
      id: "kessen-moonprowler",
      itemType: "CARD" as const,
      cardData: DEFAULT_CARD_DATA,
      ...patch,
    });
    expect(isUnsellableCard(item({}))).toBe(false);
    expect(
      isUnsellableCard(item({ cardData: { ...DEFAULT_CARD_DATA, kind: "LEADER" } })),
    ).toBe(true);
    expect(
      isUnsellableCard(
        item({ cardData: { ...DEFAULT_CARD_DATA, variant: "FORBIDDEN" } }),
      ),
    ).toBe(true);
    expect(
      isUnsellableCard(
        item({
          id: KESSEN_FIRST_BUNDLE_ITEM_ID,
          itemType: "CONSUMABLE",
          cardData: null,
        }),
      ),
    ).toBe(true);
    expect(
      isUnsellableCard(item({ id: "kessen-pack-paper", itemType: "CONSUMABLE" })),
    ).toBe(false);
  });
});
