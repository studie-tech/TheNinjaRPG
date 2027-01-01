import {
  ANBU_ITEMSHOP_DISCOUNT_PERC,
  BATTLE_POUCH_SIZE,
  CARDS_BASE_SLOTS,
  COOKING_BASE_SLOTS,
  DURABILITY_MAX_DEFAULT,
  DURABILITY_POINT_PRICE_PERCENT,
  FED_COOKING_SLOTS,
  FED_EVENT_ITEMS,
  FED_INVENTORY_SLOTS,
  FED_MATERIALS_SLOTS,
  HOME_FURNITURE_STORAGE_CAPACITY,
  INVENTORY_BASE_SLOTS,
  ITEM_REPAIR_BASE_COST,
  ITEM_SELL_BASE_DISCOUNT_PERC,
  ITEM_SELL_MAX_DISCOUNT_PERC,
  type ItemSlot,
  ItemSlots,
  ItemSlotTypes,
  type ItemType,
  ItemTypes,
  KESSEN_CARD_SELL_VALUES,
  KESSEN_FIRST_BUNDLE_ITEM_ID,
  MATERIALS_BASE_SLOTS,
} from "@/drizzle/constants";
import type {
  Item,
  ItemLoadout,
  ItemSlotType,
  UserData,
  UserItem,
  UserItemWithItem,
  UserItemWithRelations,
} from "@/drizzle/schema";
import { type Fortification, fortifiedEffects, hasFortification } from "@/libs/fortify";
import type {
  MasteryBuffUser,
  MasteryRequirementFields,
  MasteryStatSource,
} from "@/libs/mastery";
import { gearMissingMastery, missingMasteryRequirement } from "@/libs/mastery";
import { healItemDiscountPerc } from "@/libs/shop";
import { hasRequiredSkill } from "@/libs/skillRequirements";
import { getUserFederalStatus } from "@/utils/paypal";
import type { ProfileVillageStructure } from "@/utils/village";
import { getStrucBoost } from "@/utils/village";
import type { ZodAllTags } from "@/validators/combat";
import type { FurnitureData, FurnitureVariantData } from "@/validators/itemFurniture";

/**
 * Checks if an item is consumable outside of combat.
 * `rollsagemode` counts only when the user has no equipped sage mode (same as the
 * consume endpoint, which skips the roll if a mode is already worn).
 * @param item - The item to check.
 * @param userData - The user data.
 * @returns True if the item is consumable outside of combat, false otherwise.
 */
export const nonCombatConsume = (item: Item, userData: UserData): boolean => {
  if (item.itemType === "MEAL") return true;
  if (item.itemType !== "CONSUMABLE") {
    return false;
  }
  return item.effects.some(
    ({ type }) =>
      NON_COMBAT_EFFECTS.has(type) ||
      (type === "rollsagemode" && !userData.sageModeId) ||
      (type === "removebloodline" && !!userData.bloodlineId),
  );
};

/** Consumable effects usable outside combat whatever the user's state. */
const NON_COMBAT_EFFECTS = new Set<string>([
  "rollbloodline",
  "heal",
  "marriageslotincrease",
  "noncombatincreasereskins",
  "increasejutsuslots",
  "increasepetslots",
  "noncombatconsumereward",
  "noncombatgainskill",
  "noncombatquest",
  "unlockrecipe",
  "repair",
]);

/**
 * Calculates the maximum number of event items for a user.
 *
 * @param user - The user data.
 * @returns The maximum number of event items.
 */
export const calcMaxEventItems = (user: UserData) =>
  FED_EVENT_ITEMS[getUserFederalStatus(user)] + user.extraItemSlots;

/**
 * Calculates the maximum number of materials for a user.
 *
 * @param user - The user data.
 * @returns The maximum number of materials.
 */
export const calcMaxMaterials = (user: UserData) =>
  MATERIALS_BASE_SLOTS +
  FED_MATERIALS_SLOTS[getUserFederalStatus(user)] +
  user.extraItemSlots;

/** Home storage slots that do not extend the materials and cooking buckets. */
const HOUSE_SPECIAL_ITEMS_OFFSET = 10;

/**
 * Maximum number of materials, and separately of cooking items, a house can store:
 * home storage capacity minus a fixed offset, minimum 0.
 */
export const calcMaxHouseSpecialItems = (homeStorage: number) =>
  Math.max(0, homeStorage - HOUSE_SPECIAL_ITEMS_OFFSET);

/**
 * Calculates the maximum number of cooking items for a user:
 * base slots + federal bonus + purchased extra slots.
 */
export const calcMaxCookingItems = (user: UserData) =>
  COOKING_BASE_SLOTS +
  FED_COOKING_SLOTS[getUserFederalStatus(user)] +
  user.extraItemSlots;

/** Carried inventory backpack bucket. Dedicated types take priority over event. */
export type InventoryBucket = "normal" | "event" | "materials" | "cooking" | "cards";

/** Home storage bucket. Event items share ordinary (normal) home capacity. */
export type HomeStorageBucket = "normal" | "materials" | "cooking" | "furniture";

type BucketItemFields = {
  itemType: string;
  isEventItem?: boolean | null;
};

/**
 * Whether a stack uses one backpack slot; equipped and home-stored stacks do not.
 * Availability is separate: unfinished crafts still reserve storage.
 */
export const countsTowardInventoryStorage = (userItem: {
  storedAtHome: boolean;
  equipped: ItemSlot;
}): boolean => !userItem.storedAtHome && userItem.equipped === "NONE";

/**
 * Backpack slots the carried rows use. Each row uses one slot, except auction listings and
 * trade offers of a stackable item: escrow keeps every listing as its own row for delivery,
 * but together they use only the stacks their combined quantity needs. Carried stacks are
 * counted apart from them, so filling a carried stack never changes what listings use.
 */
