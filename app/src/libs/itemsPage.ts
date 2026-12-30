import type { ItemRarity, ItemSlot, ItemType, UserStatus } from "@/drizzle/constants";
import {
  BULK_SELL_WARN_RARITIES,
  ItemRarities,
  ItemSlotTypes,
  ItemTypes,
  NonActionItemTypes,
} from "@/drizzle/constants";
import type { Item, UserData, UserItemWithRelations } from "@/drizzle/schema";
import { canDropFarmSeed } from "@/libs/farming";
import {
  applyActiveVariant,
  byItemName,
  calcItemSellingPrice,
  canEquipAdditional,
  compatibleEquipSlots,
  cosmeticSlotsForItem,
  countInventoryBucketSlots,
  countInventorySlots,
  countsTowardInventoryStorage,
  getEquipBlockReason,
  getHomeStorageBucket,
  getHomeStorageBucketCapacity,
  getHomeStorageBucketFullMessage,
  getInventoryBucket,
  getInventoryBucketCapacity,
  getInventoryBucketFullMessage,
  type InventoryBucket,
  type InventorySlotRow,
  isDropOnlyItem,
  isUnsellableCard,
  UNSELLABLE_CARD_REASON,
} from "@/libs/item";
import { needsInventoryRepair } from "@/libs/repair";
import { capitalizeFirstLetter, formatConjunctionList } from "@/utils/string";
import type { ProfileVillageStructure } from "@/utils/village";

/** Supported backpack sort choices and their player-facing labels. */
export const BACKPACK_SORTS: { value: BackpackSort; label: string }[] = [
  { value: "rarity", label: "Rarity" },
  { value: "type", label: "Type" },
  { value: "slot", label: "Slot" },
  { value: "name", label: "Name" },
  { value: "newest", label: "Newest" },
  { value: "durability", label: "Durability" },
];

/** Plural item type names for chips and counts. */
export const ITEM_TYPE_LABELS: Record<ItemType, string> = {
  WEAPON: "Weapons",
  CONSUMABLE: "Consumables",
  ARMOR: "Armor",
  ACCESSORY: "Accessories",
  MATERIAL: "Materials",
  COOKING: "Cooking",
  MEAL: "Meals",
  KEYSTONE: "Keystones",
  CRYSTAL: "Crystals",
  FURNITURE: "Furniture",
  COSMETIC: "Cosmetics",
  CARD: "Cards",
  OTHER: "Other",
};

/** Higher for rarer items. */
const rarityRank = (rarity: ItemRarity) => ItemRarities.indexOf(rarity);

/** Remaining durability as a share of its maximum; items that never wear count as full. */
const durabilityRatio = (ui: SortableItem) =>
  ui.item.maxDurability > 0 ? ui.durability / ui.item.maxDurability : 1;

/** Compares active-variant names using the shared item-name sorting rules. */
const byName = (a: SortableItem, b: SortableItem) =>
  byItemName(applyActiveVariant(a), applyActiveVariant(b));

/** Rarest first, then the least worn, then by name: the order gear is chosen in. */
const byRarityThenDurability = (a: SortableItem, b: SortableItem) =>
  rarityRank(b.item.rarity) - rarityRank(a.item.rarity) ||
  durabilityRatio(b) - durabilityRatio(a) ||
  byName(a, b);

const comparators: Record<BackpackSort, (a: SortableItem, b: SortableItem) => number> =
  {
    rarity: byRarityThenDurability,
    type: (a, b) =>
      ItemTypes.indexOf(a.item.itemType) - ItemTypes.indexOf(b.item.itemType) ||
      byName(a, b),
    slot: (a, b) =>
      ItemSlotTypes.indexOf(a.item.slot) - ItemSlotTypes.indexOf(b.item.slot) ||
      byName(a, b),
    name: byName,
    newest: (a, b) => b.createdAt.getTime() - a.createdAt.getTime() || byName(a, b),
    // Most worn first so repairs are easy to find; items that never wear come last.
    durability: (a, b) => {
      const wearA = a.item.maxDurability > 0 ? durabilityRatio(a) : 2;
      const wearB = b.item.maxDurability > 0 ? durabilityRatio(b) : 2;
      return wearA - wearB || byName(a, b);
    },
  };

