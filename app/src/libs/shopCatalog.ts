import { ItemRarities, ItemTypes } from "@/drizzle/constants";
import type { Item, ItemType } from "@/drizzle/schema";
import { byItemName } from "@/libs/item";
import { ITEM_TYPE_LABELS } from "@/libs/itemsPage";

export type ShopSort = "rarity" | "price" | "name" | "type";

/** Silver labels for the catalog, purchase confirmation and wallet in each shop. */
export const SILVER_COPY = {
  seichi: {
    catalog: "seichi",
    purchase: "seichi silver",
    wallet: "Seichi Silver:",
  },
  silver: {
    catalog: "silver",
    purchase: "silver",
    wallet: "Silver:",
  },
} as const;

/** Sort choices of the phone catalog and their player-facing labels. */
export const SHOP_SORTS: { value: ShopSort; label: string }[] = [
  { value: "rarity", label: "Rarity" },
  { value: "price", label: "Price" },
  { value: "name", label: "Name" },
  { value: "type", label: "Type" },
];

/** Rarest first, then the cheapest: the order gear is chosen in, as in the backpack. */
const shopComparators: Record<
  ShopSort,
  <T extends ShopSortable>(a: T, b: T, priceOf: (item: T) => number) => number
> = {
  rarity: (a, b, priceOf) =>
    ItemRarities.indexOf(b.rarity) - ItemRarities.indexOf(a.rarity) ||
    priceOf(a) - priceOf(b) ||
    byItemName(a, b),
  price: (a, b, priceOf) => priceOf(a) - priceOf(b) || byItemName(a, b),
  name: (a, b) => byItemName(a, b),
  type: (a, b) =>
    ItemTypes.indexOf(a.itemType) - ItemTypes.indexOf(b.itemType) || byItemName(a, b),
};

/** A sorted copy of the catalog; the input keeps its order. */
export const sortShopItems = <T extends ShopSortable>(
  items: T[],
  sort: ShopSort,
  priceOf: (item: T) => number,
): T[] => [...items].sort((a, b) => shopComparators[sort](a, b, priceOf));

/** "All" plus one chip per item type in stock, in the game's type order, with counts. */
export const shopTypeChips = (
  items: Pick<Item, "itemType">[],
): { value: ItemType | "ALL"; label: string; count: number }[] => [
  { value: "ALL", label: "All", count: items.length },
  ...ItemTypes.flatMap((type) => {
    const count = items.filter((item) => item.itemType === type).length;
    return count > 0 ? [{ value: type, label: ITEM_TYPE_LABELS[type], count }] : [];
  }),
];

type ShopSortable = Pick<Item, "name" | "rarity" | "itemType">;