export const countInventorySlots = (
  rows: readonly InventorySlotRow[],
  now: Date = new Date(),
) => {
  const listings = new Map<string, { stackSize: number; quantity: number }>();
  let slots = 0;
  for (const row of rows) {
    if (!countsTowardInventoryStorage(row)) continue;
    const stackSize = row.item ? getEffectiveStackSize(row.item) : 1;
    const sharesStacks =
      row.isInAuction &&
      !!row.item &&
      stackSize > 1 &&
      row.quantity > 0 &&
      row.imbuements.length === 0 &&
      !hasFortification(row) &&
      !(row.craftingFinishedAt && row.craftingFinishedAt >= now);
    if (!row.item || !sharesStacks) {
      slots += 1;
      continue;
    }
    const key = `${row.itemId}:${getItemStackMergeBucketKey(row.item, row)}`;
    const listing = listings.get(key) ?? { stackSize, quantity: 0 };
    listing.quantity += row.quantity;
    listings.set(key, listing);
  }
  for (const { stackSize, quantity } of listings.values()) {
    slots += Math.ceil(quantity / stackSize);
  }
  return slots;
};

/** Backpack slots the carried rows of one inventory bucket use; see `countInventorySlots`. */
export const countInventoryBucketSlots = (
  rows: readonly InventorySlotRow[],
  bucket: InventoryBucket,
  now: Date = new Date(),
) =>
  countInventorySlots(
    rows.filter((row) => !!row.item && getInventoryBucket(row.item) === bucket),
    now,
  );

/** The fields of a user item that decide the backpack slots it uses. */
export type InventorySlotRow = Pick<
  UserItem,
  | "itemId"
  | "quantity"
  | "equipped"
  | "storedAtHome"
  | "isInAuction"
  | "craftingFinishedAt"
  | "activeVariantId"
  | "level"
> & {
  fortification?: Fortification;
  imbuements: readonly unknown[];
  item?:
    | (Pick<Item, "itemType" | "canStack" | "stackSize"> &
        Pick<BucketItemFields, "isEventItem">)
    | null;
};

/**
 * Classify a carried inventory item into its capacity bucket.
 * Priority: COOKING → Cooking, MATERIAL → Materials, CARD → Cards, event → Event,
 * else Normal.
 */
export const getInventoryBucket = (item: BucketItemFields): InventoryBucket => {
  if (item.itemType === "COOKING" || item.itemType === "MEAL") return "cooking";
  if (item.itemType === "MATERIAL") return "materials";
  if (item.itemType === "CARD") return "cards";
  if (item.isEventItem) return "event";
  return "normal";
};

/**
 * Classify a home-stored item into its capacity bucket.
 * Event items use ordinary home capacity.
 */
export const getHomeStorageBucket = (
  item: Pick<BucketItemFields, "itemType">,
): HomeStorageBucket => {
  if (item.itemType === "FURNITURE") return "furniture";
  if (item.itemType === "COOKING" || item.itemType === "MEAL") return "cooking";
  if (item.itemType === "MATERIAL") return "materials";
  return "normal";
};

export const getInventoryBucketCapacity = (
  bucket: InventoryBucket,
  user: UserData,
): number => {
  switch (bucket) {
    case "cooking":
      return calcMaxCookingItems(user);
    case "materials":
      return calcMaxMaterials(user);
    case "event":
      return calcMaxEventItems(user);
    case "cards":
      return CARDS_BASE_SLOTS;
    case "normal":
      return calcMaxItems(user);
  }
};

/**
 * The message for a full inventory bucket. Listings, trade offers and unfinished crafts use
 * backpack slots without showing in the backpack, so the message names the slots they hold.
 * `label` is the bag's name where the page shows it under one of its own.
 */
export const getInventoryBucketFullMessage = (
  bucket: InventoryBucket,
  held: { auction: number; crafting: number } = { auction: 0, crafting: 0 },
  label?: string,
): string => {
  const messages = {
    cooking: "Cooking inventory is full",
    materials: "Materials inventory is full",
    event: "Event item inventory is full",
    cards: "Card collection is full",
    normal: "Inventory is full",
  };
  const full = label ? `${label} is full` : messages[bucket];
  const holders = [
    {
      count: held.auction,
      one: "an auction listing or trade offer",
      many: "auction listings or trade offers",
    },
    { count: held.crafting, one: "an unfinished craft", many: "unfinished crafts" },
  ]
    .filter(({ count }) => count > 0)
    .map(({ count, one, many }) => ({ count, by: count === 1 ? one : many }));
  const total = holders.reduce((sum, { count }) => sum + count, 0);
  if (total === 0) return full;
  const slots = total === 1 ? "1 slot is held" : `${total} slots are held`;
  const detail =
    holders.length === 1
      ? `${slots} by ${holders[0]?.by}`
      : `${slots}: ${holders.map(({ count, by }) => `${count} by ${by}`).join(", ")}`;
  return `${full} (${detail})`;
};

/** Resolve a home's per-bucket capacity from its configured storage and bucket limits. */
export const getHomeStorageBucketCapacity = (
  bucket: HomeStorageBucket,
  homeStorage: number,
): number => {
  switch (bucket) {
    case "furniture":
      return HOME_FURNITURE_STORAGE_CAPACITY;
    case "cooking":
    case "materials":
      return calcMaxHouseSpecialItems(homeStorage);
    case "normal":
      return homeStorage;
  }
};

export const getHomeStorageBucketFullMessage = (bucket: HomeStorageBucket): string => {
  switch (bucket) {
    case "furniture":
      return "Your home furniture storage is full";
    case "cooking":
      return "Your home cooking storage is full";
    case "materials":
      return "Your home materials storage is full";
    case "normal":
      return "Your home storage is full";
  }
};

/**
 * Calculates the maximum number of items for a user.
 *
 * @param user - The user data.
 * @returns The maximum number of items.
 */
export const calcMaxItems = (user: UserData) =>
  INVENTORY_BASE_SLOTS +
  user.extraItemSlots +
  FED_INVENTORY_SLOTS[getUserFederalStatus(user)];

/**
 * Calculates the selling price of a user's item based on various discounts and factors.
 *
 * @param user - The user data containing information about the user.
 * @param useritem - The user's item data, including the item details.
 * @param structures - The list of village structures that may affect the discount.
 * @returns The calculated selling price of the item.
 */