/** A sorted copy of the backpack, favorites first; the input keeps its order. */
export const sortBackpack = <T extends SortableItem>(
  items: T[],
  sort: BackpackSort,
): T[] =>
  [...items].sort(
    (a, b) =>
      Number(!!b.isFavorite) - Number(!!a.isFavorite) || comparators[sort](a, b),
  );

/**
 * Whether a stack received items after the player's last visit to the Items page, in server
 * time. Nothing is new on a device's first visit (no last visit).
 */
export const isNewItem = (receivedAt: Date, lastVisit: Date | null) =>
  !!lastVisit && receivedAt > lastVisit;

/**
 * Backpack items matching the displayed or base name and the selected chip. `isNew` tells
 * the New chip which stacks arrived since the last visit.
 */
export const filterBackpack = <T extends UserItemWithRelations>(
  items: T[],
  filter: BackpackFilter,
  isNew: (userItem: T) => boolean = () => false,
): T[] => {
  const query = filter.query.trim().toLowerCase();
  return items.filter(
    (ui) =>
      (!query ||
        ui.item.name.toLowerCase().includes(query) ||
        applyActiveVariant(ui).name.toLowerCase().includes(query)) &&
      (filter.type === "ALL" ||
        (filter.type === "NEEDS_REPAIR"
          ? needsInventoryRepair(ui)
          : filter.type === "FAVORITES"
            ? !!ui.isFavorite
            : filter.type === "NEW"
              ? isNew(ui)
              : ui.item.itemType === filter.type)),
  );
};

/** Count the item types present in the backpack or shop, in the game's type order. */
export const itemTypeChips = (rows: { item: Pick<Item, "itemType"> }[]) =>
  ItemTypes.flatMap((type) => {
    const count = rows.filter((row) => row.item.itemType === type).length;
    return count > 0 ? [{ value: type, label: ITEM_TYPE_LABELS[type], count }] : [];
  });

/**
 * One chip per item type present, after Favorites and New when the bag holds any, plus
 * "Needs repair" when anything is worn.
 */
export const backpackFilterChips = <T extends UserItemWithRelations>(
  items: T[],
  isNew: (userItem: T) => boolean = () => false,
): { value: BackpackFilter["type"]; label: string; count: number }[] => {
  const worn = items.filter(needsInventoryRepair).length;
  const favorites = items.filter((ui) => ui.isFavorite).length;
  const fresh = items.filter(isNew).length;
  return [
    { value: "ALL", label: "All", count: items.length },
    ...(favorites > 0
      ? [{ value: "FAVORITES" as const, label: "Favorites", count: favorites }]
      : []),
    ...(fresh > 0 ? [{ value: "NEW" as const, label: "New", count: fresh }] : []),
    ...itemTypeChips(items),
    ...(worn > 0
      ? [{ value: "NEEDS_REPAIR" as const, label: "Needs repair", count: worn }]
      : []),
  ];
};

/** Whether an item's rarity is among the picked ones; none picked lets everything through. */
export const hasRarity =
  (rarities: ItemRarity[]) => (entry: { item: { rarity: ItemRarity } }) =>
    rarities.length === 0 || rarities.includes(entry.item.rarity);

/** Picks a rarity, or takes it back. */
export const toggleRarity = (rarities: ItemRarity[], rarity: ItemRarity) =>
  rarities.includes(rarity)
    ? rarities.filter((entry) => entry !== rarity)
    : [...rarities, rarity];

/** Every rarity with how many of the items have it, for the filter and select panels. */
export const rarityCounts = (items: { item: { rarity: ItemRarity } }[]) =>
  ItemRarities.map((rarity) => ({
    rarity,
    count: items.filter((entry) => entry.item.rarity === rarity).length,
  }));

/** Whether a backpack bag tab lists `bucket`; "All" leaves the card collection to its own tab. */
export const isInBag = (bucket: InventoryBucket, bag: string) =>
  bag === "all" ? bucket !== "cards" : bucket === bag;

/**
 * Slots available for ordinary equipment; dedicated cosmetics use the wardrobe. An item that
 * is never equipped fits none, but where it is worn in a hand it can still change hands.
 */
