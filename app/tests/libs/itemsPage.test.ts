import { describe, expect, it } from "bun:test";
import type { ItemSlot, ItemType } from "@/drizzle/constants";
import type { UserItemWithRelations } from "@/drizzle/schema";
import { compatibleEquipSlots, type InventorySlotRow } from "@/libs/item";
import {
  backpackFilterChips,
  cardTargetSlot,
  countHeldInventorySlots,
  countUnlistedBagStacks,
  dropTargetsFor,
  equipLimitReason,
  filterBackpack,
  fittingSlots,
  hasRarity,
  inSlot,
  isInBag,
  isNewItem,
  itemPlaceName,
  itemSlotLayout,
  needsPouchPick,
  offeredSlots,
  overLimitNote,
  rankSlotCandidates,
  rarityCounts,
  secondAccessoryReason,
  slotName,
  sortBackpack,
  toggleRarity,
  unlistedBagStacksNote,
} from "@/libs/itemsPage";

const NOTHING_WORN = itemSlotLayout([]);

type Fixture = {
  id: string;
  rarity?: string;
  itemType?: string;
  slot?: string;
  durability?: number;
  maxDurability?: number;
  equipped?: ItemSlot;
  createdAt?: Date;
};

/** A carried user item with only the fields the rules read. */
const userItem = ({
  id,
  rarity = "COMMON",
  itemType = "WEAPON",
  slot = "HAND",
  durability = 0,
  maxDurability = 0,
  equipped = "NONE",
  createdAt = new Date("2026-01-01T00:00:00Z"),
}: Fixture) =>
  ({
    id,
    durability,
    quantity: 1,
    equipped,
    createdAt,
    storedAtHome: false,
    isInAuction: false,
    craftingFinishedAt: null,
    item: { id: `item-${id}`, name: id, rarity, itemType, slot, maxDurability },
  }) as unknown as UserItemWithRelations;

const ids = (rows: { id: string }[]) => rows.map((row) => row.id);

describe("backpack sorting", () => {
  const rows = [
    userItem({ id: "Common100", rarity: "COMMON", durability: 50, maxDurability: 50 }),
    userItem({ id: "Epic60", rarity: "EPIC", durability: 30, maxDurability: 50 }),
    userItem({ id: "EpicNoDur", rarity: "EPIC" }),
    userItem({
      id: "Legendary40",
      rarity: "LEGENDARY",
      durability: 20,
      maxDurability: 50,
    }),
    userItem({ id: "Epic100", rarity: "EPIC", durability: 50, maxDurability: 50 }),
  ];

  it("sorts by rarity then durability then name", () => {
    expect(ids(sortBackpack(rows, "rarity"))).toEqual([
      "Legendary40",
      "Epic100",
      "EpicNoDur",
      "Epic60",
      "Common100",
    ]);
  });

  it("sorts by each key", () => {
    const mixed = [
      userItem({
        id: "b-scroll",
        itemType: "CONSUMABLE",
        slot: "ITEM",
        createdAt: new Date("2026-03-01"),
      }),
      userItem({
        id: "a-vest",
        itemType: "ARMOR",
        slot: "CHEST",
        durability: 10,
        maxDurability: 50,
        createdAt: new Date("2026-01-01"),
      }),
      userItem({
        id: "c-sword",
        itemType: "WEAPON",
        slot: "HAND",
        durability: 40,
        maxDurability: 50,
        createdAt: new Date("2026-02-01"),
      }),
    ];
    expect(ids(sortBackpack(mixed, "name"))).toEqual(["a-vest", "b-scroll", "c-sword"]);
    expect(ids(sortBackpack(mixed, "type"))).toEqual(["c-sword", "b-scroll", "a-vest"]);
    expect(ids(sortBackpack(mixed, "slot"))).toEqual(["a-vest", "c-sword", "b-scroll"]);
    expect(ids(sortBackpack(mixed, "newest"))).toEqual([
      "b-scroll",
      "c-sword",
      "a-vest",
    ]);
    // Most worn first, so repairs are easy to find; items that never wear come last.
    expect(ids(sortBackpack(mixed, "durability"))).toEqual([
      "a-vest",
      "c-sword",
      "b-scroll",
    ]);
  });

  it("does not reorder the input", () => {
    const before = ids(rows);
    sortBackpack(rows, "rarity");
    expect(ids(rows)).toEqual(before);
  });

  it("sorts by the displayed active variant name, including name tie-breaks", () => {
    const swords = ["Alpha Blade", "Zebra Blade"].map((id, index) => {
      const base = userItem({ id });
      return {
        ...base,
        activeVariantId: "active",
        item: {
          ...base.item,
          variants: [
            {
              id: "active",
              image: "/blade.webp",
              name: index === 0 ? "Zebra Blade" : "Alpha Blade",
            },
          ],
        },
      } as UserItemWithRelations;
    });
    for (const sort of [
      "name",
      "rarity",
      "type",
      "slot",
      "newest",
      "durability",
    ] as const) {
      expect(ids(sortBackpack(swords, sort))).toEqual(["Zebra Blade", "Alpha Blade"]);
    }
  });

  it.each([null, "missing", "unnamed"])(
    "sorts by the base name when the active variant is %j",
    (activeVariantId) => {
      const base = userItem({ id: "Alpha Blade" });
      const sword = {
        ...base,
        activeVariantId,
        item: {
          ...base.item,
          variants: [{ id: "unnamed", image: "/blade.webp", name: null }],
        },
      } as unknown as UserItemWithRelations;
      expect(
        ids(sortBackpack([userItem({ id: "Zebra Blade" }), sword], "name")),
      ).toEqual(["Alpha Blade", "Zebra Blade"]);
    },
  );
});

