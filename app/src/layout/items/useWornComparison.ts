import { useState } from "react";
import { api } from "@/app/_trpc/client";
import type { ItemSlot } from "@/drizzle/constants";
import type { ComparableUserItem } from "@/libs/itemStats";
import { isEquipment, wornComparisons } from "@/libs/itemStats";
import type { fittingSlots } from "@/libs/itemsPage";

/**
 * Compares any item, owned or not (see `asUserItem`), with the gear the player wears in its
 * place. The carried items are read only while `isActive`, so a list of shop items or
 * auction lots costs nothing until one is opened, and afresh each time, as evolving,
 * repairs and battles change worn gear without refreshing this list. An item for the hands
 * compares with one hand at a time: the worn one first, or the one the player picks. The pick
 * lasts while mounted, so a window that swaps its item in place needs the item's id as key.
 */
export const useWornComparison = (
  userItem: ComparableUserItem & {
    equipped: ItemSlot;
    item: Parameters<typeof fittingSlots>[0];
  },
  isActive: boolean,
) => {
  const [picked, setPicked] = useState<ItemSlot>();
  const { data: carried } = api.item.getUserItemsWithVariants.useQuery(undefined, {
    enabled: isActive && isEquipment(userItem.item),
    // Unlike `refetchOnMount`, this also covers a window that stays mounted while closed.
    staleTime: 0,
  });
  const comparisons = isActive ? wornComparisons(userItem, carried ?? []) : [];
  const comparison =
    comparisons.find(({ slot }) => slot === picked) ??
    comparisons.find(({ worn }) => worn);
  return {
    /**
     * Undefined while loading, and when nothing is worn in the item's place. The worn item
     * comes with its looks, so `applyActiveVariant` gives the name the player knows it by.
     */
    comparison,
    /** The slots to choose from. */
    slots: comparisons.map(({ slot }) => slot),
    pick: setPicked,
  };
};