export const fittingSlots = (
  item: Pick<Item, "slot" | "itemType" | "maxEquips">,
  equipped: ItemSlot = "NONE",
): ItemSlot[] =>
  item.itemType === "COSMETIC" ||
  (item.maxEquips === 0 && !equipped.startsWith("HAND_"))
    ? []
    : cosmeticSlotsForItem(item);

/**
 * The six ITEM slots as players see them: one is the accessory's, the others are the battle
 * pouch. A worn accessory makes its own slot the accessory place, wherever it lies; without
 * one, keep its place while free, then prefer a free slot with a saved accessory look.
 * Otherwise fill from the back. Six other items leave no accessory place, and all six
 * stay pouch slots while `kept` is null.
 */
export const itemSlotLayout = (
  carried: SlottedItem[],
  kept?: ItemSlot | null,
  savedAccessories: string[] = [],
): ItemSlotLayout => {
  const slots = compatibleEquipSlots("ITEM");
  const wornIn = (slot: ItemSlot) => carried.find((ui) => ui.equipped === slot);
  const freeSlots = slots.filter((slot) => !wornIn(slot));
  const accessorySlot =
    slots.find((slot) => wornIn(slot)?.item.itemType === "ACCESSORY") ??
    (kept === null
      ? undefined
      : (freeSlots.find((slot) => slot === kept) ??
        freeSlots.find((slot) => savedAccessories.includes(slot)) ??
        freeSlots.at(-1)));
  return {
    accessorySlot,
    pouchSlots: slots.filter((slot) => slot !== accessorySlot),
    freeSlots,
  };
};

/**
 * The slots offered for an item: an accessory goes in the accessory place and other ITEM
 * gear in the pouch. A full pouch can still take the empty accessory place, and an accessory
 * without a place of its own can replace any of the six.
 */
export const offeredSlots = (
  item: Pick<Item, "slot" | "itemType" | "maxEquips">,
  { accessorySlot, pouchSlots, freeSlots }: ItemSlotLayout,
  equipped: ItemSlot = "NONE",
): ItemSlot[] => {
  const fits = fittingSlots(item, equipped);
  if (!isPouchOnly(fits) || !accessorySlot) return fits;
  if (item.itemType === "ACCESSORY") return [accessorySlot];
  const isOnlyPlace = freeSlots.length === 1 && freeSlots[0] === accessorySlot;
  return isOnlyPlace && equipped === "NONE"
    ? [...pouchSlots, accessorySlot]
    : pouchSlots;
};

/** Whether an item for these slots has to replace something in the pouch, which is picked. */
export const needsPouchPick = (offered: ItemSlot[], { freeSlots }: ItemSlotLayout) =>
  offered.length > 1 &&
  isPouchOnly(offered) &&
  !offered.some((slot) => freeSlots.includes(slot));

/**
 * Backpack and worn items that fit `slot`, other than the one already in it: favorites
 * first, then the rest of the backpack rarest and least worn on top, then gear worn in
 * another slot (a move); items the server would refuse come last. The accessory place lists
 * accessories only.
 */
export const rankSlotCandidates = <T extends UserItemWithRelations>(
  items: T[],
  slot: ItemSlot,
  getBlockedReason: (userItem: T, slot: ItemSlot) => string | null,
  itemSlots: ItemSlotLayout,
): SlotCandidate<T>[] =>
  items
    .filter(
      (ui) =>
        ui.equipped !== slot &&
        offeredSlots(ui.item, itemSlots, ui.equipped).includes(slot) &&
        (slot !== itemSlots.accessorySlot || ui.item.itemType === "ACCESSORY"),
    )
    .map((ui) => ({
      userItem: ui,
      equippedIn: ui.equipped === "NONE" ? null : ui.equipped,
      blockedReason: getBlockedReason(ui, slot),
    }))
    .sort(
      (a, b) =>
        Number(!!a.blockedReason) - Number(!!b.blockedReason) ||
        Number(!!a.equippedIn) - Number(!!b.equippedIn) ||
        Number(!!b.userItem.isFavorite) - Number(!!a.userItem.isFavorite) ||
        byRarityThenDurability(a.userItem, b.userItem),
    );

