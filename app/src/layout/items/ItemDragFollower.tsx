"use client";

import { useEffect, useEffectEvent, useLayoutEffect, useRef, useState } from "react";
import { type ItemSlot, ItemSlots } from "@/drizzle/constants";
import type { UserItemWithRelations } from "@/drizzle/schema";
import {
  endItemDrag,
  type ItemDragPlace,
  updateItemDrag,
  useItemDrag,
} from "@/hooks/useItemDrag";
import { useItemSlots } from "@/hooks/useItemSlots";
import { DragFollower, FOLLOWER_FADE_MS, placeFollower } from "@/layout/DragFollower";
import { ItemArt } from "@/layout/items/ItemCard";
import { applyActiveVariant, isHandSwap } from "@/libs/item";
import { type ItemSlotLayout, inSlot, isPouchOnly } from "@/libs/itemsPage";

/**
 * The dragged item beside the pointer: its tile, slightly raised and tilted, over a label
 * with its name and what letting go here does. The browser still runs the drag; only its own
 * picture is swapped for an empty one, and where that is not possible it stays and nothing
 * is drawn here. The follower moves outside React, once per frame.
 */
export function ItemDragFollower({
  dragged,
  userItems,
  dropTargets,
  onLost,
}: ItemDragFollowerProps) {
  const place = useItemDrag((drag) => drag.place);
  const hasPicture = useItemDrag((drag) => drag.hasPicture);
  const followerRef = useRef<HTMLDivElement>(null);
  const sourceRef = useRef<Element | null>(null);
  const pointRef = useRef<Point>({ x: 0, y: 0 });
  // What the follower last showed, kept while it fades out.
  const [shown, setShown] = useState<Shown | null>(null);
  const itemSlots = useItemSlots();
  const effect =
    dragged && dropEffect(dragged, place, dropTargets ?? [], userItems, itemSlots);
  if (
    dragged &&
    hasPicture &&
    (shown?.userItem !== dragged || shown.effect !== effect)
  ) {
    setShown({ userItem: dragged, effect });
  }
  const loseDrag = useEffectEvent(onLost);

  // Ahead of the tile's own handler: the browser takes its picture right after the event.
  useEffect(() => {
    const picture = new Image();
    picture.src = EMPTY_PICTURE;
    const onDragStart = (event: DragEvent) => {
      const source = elementOf(event.target)?.closest(DRAG_SOURCE);
      if (!source) return;
      sourceRef.current = source;
      pointRef.current = { x: event.clientX, y: event.clientY };
      const transfer = event.dataTransfer;
      const canReplace =
        picture.naturalWidth > 0 && typeof transfer?.setDragImage === "function";
      if (canReplace) transfer.setDragImage(picture, 0, 0);
      updateItemDrag({ hasPicture: canReplace });
    };
    window.addEventListener("dragstart", onDragStart, true);
    return () => window.removeEventListener("dragstart", onDragStart, true);
  }, []);

  const draggedId = dragged?.id;
  useEffect(() => {
    if (!draggedId) return;
    updateItemDrag({ sourceId: draggedId });
    let frame = 0;
    let entered: EventTarget | null = null;
    const move = () => {
      frame = 0;
      placeFollower(followerRef.current, pointRef.current);
    };
    const onDragEnter = (event: DragEvent) => {
      entered = event.target;
    };
    const onDragOver = (event: DragEvent) => {
      pointRef.current = { x: event.clientX, y: event.clientY };
      updateItemDrag({ place: placeOf(event.target) });
      followerRef.current?.style.removeProperty("opacity");
      if (!frame) frame = requestAnimationFrame(move);
    };
    // Moving between elements enters the next one first, so leaving the one entered last
    // means the pointer left the window.
    const onDragLeave = (event: DragEvent) => {
      if (event.relatedTarget || event.target !== entered) return;
      updateItemDrag({ place: null });
      followerRef.current?.style.setProperty("opacity", "0");
    };
    // A tile that left the page never hears of the drag's end. The mouse only moves without
    // a pressed button once the drag is over.
    const onMouseMove = (event: MouseEvent) => {
      if (event.buttons === 0 && !sourceRef.current?.isConnected) loseDrag();
    };
    window.addEventListener("dragenter", onDragEnter, true);
    window.addEventListener("dragover", onDragOver, true);
    window.addEventListener("dragleave", onDragLeave, true);
    window.addEventListener("mousemove", onMouseMove, true);
    return () => {
      window.removeEventListener("dragenter", onDragEnter, true);
      window.removeEventListener("dragover", onDragOver, true);
      window.removeEventListener("dragleave", onDragLeave, true);
      window.removeEventListener("mousemove", onMouseMove, true);
      cancelAnimationFrame(frame);
      endItemDrag();
    };
  }, [draggedId]);

  // In place before its first paint, and again whenever the label changes its size.
  useLayoutEffect(() => {
    if (shown) placeFollower(followerRef.current, pointRef.current);
  }, [shown]);

  const isFading = !dragged && !!shown;
  useEffect(() => {
    if (!isFading) return;
    const timer = setTimeout(() => setShown(null), FOLLOWER_FADE_MS);
    return () => clearTimeout(timer);
  }, [isFading]);

  if (!shown) return null;
  const look = applyActiveVariant(shown.userItem);
  return (
    <DragFollower
      ref={followerRef}
      data-item-drag={isFading ? "ending" : "active"}
      name={look.name}
      effect={shown.effect}
      isFading={isFading}
    >
      <ItemArt
        image={look.image}
        alt=""
        rarity={shown.userItem.item.rarity}
        isShaded={false}
        className="bg-card ml-[4px] h-[64px] w-[64px] -rotate-4 rounded-[12px] shadow-[0_10px_22px_rgb(0_0_0/0.45)]"
      />
    </DragFollower>
  );
}