export const calcItemSellingPrice = (
  user: UserData,
  useritem: UserItemWithItem | undefined,
  structures: ProfileVillageStructure[] | undefined,
) => {
  if (!useritem) return 0;
  if (useritem.item.itemType === "CARD") {
    const rarity = useritem.item.rarity;
    // Card values are fixed by rarity; rarity is stored data, so an unknown value pays nothing.
    if (
      isUnsellableCard(useritem.item) ||
      !Object.hasOwn(KESSEN_CARD_SELL_VALUES, rarity)
    )
      return 0;
    return KESSEN_CARD_SELL_VALUES[rarity] * useritem.quantity;
  }
  const bDiscount = ITEM_SELL_BASE_DISCOUNT_PERC;
  const sDiscount = getStrucBoost("itemDiscountPerLvl", structures);
  const aDiscount = user.anbuId ? ANBU_ITEMSHOP_DISCOUNT_PERC : 0;
  const hDiscount = healItemDiscountPerc(useritem.item);
  const discount = Math.min(
    bDiscount + sDiscount + aDiscount + hDiscount,
    ITEM_SELL_MAX_DISCOUNT_PERC,
  );
  const factor = (100 - discount) / 100;
  const isEventItem = useritem.item.isEventItem;
  const cost = isEventItem ? 0 : useritem.item.cost * useritem.quantity * factor;
  return Math.floor(cost);
};

/**
 * Calculates the repair cost for an item based on its durability and cost.
 * @param useritem - The user's item data, including the item details.
 * @returns The calculated repair cost.
 */
export const calcItemRepairCost = (useritem: UserItemWithItem) => {
  const curDurability = useritem.durability;
  const maxDurability = useritem.item.maxDurability;
  const pointsToRepair = maxDurability - curDurability;
  const factor = pointsToRepair * DURABILITY_POINT_PRICE_PERCENT;
  const rarity = useritem.item.rarity;
  // Rarity is stored data; an unknown value costs nothing.
  if (!Object.hasOwn(ITEM_REPAIR_BASE_COST, rarity)) return 0;
  return Math.ceil(ITEM_REPAIR_BASE_COST[rarity] * factor);
};

/**
 * Inventory equip-availability for the inventory picker filter and the loadout
 * application path. Returns a reason string when a user item cannot be equipped
 * from the normal inventory (stored at home, in an auction, or mid-crafting),
 * otherwise null. The crafting boundary is strict (`> now`) so an item that
 * finishes crafting exactly now is available, matching toggleEquipItem and the
 * imbuement check.
 */
export const getEquipBlockReason = (
  ui: {
    storedAtHome: boolean;
    isInAuction: boolean;
    craftingFinishedAt: Date | null;
  },
  now: Date = new Date(),
): string | null => {
  if (ui.storedAtHome) return "is stored at home";
  if (ui.isInAuction) return "is in auction";
  if (ui.craftingFinishedAt && ui.craftingFinishedAt > now) return "is being crafted";
  return null;
};

/** Largest quantity one inventory row of this item holds. */
export const getEffectiveStackSize = (item: Pick<Item, "canStack" | "stackSize">) =>
  item.canStack ? Math.max(1, item.stackSize) : 1;

/**
 * Units of an item the carried stacks a grant may top up still hold room for: the stacks
 * `listItemForGrantUserItems` lists, unequipped and outside auctions and crafts, without a
 * variant or imbuement, at full durability and at level 1 unless consumable. The listing
 * holds none while the player is in a battle; callers check that.
 */
export const getJoinableStackRoom = (
  rows: readonly (InventorySlotRow & Pick<UserItem, "durability">)[],
  itemId: string,
  now: Date = new Date(),
) =>
  rows.reduce(
    (room, row) =>
      row.item &&
      row.itemId === itemId &&
      !row.storedAtHome &&
      row.equipped === "NONE" &&
      !row.isInAuction &&
      !row.activeVariantId &&
      row.quantity > 0 &&
      row.durability === DURABILITY_MAX_DEFAULT &&
      !(row.craftingFinishedAt && row.craftingFinishedAt > now) &&
      (row.level === 1 || row.item.itemType === "CONSUMABLE") &&
      row.imbuements.length === 0
        ? room + Math.max(0, getEffectiveStackSize(row.item) - row.quantity)
        : room,
    0,
  );

/** Row quantities that hold `quantity` items at `stackSize` per row. */
export const splitIntoStacks = (quantity: number, stackSize: number) => {
  const size = Math.max(1, stackSize);
  const stacks: number[] = [];
  for (let remaining = quantity; remaining > 0; remaining -= size) {
    stacks.push(Math.min(remaining, size));
  }
  return stacks;
};

/**
 * Whether a user item can be equipped from the normal inventory. Derived from
 * getEquipBlockReason so the inventory picker and loadout paths stay in sync.
 */
export const isEquippableUserItem = (
  ui: { storedAtHome: boolean; isInAuction: boolean; craftingFinishedAt: Date | null },
  now: Date = new Date(),
): boolean => getEquipBlockReason(ui, now) === null;

/**
 * Whether a stack is in the player's hands: holding units, carried rather than stored at home,
 * not listed or offered, and not being crafted. Quest deliveries and entry costs take only
 * these stacks, as `carriedUserItemWhere` does in SQL.
 */
export const isCarriedUserItem = (
  ui: {
    quantity: number;
    storedAtHome: boolean;
    isInAuction: boolean;
    craftingFinishedAt: Date | null;
  },
  now: Date = new Date(),
): boolean => ui.quantity > 0 && isEquippableUserItem(ui, now);

/**
 * Whether any of a user item's imbuements is still in progress at `now`.
 * Separate from getEquipBlockReason because the inventory picker reasons about
 * imbuements independently of home/auction/crafting availability.
 */
export const isImbuing = (
  ui: { imbuements: { craftingFinishedAt: Date | null }[] },
  now: Date = new Date(),
): boolean => ui.imbuements.some((im) => !isImbuementFinished(im, now));

/** A user item's imbuements that are no longer being crafted at `now`. */
export const finishedImbuements = <T extends { craftingFinishedAt: Date | null }>(
  ui: { imbuements: T[] },
  now: Date = new Date(),
): T[] => ui.imbuements.filter((im) => isImbuementFinished(im, now));

/** An imbuement finishing exactly at `now` counts as finished, as in getEquipBlockReason. */
const isImbuementFinished = (
  im: { craftingFinishedAt: Date | null },
  now: Date = new Date(),
) => !im.craftingFinishedAt || im.craftingFinishedAt <= now;