/** Slots a dragged item can land on: where it fits, except its own slot and refused ones. */
export const dropTargetsFor = <T extends UserItemWithRelations>(
  userItem: T,
  getBlockedReason: (userItem: T, slot: ItemSlot) => string | null,
  itemSlots: ItemSlotLayout,
): ItemSlot[] =>
  offeredSlots(userItem.item, itemSlots, userItem.equipped).filter(
    (slot) => slot !== userItem.equipped && !getBlockedReason(userItem, slot),
  );

/**
 * The slot an item's card fills: the one picked, else the first hand, or a free place in
 * the pouch and its last one when it is full. Other gear has a single slot.
 */
export const cardTargetSlot = (
  item: Pick<Item, "slot" | "itemType" | "maxEquips">,
  itemSlots: ItemSlotLayout,
  picked?: ItemSlot,
): ItemSlot | undefined => {
  const fits = offeredSlots(item, itemSlots);
  if (picked && fits.includes(picked)) return picked;
  return isPouchOnly(fits)
    ? (fits.filter((slot) => itemSlots.freeSlots.includes(slot)).at(-1) ?? fits.at(-1))
    : fits[0];
};

/** Battle hotkeys target equipped items that provide a combat action. */
export const canSetItemHotkey = (ui: UserItemWithRelations) =>
  ui.equipped !== "NONE" &&
  ui.quantity > 0 &&
  !NonActionItemTypes.includes(ui.item.itemType);

/** Whether these slots, at least one, are all ITEM slots: pouch or accessory place. */
export const isPouchOnly = (slots: ItemSlot[]) =>
  slots.length > 0 && slots.every((slot) => slot.startsWith("ITEM_"));

/** "Hand 2", "Head": a slot around the character, whose name depends on nothing worn. */
export const characterSlotName = (slot: ItemSlot) => {
  const [kind = slot, index] = slot.split("_");
  return [capitalizeFirstLetter(kind), index].filter(Boolean).join(" ");
};

/**
 * "Hand 2", "Accessory", "Pouch 3", "Head": a slot as players read it, on the figure and
 * elsewhere. Pouch places count as shown, without the accessory's.
 */
export const slotName = (slot: ItemSlot, itemSlots: ItemSlotLayout) => {
  if (slot === itemSlots.accessorySlot) return "Accessory";
  const place = itemSlots.pouchSlots.indexOf(slot);
  return place >= 0 ? `Pouch ${place + 1}` : characterSlotName(slot);
};

/** "in Hand 2", "in Pouch 3" or "as accessory": how a sentence says where gear is worn. */
export const inSlot = (slot: ItemSlot, itemSlots: ItemSlotLayout) =>
  slot === itemSlots.accessorySlot ? "as accessory" : `in ${slotName(slot, itemSlots)}`;

/** "Accessory" or "Battle pouch": which of the ITEM slots an item is for. */
export const itemSlotsName = (item: Pick<Item, "itemType">) =>
  item.itemType === "ACCESSORY" ? "Accessory" : "Battle pouch";

/** "Hand", "Accessory", "Pouch": where an item goes, without the place's number. */
export const itemPlaceName = (item: Pick<Item, "slot" | "itemType">) =>
  item.slot !== "ITEM"
    ? capitalizeFirstLetter(item.slot)
    : item.itemType === "ACCESSORY"
      ? "Accessory"
      : "Pouch";

/**
 * Why the server would refuse to equip this item anywhere: some items allow no equipped
 * copy, and else every equipped one, this one included, counts toward the item's equip
 * limit, so worn gear cannot move to another slot directly. Weapons changing hands are
 * not equipped anew and need no such check.
 */
export const equipLimitReason = <T extends UserItemWithRelations>(
  userItem: T,
  allItems: T[],
  itemSlots: ItemSlotLayout,
): string | null => {
  if (userItem.item.maxEquips === 0) return "Cannot be equipped";
  const equipped = allItems.filter(
    (ui) => ui.itemId === userItem.itemId && ui.equipped !== "NONE",
  );
  if (equipped.length < userItem.item.maxEquips) return null;
  if (userItem.equipped !== "NONE")
    return `Unequip from ${slotName(userItem.equipped, itemSlots)} first`;
  const [first] = equipped;
  return first ? `Already equipped ${inSlot(first.equipped, itemSlots)}` : null;
};

