"use client";

import { createContext, useContext } from "react";
import type { ItemSlotLayout } from "@/libs/itemsPage";

/** The accessory place and battle pouch as the Items page shows them now. */
export const ItemSlotsContext = createContext<ItemSlotLayout | null>(null);

/** Where the accessory place and the pouch are, so every part of the page names a slot alike. */
export const useItemSlots = () => {
  const itemSlots = useContext(ItemSlotsContext);
  if (!itemSlots) throw new Error("useItemSlots needs an ItemSlotsContext provider");
  return itemSlots;
};