/**
 * Items of a user item's finished imbuements, in the shape item detail views pass
 * to ItemWithEffects. Imbuements still being crafted at `now` are left out.
 */
export const finishedImbuementItems = <T>(
  ui: { imbuements: { craftingFinishedAt: Date | null; item: T }[] },
  now: Date = new Date(),
): T[] => finishedImbuements(ui, now).map((im) => im.item);

/**
 * ItemWithEffects payload for an owned item: its current durability, level and experience
 * with only finished imbuements. Pass `base` to show a variant of the item instead.
 */
export const userItemDisplay = <T, I>(
  ui: {
    fortification?: Fortification;
    item: T;
    durability: number;
    level: number;
    experience: number;
    imbuements: { craftingFinishedAt: Date | null; item: I }[];
  },
  base: T = ui.item,
  now: Date = new Date(),
) => ({
  ...base,
  ...((base as { effects?: ZodAllTags[] }).effects
    ? {
        effects: fortifiedEffects(
          (base as { effects: ZodAllTags[] }).effects,
          ui.fortification,
        ),
      }
    : {}),
  ...(ui.fortification ? { fortification: ui.fortification } : {}),
  imbuements: finishedImbuementItems(ui, now),
  curDurability: ui.durability,
  level: ui.level,
  experience: ui.experience,
});

/**
 * Resolve a user item's active variant into a display-ready item: returns the base
 * item with image/name/description overridden by the active variant when one is
 * selected (and the variant defines that field), falling back to the base item.
 * Mirrors getReskinnedUserJutsu for the jutsu cosmetic system.
 *
 * Inventory and shop UI only. In combat, battle descriptions are pre-resolved into
 * BattleUserItem.variantBattleDescription at initiateBattle time — do not call this
 * during action processing.
 */
export const applyActiveVariant = <
  TItem extends {
    image: string;
    name: string;
    description: string;
    furnitureData?: FurnitureData | null;
    variants?: {
      id: string;
      image: string;
      name?: string | null;
      description?: string | null;
      furnitureData?: FurnitureVariantData | null;
    }[];
  },
>(userItem: {
  activeVariantId?: string | null;
  item: TItem;
}): TItem & { image: string; name: string; description: string } => {
  const variant = userItem.activeVariantId
    ? userItem.item.variants?.find((v) => v.id === userItem.activeVariantId)
    : undefined;
  return {
    ...userItem.item,
    image: variant?.image ?? userItem.item.image,
    name: variant?.name ?? userItem.item.name,
    description: variant?.description ?? userItem.item.description,
    // A skin's missing directions fall back to its own canonical image, never the base skin.
    ...(variant && userItem.item.furnitureData
      ? {
          furnitureData: {
            ...userItem.item.furnitureData,
            width: variant.furnitureData?.width ?? userItem.item.furnitureData.width,
            groundAnchor:
              variant.furnitureData?.groundAnchor ??
              userItem.item.furnitureData.groundAnchor,
            geometry: variant.furnitureData?.geometry,
            views: variant.furnitureData?.views ?? {},
          },
        }
      : {}),
  };
};

/**
 * Locale-aware comparator for displayed item names.
 * Prefers top-level `name` (e.g. after applyActiveVariant flatten) so variant
 * overrides match what ActionSelector renders; falls back to nested `item.name`.
 */
export const byItemName = (
  a: { name?: string; item?: { name: string } },
  b: { name?: string; item?: { name: string } },
) => (a.name ?? a.item?.name ?? "").localeCompare(b.name ?? b.item?.name ?? "");

/** The item fields equip limits read, from a user item row. */
const toEquipConstraintInfo = (ui: {
  itemId: string;
  item: Omit<EquipConstraintInfo, "itemId">;
}): EquipConstraintInfo => ({
  itemId: ui.itemId,
  bloodlineId: ui.item.bloodlineId,
  itemType: ui.item.itemType,
  slot: ui.item.slot,
  maxEquips: ui.item.maxEquips,
});

export interface EquipConstraintInfo {
  itemId: string;
  bloodlineId: string | null;
  itemType: string;
  slot: string;
  maxEquips: number;
}

export interface EquippedAssignment {
  slot: ItemSlot;
  info: EquipConstraintInfo;
}

/** Minimal equipped-item shape for category equip limits (bloodline / hand armor / accessory / pouch). */
export interface EquippedConstraintState {
  slot: string;
  itemType: string;
  bloodlineId: string | null;
}

/** Whether an item's own or worn slot is an ITEM slot and it counts toward the battle pouch. */
const isPouchItem = ({ slot, itemType }: { slot: string; itemType: string }) =>
  (slot === "ITEM" || slot.startsWith("ITEM_")) && itemType !== "ACCESSORY";

/**
 * Category equip limits shared by loadout application, buyItem auto-equip,
 * autoEquipOptimal planning, and toggleEquipItem: at most one bloodline-gated
 * item, one hand armor, one accessory and BATTLE_POUCH_SIZE pouch items.
 * maxEquips is intentionally excluded — callers count that against their own
 * notion of already-equipped instances (assignments built so far vs live equipped
 * rows that may include the candidate when re-slotting). A full pouch still takes
 * an item that replaces the one in `replacedSlot`. Returns an error message if
 * `candidate` cannot be equipped given `equippedItems`, otherwise null.
 */