/**
 * Names the worn accessory that has to come off first: the server takes one accessory at a
 * time and does not trade it for another in one step.
 */
export const secondAccessoryReason = <T extends UserItemWithRelations>(
  { id, item }: T,
  allItems: T[],
): string | null => {
  if (item.itemType !== "ACCESSORY") return null;
  const worn = allItems.find(
    (ui) => ui.id !== id && ui.equipped !== "NONE" && ui.item.itemType === "ACCESSORY",
  );
  return worn ? `Unequip ${applyActiveVariant(worn).name} first` : null;
};

/**
 * Why the server would refuse another item of this kind beside the gear worn now: one
 * accessory, one item with a bloodline requirement and one armor in the hands. What the
 * item would replace counts too, so that is unequipped first.
 */
export const equipCategoryReason = <T extends UserItemWithRelations>(
  { id, item }: T,
  allItems: T[],
): string | null =>
  canEquipAdditional(
    item,
    allItems
      .filter((ui) => ui.equipped !== "NONE" && ui.id !== id)
      .map((ui) => ({
        slot: ui.equipped,
        itemType: ui.item.itemType,
        bloodlineId: ui.item.bloodlineId,
      })),
  );

/** What the layout of the ITEM slots depends on. */
export type SlottedItem = { equipped: ItemSlot; item: Pick<Item, "itemType"> };

/** Where the accessory and the battle pouch are among the six ITEM slots. */
export type ItemSlotLayout = {
  /**
   * The worn accessory's slot or an empty one for it; none while six other items are worn,
   * or were when the page last remembered the place.
   */
  accessorySlot: ItemSlot | undefined;
  /** The other ITEM slots, in the order they are numbered. */
  pouchSlots: ItemSlot[];
  /** Those of the six nothing is worn in. */
  freeSlots: ItemSlot[];
};

/** Orders the backpack can be shown in. */
export type BackpackSort =
  | "rarity"
  | "type"
  | "slot"
  | "name"
  | "newest"
  | "durability";

/** What the backpack shows: a name search plus one type chip. */
export type BackpackFilter = {
  query: string;
  type: ItemType | "ALL" | "NEEDS_REPAIR" | "FAVORITES" | "NEW";
};

/** A backpack item that fits a slot, with where it is worn and why it cannot be. */
export type SlotCandidate<T> = {
  userItem: T;
  equippedIn: ItemSlot | null;
  blockedReason: string | null;
};

type SortableItem = Pick<
  UserItemWithRelations,
  "durability" | "createdAt" | "activeVariantId" | "item"
> & { isFavorite?: boolean };

/**
 * Why a stack cannot be sold or dropped in bulk, as a phrase after its name ("is in
 * auction"), or null when it can. Farm market seeds stay while the player could not buy one
 * back, as with a single drop. A favorite sells when the player ticks it by hand; ticking
 * by rarity leaves favorites out.
 */
export const bulkSellBlockReason = (
  userItem: Pick<
    UserItemWithRelations,
    "equipped" | "storedAtHome" | "isInAuction" | "craftingFinishedAt"
  > & {
    item: Pick<
      Item,
      | "id"
      | "itemType"
      | "cardData"
      | "isFarmSeed"
      | "inShop"
      | "hidden"
      | "farmSellValue"
    >;
  },
  farmCurrency: number,
  now: Date = new Date(),
): string | null => {
  if (isUnsellableCard(userItem.item)) return UNSELLABLE_CARD_REASON;
  if (userItem.equipped !== "NONE") return "is equipped";
  const blocked = getEquipBlockReason(userItem, now);
  if (blocked) return blocked;
  if (!canDropFarmSeed(userItem.item, farmCurrency)) {
    return `needs ${userItem.item.farmSellValue} farm coins to buy back`;
  }
  return null;
};

/**
 * Select every shown stack of one rarity that `blockReason` allows, or deselect them when
 * all are already selected. Stacks outside `shown` keep their selection.
 */
export const toggleRarityPick = (
  shown: UserItemWithRelations[],
  rarity: ItemRarity,
  selected: string[],
  blockReason: (userItem: UserItemWithRelations) => string | null,
): string[] => {
  const ids = shown
    .filter((ui) => ui.item.rarity === rarity && blockReason(ui) === null)
    .map((ui) => ui.id);
  const allPicked = ids.length > 0 && ids.every((id) => selected.includes(id));
  return allPicked
    ? selected.filter((id) => !ids.includes(id))
    : [...selected, ...ids.filter((id) => !selected.includes(id))];
};

