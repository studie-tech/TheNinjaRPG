import { useSyncExternalStore } from "react";
import type { ItemSlot } from "@/drizzle/constants";

/**
 * The drag on the Items page as its tiles, drop places and follower show it. It changes
 * several times during one drag, so it lives beside React's tree: only the parts whose own
 * answer changes render again.
 */
export const useItemDrag = <T extends string | boolean | null>(
  select: (drag: ItemDrag) => T,
): T =>
  useSyncExternalStore(
    subscribe,
    () => select(current),
    () => select(IDLE),
  );

/** Changes parts of the drag. */
export const updateItemDrag = (change: Partial<ItemDrag>) => {
  const keys = Object.keys(change) as (keyof ItemDrag)[];
  if (keys.every((key) => current[key] === change[key])) return;
  current = { ...current, ...change };
  for (const listener of listeners) listener();
};

/** Nothing is dragged any more. */
export const endItemDrag = () => updateItemDrag({ sourceId: null, place: null });

const IDLE: ItemDrag = { sourceId: null, place: null, hasPicture: false };

let current = IDLE;
const listeners = new Set<() => void>();
const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
};

/** Where the pointer is: over a slot, or over the backpack while it takes worn gear off. */
export type ItemDragPlace = ItemSlot | "backpack";

interface ItemDrag {
  /** The user item whose tile the drag started on. */
  sourceId: string | null;
  place: ItemDragPlace | null;
  /** The page draws the item itself, in place of the browser's picture; set as a drag starts. */
  hasPicture: boolean;
}