export const canEquipAdditional = (
  candidate: Pick<EquipConstraintInfo, "bloodlineId" | "itemType" | "slot">,
  equippedItems: EquippedConstraintState[],
  replacedSlot?: ItemSlot,
): string | null => {
  if (candidate.itemType === "COSMETIC")
    return "Unlock this appearance with Make Cosmetic, then choose it under Look on the Items page";
  if (candidate.itemType === "MEAL") return "Meals cannot be equipped";
  if (candidate.itemType === "FURNITURE") {
    return "Furniture belongs in your home and cannot be equipped";
  }
  if (candidate.itemType === "CARD") {
    return "Cards belong in your card collection and cannot be equipped";
  }
  if (candidate.bloodlineId) {
    if (equippedItems.some((a) => a.bloodlineId)) {
      return "You can only equip one item with a bloodline requirement";
    }
  }
  if (candidate.itemType === "ARMOR" && candidate.slot === "HAND") {
    const handArmor = equippedItems.some(
      (a) => (a.slot === "HAND_1" || a.slot === "HAND_2") && a.itemType === "ARMOR",
    );
    if (handArmor) {
      return "You can only equip one armor item in your hand slots";
    }
  }
  if (candidate.itemType === "ACCESSORY") {
    if (equippedItems.some((a) => a.itemType === "ACCESSORY")) {
      return "You can only equip one accessory";
    }
  }
  if (
    isPouchItem(candidate) &&
    equippedItems.filter((a) => isPouchItem(a) && a.slot !== replacedSlot).length >=
      BATTLE_POUCH_SIZE
  ) {
    return `Your battle pouch holds ${BATTLE_POUCH_SIZE} items besides an accessory`;
  }
  return null;
};

/**
 * Equip-limit rules (per-item max + category limits from canEquipAdditional)
 * for loadout and auto-equip planning. toggleEquipItem and buyItem use the same
 * category rules and check maxEquips against live equipped rows. Returns an
 * error message if `candidate` cannot be equipped given `current`, otherwise null.
 */
export const checkEquipConstraints = (
  candidate: EquipConstraintInfo,
  current: EquippedAssignment[],
): string | null => {
  const sameItem = current.filter((a) => a.info.itemId === candidate.itemId).length;
  if (sameItem >= candidate.maxEquips) {
    return `No more than ${candidate.maxEquips} instances. Already have ${sameItem} equipped.`;
  }
  return canEquipAdditional(
    candidate,
    current.map((a) => ({
      slot: a.slot,
      itemType: a.info.itemType,
      bloodlineId: a.info.bloodlineId,
    })),
  );
};

/**
 * Whether an equip slot is compatible with an item's slot type. An item's slot
 * type (e.g. "ITEM", "HAND", "HEAD") is a substring of every concrete slot it
 * fits ("ITEM_1".."ITEM_7", "HAND_1"/"HAND_2", "HEAD"). Excludes the NONE
 * sentinel on both sides so neither a saved NONE entry nor a slot-less item
 * resolves to a real slot. Shared by the saved-slot and fallback resolver paths
 * so a stale/corrupt loadout cannot equip an item into an incompatible slot.
 */
export const isCompatibleEquipSlot = (
  candidate: ItemSlot,
  slotType: string | null | undefined,
): boolean =>
  candidate !== "NONE" &&
  !!slotType &&
  slotType !== "NONE" &&
  candidate.includes(slotType);

/** Concrete slots an item's slot type fits, in equip order. */
export const compatibleEquipSlots = (slotType: string | null | undefined): ItemSlot[] =>
  ItemSlots.filter((slot) => isCompatibleEquipSlot(slot, slotType));

/** Slots an item can override after its appearance is unlocked, including dedicated cosmetics. */
export const cosmeticSlotsForItem = (
  item: Pick<Item, "slot" | "itemType">,
): ItemSlot[] =>
  item.itemType === "MEAL" || item.itemType === "FURNITURE" || item.itemType === "CARD"
    ? []
    : compatibleEquipSlots(item.slot);

/** Whether equipping into `to` moves a weapon over from the other hand. */
export const isHandSwap = (from: ItemSlot, to: ItemSlot) =>
  from !== to && from.startsWith("HAND_") && to.startsWith("HAND_");

/** Last compatible slot nothing occupies; purchases and manual equips fill from the back. */
export const findFreeEquipSlot = (
  slotType: string | null | undefined,
  useritems: { equipped: ItemSlot }[],
): ItemSlot | undefined =>
  compatibleEquipSlots(slotType)
    .filter((slot) => !useritems.some((ui) => ui.equipped === slot))
    .at(-1);

/**
 * The slot an item takes when none is asked for: a free one, else the last compatible one,
 * whose item it replaces. A full pouch gives up its last item, as the slot still free is the
 * accessory's.
 */
export const defaultEquipSlot = (
  item: Pick<Item, "slot" | "itemType">,
  useritems: { equipped: ItemSlot; item: Pick<Item, "itemType"> }[],
): ItemSlot | undefined => {
  const pouchSlots = isPouchItem(item)
    ? compatibleEquipSlots(item.slot).filter((slot) =>
        useritems.some(
          (ui) =>
            ui.equipped === slot && isPouchItem({ slot, itemType: ui.item.itemType }),
        ),
      )
    : [];
  return pouchSlots.length >= BATTLE_POUCH_SIZE
    ? pouchSlots.at(-1)
    : (findFreeEquipSlot(item.slot, useritems) ??
        compatibleEquipSlots(item.slot).at(-1));
};

/**
 * Catalog slot and item type for an item-list filter. Equipped positions are
 * named `catalogSlot_n` (`HAND_1`, `ITEM_2`), the same rule `isCompatibleEquipSlot`
 * uses, so the catalog slot is the text before `_`. A value that is an item type
 * rather than a catalog slot (`ACCESSORY`) filters item type instead, and does
 * not replace an item type the caller already sent.
 */
export const readItemListFilterSlot = (
  slot: string | undefined,
  itemType: ItemType | undefined,
): {
  slot?: ItemSlotType;
  itemType?: ItemType;
} => {
  const slotName = slot?.split("_")[0];
  const catalogSlot = (ItemSlotTypes as readonly string[]).includes(slotName ?? "")
    ? (slotName as ItemSlotType)
    : undefined;
  return {
    slot: catalogSlot,
    itemType:
      itemType ??
      (slotName && !catalogSlot && (ItemTypes as readonly string[]).includes(slotName)
        ? (slotName as ItemType)
        : undefined),
  };
};

export interface LoadoutAssignment {
  userItemId: string;
  slot: ItemSlot;
}

export interface ComputedLoadout {
  assignments: LoadoutAssignment[];
  invalidItems: string[];
  /** Saved entries beyond the battle pouch's size, from before it was limited. */
  overPouch: {
    entry: ItemLoadout["itemData"][number];
    userItem: UserItemWithRelations;
  }[];
}