/** Off-shop field materials can earn Ryo once the stack clears the rounding threshold. */
export const isStackDrop = (
  ui: UserItemWithRelations,
  user: UserData,
  structures: ProfileVillageStructure[] | undefined,
  price?: number,
) => {
  const { item } = ui;
  if (item.itemType === "MATERIAL" && (item.canBeGathered || item.canBeHunted)) {
    return (price ?? calcItemSellingPrice(user, ui, structures)) <= 0;
  }
  return isDropOnlyItem(item);
};

/** Ryo a bulk sell pays and how many stacks sell or drop; a stack worth 0 ryo is dropped. */
export const bulkSellTotals = (
  items: UserItemWithRelations[],
  user: UserData,
  structures: ProfileVillageStructure[] | undefined,
) => {
  const totals = { ryo: 0, sellCount: 0, dropCount: 0 };
  for (const ui of items) {
    const price = calcItemSellingPrice(user, ui, structures);
    if (price > 0) {
      totals.ryo += price;
      totals.sellCount += 1;
    } else totals.dropCount += 1;
  }
  return totals;
};

/** What a bulk sell does with its stacks: some sell, and those worth nothing are dropped. */
export const bulkSellVerb = ({
  sellCount,
  dropCount,
}: Pick<ReturnType<typeof bulkSellTotals>, "sellCount" | "dropCount">) =>
  dropCount === 0 ? "Sell" : sellCount === 0 ? "Drop" : "Sell or drop";

/** Stacks rare enough that a bulk sell names them again before they go. */
export const warnedItems = (items: UserItemWithRelations[]) =>
  items.filter((ui) => BULK_SELL_WARN_RARITIES.includes(ui.item.rarity));

/** Describe confirmed sales, refused stacks and sales that need authoritative reconciliation. */
export const bulkSellMessage = (
  prices: number[],
  refused: { name: string; reason: string }[],
  unconfirmed: { name: string }[] = [],
) => {
  const plural = (count: number) => `${count} item${count === 1 ? "" : "s"}`;
  const sold = prices.filter((price) => price > 0);
  const dropped = prices.length - sold.length;
  const ryo = sold.reduce((sum, price) => sum + price, 0);
  const done =
    sold.length > 0
      ? `Sold ${plural(sold.length)} for ${ryo.toLocaleString()} ryo${dropped > 0 ? ` and dropped ${dropped}` : ""}.`
      : dropped > 0
        ? `Dropped ${plural(dropped)}.`
        : unconfirmed.length > 0
          ? "No sales were confirmed."
          : "Nothing was sold.";
  const stayed = refused.map(({ name, reason }) => `${name} ${reason}`).join("; ");
  return [
    done,
    ...(refused.length > 0 ? [`${refused.length} stayed: ${stayed}.`] : []),
    ...(unconfirmed.length > 0
      ? [
          `Could not confirm ${unconfirmed.map(({ name }) => name).join(", ")}. Your inventory and ryo will be refreshed.`,
        ]
      : []),
  ].join(" ");
};

/** Statuses that may use home storage; sleeping at home is allowed. */
export const HOME_STORAGE_STATUSES = [
  "AWAKE",
  "ASLEEP",
] as const satisfies UserStatus[];

/**
 * Why the player cannot reach their home storage, or null when they can: awake or asleep
 * in their own village, as for furnishing the home.
 */
export const homeStorageBlockReason = (user: {
  sector: number;
  status: UserStatus;
  village?: { sector: number } | null;
}): string | null => {
  if (!user.village || user.sector !== user.village.sector) {
    return "Return to your own village to use your home storage";
  }
  if (!(HOME_STORAGE_STATUSES as readonly UserStatus[]).includes(user.status)) {
    return "You cannot use your home storage right now";
  }
  return null;
};

type HomeStorageRow = InventorySlotRow & {
  id: string;
  item: NonNullable<InventorySlotRow["item"]> & {
    name: string;
    itemType: ItemType;
    isEventItem: boolean;
  };
};