/** What letting go at `place` does, in the player's words; null where it does nothing. */
const dropEffect = (
  dragged: UserItemWithRelations,
  place: ItemDragPlace | null,
  dropTargets: ItemSlot[],
  userItems: UserItemWithRelations[],
  itemSlots: ItemSlotLayout,
) => {
  if (place === "backpack") return "Unequip";
  if (!place || !dropTargets.includes(place)) return null;
  const worn = userItems.find((ui) => ui.equipped === place);
  if (!worn) {
    // An accessory makes any ITEM slot its place, and a full pouch takes the empty
    // accessory place as one more of its own.
    if (dragged.item.itemType === "ACCESSORY" && isPouchOnly([place]))
      return "Equip as accessory";
    return place === itemSlots.accessorySlot
      ? "Add to pouch"
      : `Equip ${inSlot(place, itemSlots)}`;
  }
  const { name } = applyActiveVariant(worn);
  // A weapon from the other hand trades places instead of sending this one to the bag.
  return isHandSwap(dragged.equipped, place)
    ? `Swaps with ${name}`
    : `Replaces ${name}`;
};

const placeOf = (target: EventTarget | null): ItemDragPlace | null => {
  const element = elementOf(target);
  if (element?.closest("[data-unequip-drop]")) return "backpack";
  const slot = element?.closest<HTMLElement>("[data-slot]")?.dataset.slot;
  return ItemSlots.find((entry) => entry === slot) ?? null;
};

/** Firefox reports text nodes as drag targets. */
const elementOf = (target: EventTarget | null) =>
  target instanceof Element
    ? target
    : target instanceof Node
      ? target.parentElement
      : null;

/** The Items page's tiles that can be dragged now. */
const DRAG_SOURCE = '[data-user-item-id][draggable="true"]';

/** One transparent pixel. */
const EMPTY_PICTURE =
  "data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7";

type Point = { x: number; y: number };

type Shown = { userItem: UserItemWithRelations; effect: string | null };

interface ItemDragFollowerProps {
  /** The item being dragged; the follower fades out once there is none. */
  dragged: UserItemWithRelations | null;
  /** Carried items, for the one a drop replaces. */
  userItems: UserItemWithRelations[];
  /** The slots the item can be dropped on. */
  dropTargets: ItemSlot[] | undefined;
  /** The drag ended without its tile hearing of it, because the tile left the page. */
  onLost: () => void;
}