/** How many battle pouch items are worn, which is more than fit only from before the limit. */
export const countWornPouchItems = (
  useritems: { equipped: ItemSlot; item: { itemType: string } }[],
) =>
  useritems.filter((ui) =>
    isPouchItem({ slot: ui.equipped, itemType: ui.item.itemType }),
  ).length;

/** Saved slots in order; retired ones such as ITEM_7 come after the real ones. */
const bySlot = (a: { slot: string }, b: { slot: string }) => {
  const rank = (slot: string) =>
    (ItemSlots as readonly string[]).indexOf(slot) + 1 || ItemSlots.length + 1;
  return rank(a.slot) - rank(b.slot);
};

/**
 * The pouch items a saved loadout lists beyond the battle pouch's size, from its last slots,
 * whether or not the others can be worn right now. An entry without a row of its own means
 * any copy, a worn one first.
 */
export const findOverPouch = (
  itemData: ItemLoadout["itemData"],
  useritems: UserItemWithRelations[],
): ComputedLoadout["overPouch"] => {
  const free = new Set(
    [...useritems].sort(
      (a, b) => Number(b.equipped !== "NONE") - Number(a.equipped !== "NONE"),
    ),
  );
  return [...itemData]
    .sort(bySlot)
    .flatMap((entry) => {
      const copies = [...free].filter((ui) => ui.itemId === entry.itemId);
      const userItem = copies.find((ui) => ui.id === entry.userItemId) ?? copies[0];
      // A hidden item cannot be worn, so it takes no place from the others.
      if (!userItem || userItem.item.hidden || !isPouchItem(userItem.item)) return [];
      free.delete(userItem);
      return [{ entry, userItem }];
    })
    .slice(BATTLE_POUCH_SIZE);
};

/** Whether a saved loadout lists more pouch items than fit, while no more are worn. */
export const isLoadoutOverPouch = (
  itemData: ItemLoadout["itemData"],
  useritems: Pick<UserItemWithRelations, "itemId" | "equipped" | "item">[],
) =>
  countWornPouchItems(useritems) <= BATTLE_POUCH_SIZE &&
  itemData.filter(({ itemId, slot }) => {
    const owned = useritems.find((ui) => ui.itemId === itemId);
    return !!owned && isPouchItem({ slot, itemType: owned.item.itemType });
  }).length > BATTLE_POUCH_SIZE;

/**
 * Captures the equipped inventory rows for a loadout. `itemId` remains alongside
 * the unique row id so legacy entries and entries whose row was removed can
 * still fall back to another owned copy of the same item.
 */
export const buildItemLoadoutData = (
  useritems: Array<{ id: string; itemId: string; equipped: ItemSlot }>,
): Array<{ userItemId: string; itemId: string; slot: ItemSlot }> =>
  useritems
    .filter((ui) => ui.equipped !== "NONE")
    .map((ui) => ({ userItemId: ui.id, itemId: ui.itemId, slot: ui.equipped }));

/**
 * Pure decision logic for applying an item loadout. Validates every saved
 * entry against the user's current inventory and equip limits, assigning each
 * to a unique slot and a unique owned row. Mastery gates run last, against the
 * gear this loadout equips rather than the gear worn now. Skipped entries are
 * reported in `invalidItems`, and those the battle pouch has no room for, the last
 * slots first, in `overPouch`. No database access — fully unit-testable.
 */
export const computeLoadoutAssignments = (
  itemData: ItemLoadout["itemData"],
  useritems: UserItemWithRelations[],
  user: Omit<MasteryBuffUser, "items">,
  now: Date = new Date(),
): ComputedLoadout => {
  const assignments: LoadoutAssignment[] = [];
  const invalidItems: string[] = [];
  // Left out before anything else, so a sixth item does not step in for one that cannot be
  // worn right now. One that is elsewhere, such as at home, stays saved until it is back.
  const surplus = findOverPouch(itemData, useritems);
  const dropped = new Set(surplus.map(({ entry }) => entry));
  const overPouch = surplus.filter(({ userItem }) => {
    const elsewhere = getEquipBlockReason(userItem, now);
    if (elsewhere) invalidItems.push(`${userItem.item.name} ${elsewhere}`);
    return !elsewhere;
  });
  const usedSlots = new Set<ItemSlot>();
  const consumedRowIds = new Set<string>();
  const current: EquippedAssignment[] = [];
  const isFree = (it: UserItemWithRelations) => !consumedRowIds.has(it.id);

  for (const entry of [...itemData].sort(bySlot)) {
    if (dropped.has(entry)) continue;
    // Prefer the exact saved inventory row, then fall back to other copies of
    // the same catalog item if it was removed or is currently unavailable.
    // Entries saved before userItemId was introduced use only the catalog-id path.
    const savedUserItem = entry.userItemId
      ? useritems.find((it) => it.id === entry.userItemId && isFree(it))
      : undefined;
    const owned = [
      ...(savedUserItem ? [savedUserItem] : []),
      ...useritems.filter(
        (it) => it.itemId === entry.itemId && isFree(it) && it.id !== savedUserItem?.id,
      ),
    ];
    const useritem =
      owned.find(
        (it) => getEquipBlockReason(it, now) === null && !isImbuing(it, now),
      ) ?? owned[0];
    if (!useritem) {
      invalidItems.push(`Item not found`);
      continue;
    }
    const item = useritem.item;
    // Inventory availability (home / auction / crafting) via the shared rule.
    const blockReason = getEquipBlockReason(useritem, now);
    if (blockReason) {
      invalidItems.push(`${item.name} ${blockReason}`);
      continue;
    }
    if (item.hidden) {
      invalidItems.push(`${item.name} is hidden`);
      continue;
    }
    if (item.requiredLevel > user.level) {
      invalidItems.push(`${item.name} requires level ${item.requiredLevel}`);
      continue;
    }
    if (!hasRequiredSkill(item, user)) {
      invalidItems.push(`${item.name} requires an activated skill to equip`);
      continue;
    }
    if (item.bloodlineId && item.bloodlineId !== user.bloodlineId) {
      invalidItems.push(`${item.name} requires a specific bloodline to equip`);
      continue;
    }
    if (isImbuing(useritem, now)) {
      invalidItems.push(`${item.name} is being imbued`);
      continue;
    }
    // Resolve the slot (handles legacy values like ITEM_7). Prefer the saved
    // slot when it is a real, compatible ItemSlots member and still free;
    // otherwise — or when an earlier same-type assignment already took it — fall
    // back to any free compatible slot for the item's type. Never the NONE
    // sentinel and never for an item with no real slot type.
    const validSlots = ItemSlots as readonly string[];
    const slotType = item.slot;
    const findFreeSlot = () =>
      ItemSlots.find((s) => isCompatibleEquipSlot(s, slotType) && !usedSlots.has(s));
    // isCompatibleEquipSlot excludes the NONE sentinel (a saved NONE would
    // otherwise consume a row/slot while equipping nothing) and rejects a
    // stale/corrupt entry that points at an incompatible slot (e.g. a HEAD item
    // saved into CHEST). When the saved slot is usable but already taken (two
    // same-type items carrying the same stale slot), fall back rather than drop
    // the second item while another compatible slot is still free.
    const savedSlotUsable =
      validSlots.includes(entry.slot) && isCompatibleEquipSlot(entry.slot, item.slot);
    const resolvedSlot =
      savedSlotUsable && !usedSlots.has(entry.slot) ? entry.slot : findFreeSlot();
    if (!resolvedSlot) {
      // A real slot type with every compatible slot already taken is an
      // exhausted-slot case; no real slot type at all is a corrupt/invalid entry.
      invalidItems.push(
        slotType && slotType !== "NONE"
          ? `${item.name} slot already in use`
          : `${item.name} has invalid slot`,
      );
      continue;
    }
    // Equip limits via checkEquipConstraints (maxEquips + canEquipAdditional).
    const info = toEquipConstraintInfo(useritem);
    const constraintError = checkEquipConstraints(info, current);
    if (constraintError) {
      invalidItems.push(`${item.name}: ${constraintError}`);
      continue;
    }
    assignments.push({ userItemId: useritem.id, slot: resolvedSlot });
    usedSlots.add(resolvedSlot);
    consumedRowIds.add(useritem.id);
    current.push({ slot: resolvedSlot, info });
  }

  const wearer = {
    ...user,
    items: assignments.flatMap((a) => {
      const useritem = useritems.find((it) => it.id === a.userItemId);
      return useritem ? [{ ...useritem, equipped: a.slot }] : [];
    }),
  };
  const gatedIds = new Set<string>();
  for (const gear of wearer.items) {
    const missing = gearMissingMastery(gear, wearer);
    if (!missing) continue;
    gatedIds.add(gear.id);
    invalidItems.push(
      `${gear.item.name} requires ${missing.required.toLocaleString()} ${missing.label}`,
    );
  }

  return {
    assignments: assignments.filter((a) => !gatedIds.has(a.userItemId)),
    invalidItems,
    overPouch,
  };
};