/**
 * Split the requested stacks into those that move between backpack and home storage and
 * those that stay, in request order. Accepted stacks reserve their destination capacity;
 * recovered listings can share backpack slots. Furniture is managed from the home.
 * `bagLabels` names a full bag as the page does.
 */
export const planHomeStorageMove = <T extends HomeStorageRow>({
  rows,
  userItemIds,
  toHome,
  user,
  homeStorage,
  bagLabels,
}: {
  rows: T[];
  userItemIds: string[];
  toHome: boolean;
  user: UserData;
  homeStorage: number;
  bagLabels?: Record<InventoryBucket, string>;
}) => {
  const moving: T[] = [];
  const refused: { userItemId: string; name: string; reason: string }[] = [];
  const used = new Map<string, number>();
  const projectedRows = [...rows];
  const bucketOf = (ui: T) =>
    toHome ? getHomeStorageBucket(ui.item) : getInventoryBucket(ui.item);
  for (const ui of rows) {
    if (toHome && ui.storedAtHome)
      used.set(bucketOf(ui), (used.get(bucketOf(ui)) ?? 0) + 1);
  }
  for (const userItemId of userItemIds) {
    const ui = rows.find((row) => row.id === userItemId);
    const reason = ((): string | null => {
      if (!ui) return "is not in your inventory";
      if (ui.item.itemType === "FURNITURE") {
        return "is furniture; manage it from your home";
      }
      if (toHome && ui.item.itemType === "CARD") {
        return "is a card; it stays in your card collection";
      }
      if (ui.equipped !== "NONE") return "is equipped";
      if (ui.storedAtHome === toHome) {
        return toHome
          ? "is already in your home storage"
          : "is already in your backpack";
      }
      if (toHome && ui.isInAuction) return "is reserved in an auction or trade offer";
      if (toHome) {
        const bucket = getHomeStorageBucket(ui.item);
        if (
          (used.get(bucket) ?? 0) >= getHomeStorageBucketCapacity(bucket, homeStorage)
        ) {
          return `does not fit: ${getHomeStorageBucketFullMessage(bucket)}`;
        }
      } else {
        const bucket = getInventoryBucket(ui.item);
        if (
          countInventoryBucketSlots(
            [...projectedRows, { ...ui, storedAtHome: false }],
            bucket,
          ) > getInventoryBucketCapacity(bucket, user)
        ) {
          // Accepted withdrawals already occupy bag slots in this batch's projected inventory.
          const held = countHeldInventorySlots(projectedRows, bucket);
          return `does not fit: ${getInventoryBucketFullMessage(bucket, held, bagLabels?.[bucket])}`;
        }
      }
      return null;
    })();
    if (ui && !reason) {
      moving.push(ui);
      if (toHome) used.set(bucketOf(ui), (used.get(bucketOf(ui)) ?? 0) + 1);
      else projectedRows.push({ ...ui, storedAtHome: false });
    } else {
      refused.push({ userItemId, name: ui?.item.name ?? "Item", reason: reason ?? "" });
    }
  }
  return { moving, refused };
};

/** Why one stack cannot move to (`toHome`) or from home storage now, as a sentence. */
export const homeStorageMoveBlockReason = <T extends HomeStorageRow>({
  userItemId,
  ...plan
}: Omit<Parameters<typeof planHomeStorageMove<T>>[0], "userItemIds"> & {
  userItemId: string;
}) => {
  const reason = planHomeStorageMove({ ...plan, userItemIds: [userItemId] }).refused[0]
    ?.reason;
  return reason ? reason.charAt(0).toUpperCase() + reason.slice(1) : null;
};

/**
 * The stacks of a bulk move that fit, in request order and at most `limit` of them, so
 * "Take out all" or "Store all materials" moves what has room instead of being refused.
 */
export const planBulkHomeStorageMove = <T extends HomeStorageRow>({
  limit,
  ...plan
}: Parameters<typeof planHomeStorageMove<T>>[0] & { limit: number }) => {
  const { moving, refused } = planHomeStorageMove(plan);
  return {
    userItemIds: moving.slice(0, limit).map((ui) => ui.id),
    // Stacks that stay where they are, with why in plain words ("Gear bag is full").
    staying: [
      ...refused.map((entry) => ({
        userItemId: entry.userItemId,
        reason: plainReason(entry.reason),
      })),
      ...moving
        .slice(limit)
        .map((ui) => ({ userItemId: ui.id, reason: `Up to ${limit} at a time` })),
    ],
  };
};