describe("backpack filtering", () => {
  const rows = [
    userItem({ id: "Storm Shuriken", itemType: "WEAPON", slot: "THROWN" }),
    userItem({ id: "Healing Salve", itemType: "CONSUMABLE", slot: "ITEM" }),
    userItem({
      id: "Worn Vest",
      itemType: "ARMOR",
      slot: "CHEST",
      durability: 10,
      maxDurability: 50,
    }),
  ];

  it("filters by query and type and needs repair", () => {
    expect(ids(filterBackpack(rows, { query: "  salve ", type: "ALL" }))).toEqual([
      "Healing Salve",
    ]);
    expect(ids(filterBackpack(rows, { query: "", type: "WEAPON" }))).toEqual([
      "Storm Shuriken",
    ]);
    expect(ids(filterBackpack(rows, { query: "", type: "NEEDS_REPAIR" }))).toEqual([
      "Worn Vest",
    ]);
    expect(filterBackpack(rows, { query: "kunai", type: "ALL" })).toEqual([]);
  });

  it("finds the active variant's displayed name and retains the base name alias", () => {
    const base = userItem({ id: "Base Sword" });
    const sword = {
      ...base,
      activeVariantId: "blue",
      item: {
        ...base.item,
        variants: [
          { id: "blue", image: "/blue.webp", name: "Blue Sword" },
          { id: "red", image: "/red.webp", name: "Red Sword" },
        ],
      },
    } as UserItemWithRelations;
    expect(filterBackpack([sword], { query: "  BLUE sword ", type: "ALL" })).toEqual([
      sword,
    ]);
    expect(filterBackpack([sword], { query: "Base Sword", type: "WEAPON" })).toEqual([
      sword,
    ]);
    expect(filterBackpack([sword], { query: "Red Sword", type: "ALL" })).toEqual([]);
    expect(filterBackpack([sword], { query: "Blue Sword", type: "ARMOR" })).toEqual([]);
    expect(
      filterBackpack([sword], { query: "Blue Sword", type: "NEEDS_REPAIR" }),
    ).toEqual([]);
  });

  it.each([null, "missing"])(
    "finds only the base name when the active variant is %j",
    (activeVariantId) => {
      const base = userItem({ id: "Base Sword" });
      const sword = {
        ...base,
        activeVariantId,
        item: {
          ...base.item,
          variants: [{ id: "blue", image: "/blue.webp", name: "Blue Sword" }],
        },
      } as UserItemWithRelations;
      expect(filterBackpack([sword], { query: "Base Sword", type: "ALL" })).toEqual([
        sword,
      ]);
      expect(filterBackpack([sword], { query: "Blue Sword", type: "ALL" })).toEqual([]);
    },
  );

  it("builds chips from present types only", () => {
    expect(backpackFilterChips([...rows].reverse())).toEqual([
      { value: "ALL", label: "All", count: 3 },
      { value: "WEAPON", label: "Weapons", count: 1 },
      { value: "CONSUMABLE", label: "Consumables", count: 1 },
      { value: "ARMOR", label: "Armor", count: 1 },
      { value: "NEEDS_REPAIR", label: "Needs repair", count: 1 },
    ]);
    expect(
      backpackFilterChips(rows.slice(0, 2)).map((chip) => chip.value),
    ).not.toContain("NEEDS_REPAIR");
  });
});

