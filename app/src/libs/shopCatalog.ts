import { ItemRarities, ItemTypes } from "@/drizzle/constants";
import type { Item } from "@/drizzle/schema";
import { byItemName } from "@/libs/item";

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

/** Break rarity ties by the price in the shop's currency, then by name. */
const shopComparators: Record<ShopSort, (a: ShopSortable, b: ShopSortable) => number> =
  {
    rarity: (a, b) =>
      ItemRarities.indexOf(b.item.rarity) - ItemRarities.indexOf(a.item.rarity) ||
      a.price - b.price ||
      byItemName(a, b),
    price: (a, b) => a.price - b.price || byItemName(a, b),
    name: byItemName,
    type: (a, b) =>
      ItemTypes.indexOf(a.item.itemType) - ItemTypes.indexOf(b.item.itemType) ||
      byItemName(a, b),
  };

/** Sort a copy of the catalog to preserve the input order. */
export const sortShopItems = <T extends ShopSortable>(
  items: T[],
  sort: ShopSort,
): T[] => [...items].sort(shopComparators[sort]);

type ShopSortable = {
  item: Pick<Item, "name" | "rarity" | "itemType">;
  price: number;
};