/** A refusal as a short sentence: "does not fit: Gear bag is full" reads "Gear bag is full". */
const plainReason = (reason: string) => {
  const text = reason.replace(/^does not fit: /, "");
  return text.charAt(0).toUpperCase() + text.slice(1);
};

/** Summarize moved stacks and group matching refusals to keep batch feedback compact. */
export const homeStorageMoveMessage = (
  moved: number,
  toHome: boolean,
  refused: { name: string; reason: string }[],
) => {
  const items = `${moved} item${moved === 1 ? "" : "s"}`;
  const done =
    moved === 0
      ? "Nothing was moved."
      : toHome
        ? `Stored ${items} in your home.`
        : `Took ${items} out of your home.`;
  const groups = new Map<string, { name: string; count: number }>();
  for (const { name, reason } of refused) {
    groups.set(reason, { name, count: (groups.get(reason)?.count ?? 0) + 1 });
  }
  const stayed = [...groups]
    .map(([reason, { name, count }]) =>
      count === 1 ? `${name} ${reason}` : `${count} items (${reason})`,
    )
    .join("; ");
  return refused.length > 0 ? `${done} ${refused.length} stayed: ${stayed}.` : done;
};

/**
 * Bag slots used by carried stacks left out of the backpack list: auction escrow slots
 * (see `countInventorySlots`), then unfinished crafts (the order of getEquipBlockReason).
 */
export const countUnlistedBagStacks = (rows: InventorySlotRow[], now: Date) => {
  const counted = rows.filter(countsTowardInventoryStorage);
  const auction = countInventorySlots(
    counted.filter((ui) => ui.isInAuction),
    now,
  );
  const crafting = counted.filter(
    (ui) => !ui.isInAuction && !!ui.craftingFinishedAt && ui.craftingFinishedAt > now,
  ).length;
  return { auction, crafting };
};

/** Stacks of one inventory bucket that use bag space without showing in the backpack. */
export const countHeldInventorySlots = (
  rows: InventorySlotRow[],
  bucket: InventoryBucket,
  now: Date = new Date(),
) =>
  countUnlistedBagStacks(
    rows.filter((row) => !!row.item && getInventoryBucket(row.item) === bucket),
    now,
  );

/** Says which unlisted stacks still use bag space, or null when every counted stack is listed. */
export const unlistedBagStacksNote = ({
  auction,
  crafting,
}: ReturnType<typeof countUnlistedBagStacks>) => {
  const parts = [
    auction > 0 ? `${auction} in auction` : null,
    crafting > 0 ? `${crafting} being crafted` : null,
  ].filter((part) => part !== null);
  return parts.length > 0 ? `Also using space: ${parts.join(", ")}.` : null;
};

/**
 * "Gear bag is 2 over the limit. Until it is back under it, ...", for the bags that are over
 * theirs; null when none is. Each bag has its own limit, so `consequence` speaks of the one
 * bag or the several.
 */
export const overLimitNote = <T extends string>(
  bags: { value: T; count: number; max: number; over: boolean }[],
  labels: Record<T, string>,
  consequence: (isOne: boolean) => string,
) => {
  const over = bags.filter((bag) => bag.over);
  if (over.length === 0) return null;
  const isOne = over.length === 1;
  const names = over.map((bag) => `${labels[bag.value]} is ${bag.count - bag.max}`);
  return `${formatConjunctionList(names)} over the limit. Until ${isOne ? "it is" : "they are"} back under it, ${consequence(isOne)}.`;
};

/**
 * Slots used and available across storage parts (bag buckets or home buckets), each with
 * its own limit: the total counts against the sum, and is over only while a part is.
 */
export const storageTotal = (
  parts: { count: number; max: number; over?: boolean }[],
) => ({
  used: parts.reduce((sum, part) => sum + part.count, 0),
  max: parts.reduce((sum, part) => sum + part.max, 0),
  over: parts.some((part) => part.over ?? part.count > part.max),
});