describe("slot rules", () => {
  it("keeps dedicated cosmetics out of normal equipment choices while exposing their filter", () => {
    const cosmetic = userItem({ id: "Mask", itemType: "COSMETIC", slot: "HEAD" });
    expect(fittingSlots(cosmetic.item)).toEqual([]);
    expect(rankSlotCandidates([cosmetic], "HEAD", () => null, NOTHING_WORN)).toEqual(
      [],
    );
    expect(backpackFilterChips([cosmetic])).toContainEqual({
      value: "COSMETIC",
      label: "Cosmetics",
      count: 1,
    });
  });
  it("lists the fitting slots of hand and item gear", () => {
    expect(fittingSlots({ slot: "HAND", itemType: "WEAPON" } as never)).toEqual([
      "HAND_1",
      "HAND_2",
    ]);
    expect(fittingSlots({ slot: "ITEM", itemType: "CONSUMABLE" } as never)).toEqual([
      "ITEM_1",
      "ITEM_2",
      "ITEM_3",
      "ITEM_4",
      "ITEM_5",
      "ITEM_6",
    ]);
    expect(fittingSlots({ slot: "HEAD", itemType: "ARMOR" } as never)).toEqual([
      "HEAD",
    ]);
    expect(fittingSlots({ slot: "NONE", itemType: "MATERIAL" } as never)).toEqual([]);
    expect(fittingSlots({ slot: "ITEM", itemType: "MEAL" } as never)).toEqual([]);
    expect(fittingSlots({ slot: "ITEM", itemType: "FURNITURE" } as never)).toEqual([]);
    expect(fittingSlots({ slot: "NONE", itemType: "CARD" } as never)).toEqual([]);
  });

  it("fits an item that is never equipped nowhere, while a worn one can change hands", () => {
    const never = (slot: string, equipped: ItemSlot = "NONE") => {
      const ui = userItem({ id: `${slot} ${equipped}`, slot, equipped });
      return { ...ui, item: { ...ui.item, maxEquips: 0 } } as UserItemWithRelations;
    };
    for (const slot of ["HAND", "ITEM", "HEAD"])
      expect(fittingSlots(never(slot).item)).toEqual([]);
    expect(cardTargetSlot(never("ITEM").item, NOTHING_WORN)).toBeUndefined();
    expect(fittingSlots(never("ITEM").item, "ITEM_1")).toEqual([]);
    const worn = never("HAND", "HAND_1");
    expect(fittingSlots(worn.item, worn.equipped)).toEqual(["HAND_1", "HAND_2"]);
    expect(dropTargetsFor(worn, () => null, NOTHING_WORN)).toEqual(["HAND_2"]);
    const listed = rankSlotCandidates(
      [never("HAND"), worn],
      "HAND_2",
      () => null,
      NOTHING_WORN,
    );
    expect(listed.map((entry) => entry.userItem.id)).toEqual([worn.id]);
    const pouch = [never("ITEM"), never("ITEM", "ITEM_1")];
    expect(
      rankSlotCandidates(pouch, "ITEM_2", () => null, itemSlotLayout(pouch)),
    ).toEqual([]);
  });

  it("lists cards only in their own bag, not in All", () => {
    expect(isInBag("cards", "all")).toBe(false);
    expect(isInBag("cards", "cards")).toBe(true);
    expect(isInBag("normal", "all")).toBe(true);
    expect(isInBag("normal", "cards")).toBe(false);
  });

  it("ranks favorites first, moves after the backpack and mastery-blocked last", () => {
    const rows = [
      userItem({ id: "Current", rarity: "LEGENDARY", equipped: "HAND_1" }),
      userItem({
        id: "Common100",
        rarity: "COMMON",
        durability: 50,
        maxDurability: 50,
      }),
      userItem({
        id: "EpicBlocked",
        rarity: "EPIC",
        durability: 50,
        maxDurability: 50,
      }),
      userItem({ id: "Epic60", rarity: "EPIC", durability: 30, maxDurability: 50 }),
      userItem({ id: "OtherHand", rarity: "RARE", equipped: "HAND_2" }),
      userItem({
        id: "Legendary40",
        rarity: "LEGENDARY",
        durability: 20,
        maxDurability: 50,
      }),
      userItem({ id: "Helmet", rarity: "LEGENDARY", slot: "HEAD", itemType: "ARMOR" }),
      {
        ...userItem({ id: "FavoriteCommon", rarity: "COMMON" }),
        isFavorite: true,
      } as UserItemWithRelations,
    ];
    const candidates = rankSlotCandidates(
      rows,
      "HAND_1",
      (ui) => (ui.id === "EpicBlocked" ? "Needs 500 Taijutsu" : null),
      NOTHING_WORN,
    );
    expect(candidates.map((c) => c.userItem.id)).toEqual([
      "FavoriteCommon",
      "Legendary40",
      "Epic60",
      "Common100",
      "OtherHand",
      "EpicBlocked",
    ]);
    expect(candidates.find((c) => c.userItem.id === "OtherHand")?.equippedIn).toBe(
      "HAND_2",
    );
    expect(candidates.find((c) => c.userItem.id === "Epic60")?.equippedIn).toBeNull();
    expect(candidates.at(-1)?.blockedReason).toBe("Needs 500 Taijutsu");
  });

  it("drops onto fitting slots other than its own and never onto blocked ones", () => {
    const worn = userItem({ id: "Katana", equipped: "HAND_1" });
    expect(dropTargetsFor(worn, () => null, NOTHING_WORN)).toEqual(["HAND_2"]);
    const loose = userItem({ id: "Tanto" });
    expect(
      dropTargetsFor(
        loose,
        (_ui, slot) => (slot === "HAND_2" ? "Needs 500 Bukijutsu" : null),
        NOTHING_WORN,
      ),
    ).toEqual(["HAND_1"]);
    expect(
      dropTargetsFor(
        userItem({ id: "Ore", itemType: "MATERIAL", slot: "NONE" }),
        () => null,
        NOTHING_WORN,
      ),
    ).toEqual([]);
  });

  it("fills the picked slot, else the first hand or a free place in the pouch", () => {
    const blade = userItem({ id: "Tanto" }).item;
    expect(cardTargetSlot(blade, NOTHING_WORN)).toBe("HAND_1");
    expect(cardTargetSlot(blade, NOTHING_WORN, "HAND_2")).toBe("HAND_2");
    expect(cardTargetSlot(blade, NOTHING_WORN, "HEAD")).toBe("HAND_1");
    const pill = userItem({ id: "Pill", itemType: "CONSUMABLE", slot: "ITEM" }).item;
    expect(cardTargetSlot(pill, itemSlotLayout(wornIn(6)))).toBe("ITEM_4");
    expect(cardTargetSlot(pill, itemSlotLayout(wornIn(1, 2, 3, 4, 5, 6)))).toBe(
      "ITEM_6",
    );
    const ore = userItem({ id: "Ore", itemType: "MATERIAL", slot: "NONE" }).item;
    expect(cardTargetSlot(ore, NOTHING_WORN)).toBeUndefined();
  });

  it("names slots as players read them", () => {
    expect(slotName("HAND_2", NOTHING_WORN)).toBe("Hand 2");
    expect(slotName("HEAD", NOTHING_WORN)).toBe("Head");
    const placeOf = (slot: string, itemType: string) =>
      itemPlaceName(userItem({ id: "Any", slot, itemType }).item);
    expect(placeOf("HAND", "WEAPON")).toBe("Hand");
    expect(placeOf("ITEM", "CONSUMABLE")).toBe("Pouch");
    expect(placeOf("ITEM", "ARMOR")).toBe("Pouch");
    expect(placeOf("ITEM", "ACCESSORY")).toBe("Accessory");
  });

  /** Potions worn in these ITEM slots. */
  const wornIn = (...places: (1 | 2 | 3 | 4 | 5 | 6)[]) =>
    places.map((place) =>
      userItem({
        id: `Pill ${place}`,
        itemType: "CONSUMABLE",
        slot: "ITEM",
        equipped: `ITEM_${place}`,
      }),
    );
  const ring = (equipped: ItemSlot = "NONE", id = "Ring") =>
    userItem({ id, itemType: "ACCESSORY", slot: "ITEM", equipped });
  const ITEM_SLOTS = compatibleEquipSlots("ITEM");
  const namesOf = (layout: ReturnType<typeof itemSlotLayout>) =>
    ITEM_SLOTS.map((slot) => slotName(slot, layout));

  it("shows the worn accessory apart and numbers the other places as seen", () => {
    const layout = itemSlotLayout([...wornIn(1, 5), ring("ITEM_4")]);
    expect(layout.accessorySlot).toBe("ITEM_4");
    expect(namesOf(layout)).toEqual([
      "Pouch 1",
      "Pouch 2",
      "Pouch 3",
      "Accessory",
      "Pouch 4",
      "Pouch 5",
    ]);
    expect(inSlot("ITEM_4", layout)).toBe("as accessory");
    expect(inSlot("ITEM_5", layout)).toBe("in Pouch 4");
  });

  it("keeps an empty accessory place where it was while that stays free", () => {
    // Like equipping without a slot, from the back.
    expect(itemSlotLayout([]).accessorySlot).toBe("ITEM_6");
    expect(itemSlotLayout(wornIn(1, 6)).accessorySlot).toBe("ITEM_5");
    expect(itemSlotLayout(wornIn(1, 2), "ITEM_5").accessorySlot).toBe("ITEM_5");
    expect(itemSlotLayout(wornIn(1, 5), "ITEM_5").accessorySlot).toBe("ITEM_6");
    expect(itemSlotLayout([ring("ITEM_4")], "ITEM_5").accessorySlot).toBe("ITEM_4");
  });

  it("prefers a free saved accessory look after worn and remembered places", () => {
    const saved = ["ITEM_1", "ITEM_4"];
    const worn = wornIn(1, 3, 5);
    expect(itemSlotLayout(worn, undefined, saved).accessorySlot).toBe("ITEM_4");
    expect(itemSlotLayout(worn, "ITEM_2", saved).accessorySlot).toBe("ITEM_2");
    expect(itemSlotLayout(worn, null, saved).accessorySlot).toBeUndefined();
    expect(itemSlotLayout([ring("ITEM_3")], undefined, saved).accessorySlot).toBe(
      "ITEM_3",
    );
    expect(itemSlotLayout(wornIn(1, 4), undefined, saved).accessorySlot).toBe("ITEM_6");
  });

  it("shows six other items as six pouch places without one for an accessory", () => {
    const full = wornIn(1, 2, 3, 4, 5, 6);
    const layout = itemSlotLayout(full, "ITEM_3");
    expect(layout.accessorySlot).toBeUndefined();
    expect(namesOf(layout)).toEqual([1, 2, 3, 4, 5, 6].map((n) => `Pouch ${n}`));
    // An accessory can then replace any of them, picked by the player.
    const offered = offeredSlots(ring().item, layout);
    expect(offered).toEqual(ITEM_SLOTS);
    expect(needsPouchPick(offered, layout)).toBe(true);
    expect(cardTargetSlot(ring().item, layout, "ITEM_2")).toBe("ITEM_2");
  });

  it("keeps six pouch places once six other items left none for an accessory", () => {
    const layout = itemSlotLayout(wornIn(1, 2, 4, 5, 6), null);
    expect(layout.accessorySlot).toBeUndefined();
    expect(slotName("ITEM_3", layout)).toBe("Pouch 3");
    // Potions and accessories alike go in the free place, and nothing has to be picked.
    const pill = userItem({ id: "Pill", itemType: "CONSUMABLE", slot: "ITEM" });
    for (const { item } of [ring(), pill]) {
      expect(cardTargetSlot(item, layout)).toBe("ITEM_3");
      expect(needsPouchPick(offeredSlots(item, layout), layout)).toBe(false);
    }
    // Worn there, the accessory has a place.
    expect(itemSlotLayout([ring("ITEM_3")], null).accessorySlot).toBe("ITEM_3");
  });

  it("offers the accessory place to accessories and the pouch to the rest", () => {
    const pill = userItem({ id: "Pill", itemType: "CONSUMABLE", slot: "ITEM" });
    const crest = userItem({ id: "Storm Crest", itemType: "ARMOR", slot: "ITEM" });
    const carried = [pill, crest, ring(), ...wornIn(1)];
    const layout = itemSlotLayout(carried);
    const listed = (slot: ItemSlot) =>
      rankSlotCandidates(carried, slot, () => null, layout).map((c) => c.userItem.id);
    expect(layout.accessorySlot).toBe("ITEM_6");
    expect(listed("ITEM_6")).toEqual(["Ring"]);
    expect(listed("ITEM_3").sort()).toEqual(["Pill", "Pill 1", "Storm Crest"]);
    expect(cardTargetSlot(ring().item, layout)).toBe("ITEM_6");
    expect(cardTargetSlot(ring().item, layout, "ITEM_3")).toBe("ITEM_6");
    expect(cardTargetSlot(pill.item, layout, "ITEM_6")).toBe("ITEM_5");
    // Worn, an accessory has no other place to move to.
    const worn = ring("ITEM_4");
    expect(dropTargetsFor(worn, () => null, itemSlotLayout([worn]))).toEqual([]);
  });

  it("lets a full pouch take the empty accessory place, without listing it there", () => {
    const pill = userItem({ id: "Pill", itemType: "CONSUMABLE", slot: "ITEM" });
    const carried = [pill, ...wornIn(1, 2, 4, 5, 6)];
    const layout = itemSlotLayout(carried);
    expect(layout.accessorySlot).toBe("ITEM_3");
    expect(cardTargetSlot(pill.item, layout)).toBe("ITEM_3");
    expect(needsPouchPick(offeredSlots(pill.item, layout), layout)).toBe(false);
    expect(rankSlotCandidates(carried, "ITEM_3", () => null, layout)).toEqual([]);
    // Moving a worn potion there would only move the empty place.
    expect(offeredSlots(pill.item, layout, "ITEM_1")).not.toContain("ITEM_3");
    // With an accessory there the pouch has to give something up.
    const taken = itemSlotLayout([...wornIn(1, 2, 4, 5, 6), ring("ITEM_3")]);
    expect(offeredSlots(pill.item, taken)).not.toContain("ITEM_3");
    expect(needsPouchPick(offeredSlots(pill.item, taken), taken)).toBe(true);
    expect(needsPouchPick(offeredSlots(ring().item, taken), taken)).toBe(false);
  });

  it("names the accessory to take off before another, wherever it is worn", () => {
    const next = ring("NONE", "Necklace");
    expect(secondAccessoryReason(next, [next, ring("ITEM_2")])).toBe(
      "Unequip Ring first",
    );
    expect(secondAccessoryReason(next, [next, ring()])).toBeNull();
    expect(secondAccessoryReason(ring("ITEM_2"), [ring("ITEM_2")])).toBeNull();
    const [pill] = wornIn(1);
    expect(secondAccessoryReason(pill!, [pill!, ring("ITEM_2")])).toBeNull();
  });

  it("blocks gear already at its equip limit, as the server does", () => {
    const worn = userItem({ id: "Katana", equipped: "HAND_1" });
    const copy = {
      ...userItem({ id: "Katana copy" }),
      itemId: worn.itemId,
    } as UserItemWithRelations;
    const limitOne = (ui: UserItemWithRelations) =>
      ({ ...ui, item: { ...ui.item, maxEquips: 1 } }) as UserItemWithRelations;
    const all = [limitOne(worn), limitOne(copy)];
    expect(equipLimitReason(all[0]!, all, NOTHING_WORN)).toBe(
      "Unequip from Hand 1 first",
    );
    expect(equipLimitReason(all[1]!, all, NOTHING_WORN)).toBe(
      "Already equipped in Hand 1",
    );
    const limitTwo = all.map(
      (ui) => ({ ...ui, item: { ...ui.item, maxEquips: 2 } }) as UserItemWithRelations,
    );
    expect(equipLimitReason(limitTwo[1]!, limitTwo, NOTHING_WORN)).toBeNull();
    const loose = limitOne(userItem({ id: "Tanto" }));
    expect(equipLimitReason(loose, [loose], NOTHING_WORN)).toBeNull();
  });

  it("blocks an item no copy of which can be equipped, worn or not", () => {
    for (const equipped of ["NONE", "ITEM_1"] as const) {
      const scroll = userItem({ id: "Scroll", slot: "ITEM", equipped });
      const never = {
        ...scroll,
        item: { ...scroll.item, maxEquips: 0 },
      } as UserItemWithRelations;
      expect(equipLimitReason(never, [never], NOTHING_WORN)).toBe("Cannot be equipped");
    }
  });
});