/** Inventory row shape read by auto-equip planning. */
export interface AutoEquipUserItem {
  id: string;
  itemId: string;
  equipped: ItemSlot;
  storedAtHome: boolean;
  isInAuction: boolean;
  craftingFinishedAt: Date | null;
  imbuements: { craftingFinishedAt: Date | null }[];
  item: MasteryRequirementFields & {
    requiredSkillId?: string | null;
    cost: number;
    slot: string;
    itemType: string;
    bloodlineId: string | null;
    requiredLevel: number;
    maxEquips: number;
  };
}

export interface ComputedAutoEquip {
  assignments: LoadoutAssignment[];
  hasUnequipped: boolean;
  hasAvailableSlots: boolean;
}

/**
 * Pure decision logic for auto-equipping unequipped inventory into empty slots,
 * highest catalog cost first. Slot exclusivity and equip limits are applied
 * against a single in-memory snapshot so two items never share a slot and
 * category / maxEquips checks see prior assignments in this batch. Does not
 * unequip occupied slots. No database access — fully unit-testable.
 * @param user - with effectiveMasteries over the gear worn now, so gear equipped in
 *   this batch does not unlock other candidates
 */
export const computeAutoEquipAssignments = (
  useritems: AutoEquipUserItem[],
  user: { level: number; bloodlineId: string | null } & MasteryStatSource &
    Pick<MasteryBuffUser, "userSkills">,
  now: Date = new Date(),
): ComputedAutoEquip => {
  const candidates = useritems.filter(
    (ui) => ui.equipped === "NONE" && isEquippableUserItem(ui, now),
  );
  const initialAvailableSlots = ItemSlots.filter(
    (slot) => slot !== "NONE" && !useritems.some((ui) => ui.equipped === slot),
  );
  let availableSlots = initialAvailableSlots;
  const current: EquippedAssignment[] = useritems
    .filter((ui) => ui.equipped !== "NONE")
    .map((ui) => ({
      slot: ui.equipped,
      info: toEquipConstraintInfo(ui),
    }));

  const assignments: LoadoutAssignment[] = [];
  const ranked = [...candidates].sort((a, b) => b.item.cost - a.item.cost);

  for (const useritem of ranked) {
    const slot = availableSlots.find((candidate) =>
      isCompatibleEquipSlot(candidate, useritem.item.slot),
    );
    if (!slot) continue;
    if (useritem.item.requiredLevel > user.level) continue;
    if (!hasRequiredSkill(useritem.item, user)) continue;
    if (useritem.item.bloodlineId && useritem.item.bloodlineId !== user.bloodlineId) {
      continue;
    }
    if (missingMasteryRequirement(user, useritem.item)) continue;
    if (isImbuing(useritem, now)) continue;

    const info = toEquipConstraintInfo(useritem);
    const constraintError = checkEquipConstraints(info, current);
    if (constraintError) continue;

    assignments.push({ userItemId: useritem.id, slot });
    availableSlots = availableSlots.filter((s) => s !== slot);
    current.push({ slot, info });
  }

  return {
    assignments,
    hasUnequipped: candidates.length > 0,
    hasAvailableSlots: initialAvailableSlots.length > 0,
  };
};

/**
 * Kessen goods that are never sold to the shop or dropped: leaders, Forbidden variants
 * and the First Bundle (tradeable ones can still be auctioned). Selling one would destroy
 * it for no ryo and could break a saved deck.
 */