describe("countUnlistedBagStacks", () => {
  const now = new Date("2026-11-11T12:00:00Z");
  const later = new Date("2026-11-11T13:00:00Z");
  const earlier = new Date("2026-11-11T11:00:00Z");
  const row = (fields: {
    storedAtHome?: boolean;
    equipped?: ItemSlot;
    isInAuction?: boolean;
    craftingFinishedAt?: Date | null;
  }): InventorySlotRow => ({
    itemId: "item",
    quantity: 1,
    storedAtHome: false,
    equipped: "NONE" as ItemSlot,
    isInAuction: false,
    craftingFinishedAt: null,
    activeVariantId: null,
    level: 1,
    imbuements: [],
    ...fields,
  });

  it("counts carried stacks in auction and still crafting", () => {
    const rows = [
      row({}),
      row({ craftingFinishedAt: earlier }),
      row({ isInAuction: true }),
      row({ isInAuction: true, craftingFinishedAt: later }),
      row({ craftingFinishedAt: later }),
      row({ craftingFinishedAt: later }),
    ];
    expect(countUnlistedBagStacks(rows, now)).toEqual({ auction: 2, crafting: 2 });
  });

  it("skips stacks that use no bag space", () => {
    const rows = [
      row({ storedAtHome: true, isInAuction: true }),
      row({ equipped: "HEAD", craftingFinishedAt: later }),
    ];
    expect(countUnlistedBagStacks(rows, now)).toEqual({ auction: 0, crafting: 0 });
  });

  it("counts held stacks in one inventory bucket", () => {
    const inBucket = (
      fields: Parameters<typeof row>[0],
      itemType: ItemType = "WEAPON",
    ): InventorySlotRow => ({
      ...row(fields),
      item: { itemType, isEventItem: false, canStack: false, stackSize: 1 },
    });
    const rows = [
      inBucket({ isInAuction: true }),
      inBucket({ craftingFinishedAt: later }),
      inBucket({ isInAuction: true }, "MATERIAL"),
      inBucket({ craftingFinishedAt: later }, "MATERIAL"),
      inBucket({ craftingFinishedAt: later }, "MATERIAL"),
    ];
    expect(countHeldInventorySlots(rows, "normal", now)).toEqual({
      auction: 1,
      crafting: 1,
    });
    expect(countHeldInventorySlots(rows, "materials", now)).toEqual({
      auction: 1,
      crafting: 2,
    });
    expect(countHeldInventorySlots(rows, "cooking", now)).toEqual({
      auction: 0,
      crafting: 0,
    });
  });
});

describe("overLimitNote", () => {
  const labels = { normal: "Gear bag", event: "Event bag" };
  const bag = (value: "normal" | "event", count: number) => ({
    value,
    count,
    max: 60,
    over: count > 60,
  });
  const note = (...bags: ReturnType<typeof bag>[]) =>
    overLimitNote(bags, labels, (isOne) => `no items for ${isOne ? "it" : "them"}`);

  it("names each bag over its own limit, by how much and what that blocks", () => {
    expect(note(bag("normal", 60), bag("event", 12))).toBeNull();
    expect(note(bag("normal", 62), bag("event", 12))).toBe(
      "Gear bag is 2 over the limit. Until it is back under it, no items for it.",
    );
    expect(note(bag("normal", 62), bag("event", 63))).toBe(
      "Gear bag is 2 and Event bag is 3 over the limit. Until they are back under it, no items for them.",
    );
  });
});

describe("unlistedBagStacksNote", () => {
  it("names only the kinds present", () => {
    expect(unlistedBagStacksNote({ auction: 3, crafting: 11 })).toBe(
      "Also using space: 3 in auction, 11 being crafted.",
    );
    expect(unlistedBagStacksNote({ auction: 0, crafting: 1 })).toBe(
      "Also using space: 1 being crafted.",
    );
    expect(unlistedBagStacksNote({ auction: 0, crafting: 0 })).toBeNull();
  });
});