export const isUnsellableCard = (
  item: Pick<Item, "id" | "itemType" | "cardData">,
): boolean =>
  item.id === KESSEN_FIRST_BUNDLE_ITEM_ID ||
  (item.itemType === "CARD" &&
    (item.cardData?.kind === "LEADER" || item.cardData?.variant === "FORBIDDEN"));

/** Why `isUnsellableCard` goods cannot be sold, as a phrase after the item name. */
export const UNSELLABLE_CARD_REASON =
  "cannot be sold; leaders, Forbidden cards and the First Bundle stay in your collection";

/** Gear that can meaningfully level — hide badges on inventory goods and thrown items. */
export const showsItemLevelBadge = (item: {
  itemType: string;
  slot: string;
}): boolean =>
  item.itemType !== "CONSUMABLE" &&
  item.itemType !== "MATERIAL" &&
  item.itemType !== "COOKING" &&
  item.itemType !== "MEAL" &&
  item.itemType !== "CRYSTAL" &&
  item.itemType !== "FURNITURE" &&
  item.itemType !== "COSMETIC" &&
  item.itemType !== "CARD" &&
  item.slot !== "THROWN";

/** Consumables consolidate across ownership levels; gear keeps its progression. */
export const getItemStackMergeBucketKey = (
  item: Pick<Item, "itemType">,
  row: Pick<
    UserItemWithRelations,
    "storedAtHome" | "equipped" | "activeVariantId" | "level"
  >,
) =>
  `${row.storedAtHome ? "home" : "carry"}:${row.equipped}:${row.activeVariantId ?? "none"}:${item.itemType === "CONSUMABLE" ? "consumable" : row.level}`;

/**
 * Item types that `mergeAllStacks` would consolidate in carried inventory or home storage:
 * the same rows and buckets it merges, where the stacks are not already packed full.
 */
export const countMergeableStackTypes = (
  rows: readonly (Pick<
    UserItemWithRelations,
    | "itemId"
    | "quantity"
    | "storedAtHome"
    | "isInAuction"
    | "craftingFinishedAt"
    | "equipped"
    | "activeVariantId"
    | "level"
  > & {
    item?: Pick<Item, "itemType" | "stackSize"> | null;
    imbuements: readonly unknown[];
    fortification?: Fortification;
  })[],
  storedAtHome: boolean,
  now: Date,
) => {
  const buckets = new Map<
    string,
    { itemId: string; stackSize: number; rows: number[] }
  >();
  for (const row of rows) {
    const { item } = row;
    if (
      !item ||
      !(item.stackSize > 1) ||
      row.quantity <= 0 ||
      row.storedAtHome !== storedAtHome ||
      row.isInAuction ||
      row.imbuements.length > 0 ||
      hasFortification(row) ||
      (row.craftingFinishedAt && row.craftingFinishedAt >= now)
    ) {
      continue;
    }
    const key = `${row.itemId}:${getItemStackMergeBucketKey(item, row)}`;
    const bucket = buckets.get(key);
    if (bucket) bucket.rows.push(row.quantity);
    else
      buckets.set(key, {
        itemId: row.itemId,
        stackSize: item.stackSize,
        rows: [row.quantity],
      });
  }
  const mergeable = new Set<string>();
  for (const { itemId, stackSize, rows: quantities } of buckets.values()) {
    const total = quantities.reduce((sum, quantity) => sum + quantity, 0);
    const packed = splitIntoStacks(total, stackSize);
    const sorted = [...quantities].sort((a, b) => b - a);
    // A merge cannot open rows, so a bucket needing more than it has stays as it is.
    if (packed.length > sorted.length) continue;
    if (sorted.length !== packed.length || sorted.some((q, i) => q !== packed[i])) {
      mergeable.add(itemId);
    }
  }
  return mergeable.size;
};

/**
 * ActionSelector badge lists for user items: amber stack quantity (bottom-right)
 * for every stack, red ownership level (bottom-left) for leveling gear.
 */
export const userItemActionBadges = <
  T extends {
    id: string;
    quantity: number;
    level: number;
    item: { itemType: string; slot: string };
  },
>(
  userItems: T[] | undefined,
): {
  counts: { id: string; quantity: number }[] | undefined;
  levels: { id: string; level: number }[] | undefined;
} => ({
  counts: userItems
    ?.filter((ui) => ui.quantity > 1)
    .map((ui) => ({ id: ui.id, quantity: ui.quantity })),
  levels: userItems
    ?.filter((ui) => showsItemLevelBadge(ui.item))
    .map((ui) => ({ id: ui.id, level: ui.level })),
});

/** Crystal fields needed to decide if an imbuement can move onto another item. */
export type ImbuementTransferCrystal = {
  name: string;
  crystalTargetTypes?: string | null;
};

export type ImbuementForTransfer = {
  id: string;
  item?: ImbuementTransferCrystal | null;
};

export type ImbuementTransferTarget = {
  canBeImbued: boolean;
  maxImbueNumber: number;
  itemType: string;
};

/**
 * Split imbuements into those that can stay on a target item vs those that must be removed
 * (target cannot be imbued, crystal type mismatch, or over maxImbueNumber).
 */
export const partitionImbuementsForItemTransfer = <T extends ImbuementForTransfer>(
  imbuements: T[],
  target: ImbuementTransferTarget,
): { keep: T[]; remove: T[] } => {
  if (!target.canBeImbued || target.maxImbueNumber <= 0) {
    return { keep: [], remove: [...imbuements] };
  }
  const keep: T[] = [];
  const remove: T[] = [];
  for (const imb of imbuements) {
    const restrictedType = imb.item?.crystalTargetTypes;
    const isCompatible =
      !!imb.item && (!restrictedType || restrictedType === target.itemType);
    if (isCompatible && keep.length < target.maxImbueNumber) {
      keep.push(imb);
    } else {
      remove.push(imb);
    }
  }
  return { keep, remove };
};

/**
 * Whether these effects let a token unlock the variant: an `unlockitemvariant` effect
 * without a binding unlocks any variant, a bound one only the variant it names.
 */
export const canUnlockVariant = (
  effects: ZodAllTags[],
  variantId: string | null | undefined,
) =>
  effects.some(
    (effect) =>
      effect.type === "unlockitemvariant" &&
      (!effect.variantId || effect.variantId === variantId),
  );