describe("isNewItem", () => {
  const lastVisit = new Date("2026-02-01T00:00:00Z");

  it("marks stacks received after the last visit", () => {
    expect(isNewItem(new Date("2026-02-15T00:00:00Z"), lastVisit)).toBe(true);
  });

  it("leaves stacks received before or at the last visit unmarked", () => {
    expect(isNewItem(new Date("2026-01-15T00:00:00Z"), lastVisit)).toBe(false);
    expect(isNewItem(lastVisit, lastVisit)).toBe(false);
  });

  it("marks nothing on the first visit", () => {
    expect(isNewItem(new Date("2026-02-15T00:00:00Z"), null)).toBe(false);
  });
});

describe("favorites", () => {
  const starred = (fixture: Fixture) => ({ ...userItem(fixture), isFavorite: true });

  it("lists favorites first, keeping the chosen order within each group", () => {
    const rows = [
      userItem({ id: "Axe" }),
      starred({ id: "Zephyr" }),
      userItem({ id: "Bow" }),
      starred({ id: "Mace" }),
    ];
    expect(ids(sortBackpack(rows, "name"))).toEqual(["Mace", "Zephyr", "Axe", "Bow"]);
  });

  it("offers Favorites and New chips only when the bag holds some, and filters by them", () => {
    const fresh = userItem({ id: "Fresh" });
    const rows = [starred({ id: "Kept" }), fresh, userItem({ id: "Old" })];
    const isNew = (ui: UserItemWithRelations) => ui === fresh;
    const chips = backpackFilterChips(rows, isNew);
    expect(chips.slice(0, 3)).toEqual([
      { value: "ALL", label: "All", count: 3 },
      { value: "FAVORITES", label: "Favorites", count: 1 },
      { value: "NEW", label: "New", count: 1 },
    ]);
    expect(ids(filterBackpack(rows, { query: "", type: "FAVORITES" }, isNew))).toEqual([
      "Kept",
    ]);
    expect(ids(filterBackpack(rows, { query: "", type: "NEW" }, isNew))).toEqual([
      "Fresh",
    ]);
    expect(
      backpackFilterChips([userItem({ id: "Plain" })]).some(
        (chip) => chip.value === "FAVORITES" || chip.value === "NEW",
      ),
    ).toBe(false);
  });
});

describe("rarity filter", () => {
  const rows = [
    userItem({ id: "Apple" }),
    userItem({ id: "Belt" }),
    userItem({ id: "Blade", rarity: "EPIC" }),
  ];

  it("shows the picked rarities, and everything while none is picked", () => {
    expect(ids(rows.filter(hasRarity([])))).toEqual(["Apple", "Belt", "Blade"]);
    const picked = toggleRarity(toggleRarity([], "EPIC"), "LEGENDARY");
    expect(ids(rows.filter(hasRarity(picked)))).toEqual(["Blade"]);
    expect(toggleRarity(picked, "EPIC")).toEqual(["LEGENDARY"]);
  });

  it("counts every rarity, those without items too", () => {
    expect(rarityCounts(rows)).toEqual([
      { rarity: "COMMON", count: 2 },
      { rarity: "RARE", count: 0 },
      { rarity: "EPIC", count: 1 },
      { rarity: "LEGENDARY", count: 0 },
    ]);
  });
});
