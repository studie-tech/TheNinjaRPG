"use client";

import { AlertTriangle } from "lucide-react";
import type React from "react";
import { Fragment } from "react";
import type { ItemRarity, ItemSlot } from "@/drizzle/constants";
import type { UserItemWithRelations, UserItemWithVariants } from "@/drizzle/schema";
import { useItemDrag } from "@/hooks/useItemDrag";
import { useItemSlots } from "@/hooks/useItemSlots";
import {
  ART_LABEL,
  DRAGGED_TILE,
  ItemArt,
  USER_ITEM_DRAG_TYPE,
} from "@/layout/items/ItemCard";
import { SlotOutline } from "@/layout/items/SlotOutline";
import { applyActiveVariant, showsItemLevelBadge } from "@/libs/item";
import { characterSlotName, type ItemSlotLayout, slotName } from "@/libs/itemsPage";
import { cn } from "@/libs/shadui";

/**
 * The character with its nine gear slots and, below, the battle pouch with the accessory in
 * its first place, in five layouts:
 * - `doll`: armor down the left, hands, thrown and keystone down the right, the character
 *   in between;
 * - `board`: a small character with the slots beside it, for phones and wherever the figure
 *   shares its panel;
 * - `strip`: the nine slots alone in two rows, armor over hands, each as wide as the strip;
 * - `pouch`: the battle pouch alone, in the strip's place while an item for it is open;
 * - `rail`: every slot with the pouch as one narrow column.
 * Tiles accept dropped items while a drag is in progress, and with `onDragItem` worn items
 * can be dragged off. Doll and board place the same elements differently, so the live
 * character survives a change between them.
 */
export function EquipmentFigure({
  layout = "doll",
  userItems,
  activeSlot,
  dropTargets,
  fitSlots,
  targetSlot,
  masteryWarning,
  hotkeys,
  onSlotClick,
  onDropItem,
  onDragItem,
  wrapTile,
  character,
  hasPouch = true,
  look,
}: EquipmentFigureProps) {
  const dragPlace = useItemDrag((drag) => drag.place);
  const draggedId = useItemDrag((drag) => drag.sourceId);
  // The fitting slot under the dragged item stands out from the other fitting ones.
  const dropSlot = dropTargets?.find((slot) => slot === dragPlace);
  const itemSlots = useItemSlots();
  const itemEntries = itemSlotEntries(itemSlots);
  const slotTile = ({ slot, label }: SlotEntry, size: TileSize) => {
    const userItem = userItems.find((ui) => ui.equipped === slot);
    if (look) return lookTile({ slot, label }, size, userItem);
    const isTarget = dropTargets?.includes(slot) ?? false;
    const isFit = fitSlots?.includes(slot) ?? false;
    const isDimmed = !!dropTargets && !isTarget;
    const isAccessory = slot === itemSlots.accessorySlot;
    const tile = (
      <button
        key={slot}
        type="button"
        data-slot={slot}
        data-user-item-id={userItem?.id}
        aria-label={
          userItem
            ? [
                `${label}: ${applyActiveVariant(userItem).name}`,
                masteryWarning(userItem) ?? slotNote(userItem),
              ]
                .filter(Boolean)
                .join(", ")
            : `${label} slot, empty`
        }
        aria-current={slot === activeSlot || slot === targetSlot ? "true" : undefined}
        onClick={() => onSlotClick(slot)}
        draggable={!!onDragItem && !!userItem}
        onDragStart={(event) => {
          if (!onDragItem || !userItem) return;
          event.dataTransfer.setData(USER_ITEM_DRAG_TYPE, userItem.id);
          event.dataTransfer.effectAllowed = "move";
          onDragItem(userItem);
        }}
        onDragEnd={() => onDragItem?.(null)}
        onDragOver={(event) => {
          if (!isTarget) return;
          event.preventDefault();
          if (event.dataTransfer) event.dataTransfer.dropEffect = "move";
        }}
        onDrop={(event) => {
          if (!isTarget) return;
          event.preventDefault();
          const userItemId = event.dataTransfer?.getData(USER_ITEM_DRAG_TYPE);
          if (userItemId) onDropItem(userItemId, slot);
        }}
        title={userItem ? undefined : `${label}: empty`}
        className={cn(
          SLOT_TILE,
          TILE_SIZE[size],
          !userItem && EMPTY_TILE,
          slot === activeSlot && CHOSEN_RING,
          (isTarget || isFit) && FIT_RING,
          isFit && targetSlot && slot !== targetSlot && OTHER_FIT_RING,
          isTarget && dropSlot && (slot === dropSlot ? DROP_RING : OTHER_FIT_RING),
          isDimmed && "opacity-40",
          userItem && userItem.id === draggedId && DRAGGED_TILE,
        )}
      >
        {userItem ? (
          <EquippedTileContent
            userItem={userItem}
            hotkey={hotkeys?.[userItem.itemId]}
            warning={masteryWarning(userItem)}
            size={size}
            isAccessory={isAccessory}
          />
        ) : (
          <>
            <SlotOutline
              slot={slot}
              isAccessory={isAccessory}
              className={size === "pouch" ? "mb-[8px] h-[54%] w-[54%]" : undefined}
            />
            {size === "pouch" && (
              // The pouch has no names under its slots, so an empty one says its own.
              <span
                aria-hidden
                className={cn(
                  "text-muted-foreground text-scaled-10 leading-scaled-11 absolute inset-x-0 bottom-[3px] text-center",
                  isAccessory && LONG_NAME,
                )}
              >
                {label}
              </span>
            )}
          </>
        )}
      </button>
    );
    return wrapTile ? (
      <span key={slot} className="contents">
        {wrapTile(slot, userItem, tile)}
      </span>
    ) : (
      tile
    );
  };
  // Look mode: each slot shows its cosmetic, marked, or its gear dimmed; slots without a
  // look (keystone, pouch) stay out of reach.
  const lookTile = (
    { slot, label }: SlotEntry,
    size: TileSize,
    userItem: UserItemWithRelations | undefined,
  ) => {
    const cosmetic = look?.cosmeticFor(slot);
    const takesLook = look?.slots.includes(slot) ?? false;
    const wornName = userItem && applyActiveVariant(userItem).name;
    const isUnknown = takesLook && !look?.isLoaded;
    const tile = (
      <button
        key={slot}
        type="button"
        data-slot={slot}
        disabled={!takesLook}
        aria-label={
          isUnknown
            ? `${label}: look not loaded`
            : cosmetic
              ? `${label}: ${cosmetic.name}, cosmetic ${wornName ? `over ${wornName}` : "saved, no gear worn"}`
              : wornName
                ? `${label}: shows your gear, ${wornName}`
                : `${label}: nothing worn`
        }
        aria-current={slot === activeSlot ? "true" : undefined}
        onClick={() => onSlotClick(slot)}
        className={cn(
          SLOT_TILE,
          "disabled:cursor-default disabled:opacity-45 disabled:hover:translate-y-0",
          TILE_SIZE[size],
          (isUnknown || (!cosmetic && !userItem)) && EMPTY_TILE,
          slot === activeSlot && CHOSEN_RING,
        )}
      >
        {isUnknown ? (
          <SlotOutline slot={slot} />
        ) : cosmetic ? (
          <ItemArt
            image={cosmetic.image}
            alt=""
            rarity={cosmetic.rarity}
            isShaded={false}
            edgeClass="border-violet-500"
            className={cn(
              "h-full w-full rounded-[inherit]",
              !userItem && "[&>span:first-child]:opacity-60",
            )}
          >
            {/* Without gear in the slot the character does not show it yet. */}
            {!userItem && (
              <span aria-hidden className={LOOK_BAND}>
                Saved
              </span>
            )}
          </ItemArt>
        ) : userItem ? (
          <ItemArt
            image={applyActiveVariant(userItem).image}
            alt=""
            rarity={userItem.item.rarity}
            isShaded={false}
            // Only the picture fades: this slot shows plain gear.
            className="h-full w-full rounded-[inherit] [&>span:first-child]:opacity-60 [&>span:first-child]:grayscale"
          >
            <span aria-hidden className={LOOK_BAND}>
              Gear
            </span>
          </ItemArt>
        ) : (
          <SlotOutline slot={slot} />
        )}
      </button>
    );
    return takesLook && look?.wrap ? (
      <Fragment key={slot}>{look.wrap(slot, tile)}</Fragment>
    ) : (
      tile
    );
  };
  const labelled = (entry: SlotEntry, className?: string) => (
    <div
      key={entry.slot}
      className={cn("flex min-w-0 flex-col items-center gap-[3px]", className)}
    >
      {slotTile(entry, layout)}
      <span
        aria-hidden
        className={cn(
          // The narrowest layouts leave a slot less room than its name takes.
          "text-scaled-11 leading-scaled-13 whitespace-nowrap @max-[28.75rem]/page:tracking-[-0.5px]",
          dropTargets?.includes(entry.slot) || fitSlots?.includes(entry.slot)
            ? "text-success font-semibold"
            : entry.slot === activeSlot
              ? "text-foreground font-semibold"
              : "text-muted-foreground",
          look && !look.slots.includes(entry.slot) && "opacity-60",
        )}
      >
        {entry.label}
      </span>
    </div>
  );

  if (layout === "rail") {
    return (
      <div className="flex flex-1 flex-col items-center justify-between gap-[3px] pointer-coarse:gap-[8px]">
        {CHARACTER_SLOTS.map((entry) => slotTile(entry, "rail"))}
        <span aria-hidden className="bg-input h-px w-[40px] shrink-0" />
        {itemEntries.map((entry) => slotTile(entry, "rail"))}
      </div>
    );
  }
  const pouch = (
    <section aria-label="Battle pouch" className="flex flex-col gap-[6px]">
      <h3 className="text-foreground text-scaled-13/16 font-bold">Battle pouch</h3>
      <div className="grid grid-cols-[repeat(6,minmax(0,56px))] justify-between gap-x-[6px]">
        {itemEntries.map((entry) => slotTile(entry, "pouch"))}
      </div>
    </section>
  );
  if (layout === "pouch") return pouch;
  const isDoll = layout === "doll";
  // Beside the slots Look has a wider figure, so its slots take three columns.
  const isLookBoard = layout === "board" && !!look;
  const isTightable = layout === "board" && !look;
  return (
    <div className="@container/figure flex flex-col gap-[12px]">
      <div
        className={cn(
          "grid",
          isDoll && "min-h-[338px] grid-cols-[48px_minmax(0,1fr)_48px]",
          // The figure's hair reaches a little over its place.
          layout === "board" && "pt-[4px]",
          layout === "board" &&
            (isLookBoard
              ? "grid-cols-[minmax(0,1fr)_minmax(0,182px)] gap-x-[10px]"
              : "grid-cols-[56px_minmax(0,1fr)] gap-x-[8px]"),
        )}
      >
        {layout !== "strip" && (
          <div
            className={cn(
              "flex min-w-0 flex-col items-center justify-center",
              isDoll && "col-start-2 row-start-1",
            )}
          >
            {character}
          </div>
        )}
        <div
          className={cn(
            // Above the figure, whose canvas is wider than its place.
            "z-10",
            layout === "strip" ? "gap-y-[6px]" : "gap-y-[8px]",
            isDoll
              ? "contents"
              : isLookBoard
                ? "grid grid-cols-[repeat(3,minmax(0,54px))] justify-between"
                : layout === "strip"
                  ? // Twenty parts: five slots over four, both rows from edge to edge.
                    "grid grid-cols-[repeat(20,minmax(0,1fr))] gap-x-[8px]"
                  : cn(
                      "grid grid-cols-[repeat(5,minmax(0,56px))] justify-between gap-x-[4px]",
                      TIGHT_BOARD.grid,
                    ),
          )}
        >
          <div
            className={
              isDoll
                ? "z-10 col-start-1 row-start-1 flex flex-col justify-between"
                : "contents"
            }
          >
            {ARMOR_SLOTS.map((entry) =>
              labelled(
                entry,
                layout === "strip"
                  ? "col-span-4"
                  : isTightable
                    ? TIGHT_BOARD.armor
                    : undefined,
              ),
            )}
          </div>
          <div
            className={
              isDoll
                ? "z-10 col-start-3 row-start-1 flex flex-col justify-between"
                : "contents"
            }
          >
            {HAND_SLOTS.map((entry) =>
              labelled(
                entry,
                layout === "strip"
                  ? "col-span-5"
                  : isTightable
                    ? TIGHT_BOARD.hand
                    : undefined,
              ),
            )}
          </div>
        </div>
      </div>
      {look ? look.below : layout !== "strip" && hasPouch && pouch}
    </div>
  );
}

/** Art, hotkey, stack size, level, wear and warnings of an equipped item. */
function EquippedTileContent({
  userItem,
  hotkey,
  warning,
  size,
  isAccessory,
}: {
  userItem: UserItemWithRelations;
  hotkey: string | undefined;
  warning: string | undefined;
  size: TileSize;
  /** Worn in the accessory place, which a small ring marks among the pouch's items. */
  isAccessory: boolean;
}) {
  const { item } = userItem;
  const look = applyActiveVariant(userItem as UserItemWithVariants);
  // Battles wear stacks down too.
  const durability =
    item.maxDurability > 0
      ? Math.round((userItem.durability / item.maxDurability) * 100)
      : null;
  const isWorn = durability !== null && durability < 50;
  // The rail's tiles have room for smaller marks and no level.
  const isTiny = size === "rail";
  return (
    <ItemArt
      image={look.image}
      alt={look.name}
      rarity={item.rarity}
      className="h-full w-full rounded-[inherit]"
    >
      {hotkey && (
        <kbd
          className={cn(
            "bg-card text-foreground text-scaled-11 pointer-events-none absolute top-[3px] left-[3px] z-20 flex h-[16px] min-w-[16px] items-center justify-center rounded-[5px] px-[4px] font-sans leading-none font-bold shadow-sm not-any-pointer-fine:hidden",
            isTiny &&
              "text-scaled-10 top-[2px] left-[2px] h-[14px] min-w-[14px] px-[3px]",
          )}
        >
          {hotkey.toUpperCase()}
        </kbd>
      )}
      {size !== "pouch" && !isTiny && showsItemLevelBadge(item) && (
        <span className={cn(ART_LABEL, "bottom-[6px] left-[5px]")}>
          Lv {userItem.level}
        </span>
      )}
      {isAccessory && !(isTiny && userItem.quantity > 1) && (
        // The corner the pouch leaves free, as it shows no level. The rail's tiles have no
        // room for it beside a stack size.
        <span
          data-accessory-mark
          className="absolute bottom-[6px] left-[4px] z-10 flex h-[14px] w-[14px] items-center justify-center rounded-full bg-black/60"
        >
          <SlotOutline
            slot={userItem.equipped}
            isAccessory
            className="h-[10px] w-[10px] fill-white/90"
          />
        </span>
      )}
      {userItem.quantity > 1 && (
        <span className={cn(ART_LABEL, "right-[5px] bottom-[6px]")}>
          {userItem.quantity}
        </span>
      )}
      {durability !== null && durability < 100 && (
        <span className="absolute inset-x-0 bottom-0 z-10 h-[4px] bg-black/65">
          <span
            data-durability
            className={cn(
              "block h-full",
              durability < 25
                ? "bg-red-500"
                : isWorn
                  ? "bg-orange-400"
                  : "bg-green-500",
            )}
            style={{ width: `${durability}%` }}
          />
        </span>
      )}
      {warning ? (
        <span
          className={cn(CORNER_MARK, "bg-red-600", isTiny && TINY_MARK)}
          title={warning}
        >
          <AlertTriangle className="h-[9px] w-[9px]" aria-label={warning} />
        </span>
      ) : (
        isWorn && (
          <span
            className={cn(CORNER_MARK, "bg-orange-700", isTiny && TINY_MARK)}
            title={`Durability ${durability}%: repair soon`}
          >
            !
          </span>
        )
      )}
    </ItemArt>
  );
}

/** What a slot's badge says, for its accessible name: a battle warning or low wear. */
const slotNote = (userItem: UserItemWithRelations) => {
  const { maxDurability } = userItem.item;
  if (maxDurability <= 0) return "";
  const durability = Math.round((userItem.durability / maxDurability) * 100);
  return durability < 50 ? `durability ${durability}%` : "";
};

const slotEntry = (slot: ItemSlot, itemSlots: ItemSlotLayout): SlotEntry => ({
  slot,
  label: slotName(slot, itemSlots),
});

const characterEntry = (slot: ItemSlot): SlotEntry => ({
  slot,
  label: characterSlotName(slot),
});

/** Armor, top to bottom. */
const ARMOR_SLOTS = (["HEAD", "CHEST", "WAIST", "LEGS", "FEET"] as const).map(
  characterEntry,
);

/** Weapons, thrown item and keystone, top to bottom. */
const HAND_SLOTS = (["HAND_1", "HAND_2", "THROWN", "KEYSTONE"] as const).map(
  characterEntry,
);

/** The nine slots around the character, in reading order. */
export const CHARACTER_SLOTS: SlotEntry[] = [...ARMOR_SLOTS, ...HAND_SLOTS];

/** The accessory place, while there is one, then the battle pouch, as they are shown. */
const itemSlotEntries = (itemSlots: ItemSlotLayout): SlotEntry[] => {
  const { accessorySlot, pouchSlots } = itemSlots;
  return [...(accessorySlot ? [accessorySlot] : []), ...pouchSlots].map((slot) =>
    slotEntry(slot, itemSlots),
  );
};

/** Every slot with its label, in reading order: armor, hands, accessory, then the pouch. */
export const equipmentLayout = (itemSlots: ItemSlotLayout): SlotEntry[] => [
  ...CHARACTER_SLOTS,
  ...itemSlotEntries(itemSlots),
];

/** Every slot's button: the picture or outline fills it, rings mark it. */
const SLOT_TILE =
  "relative flex shrink-0 cursor-pointer items-center justify-center rounded-[12px] outline-none ring-offset-card transition hover:-translate-y-px focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2";

/** The word across a slot's foot in Look mode: what the character shows there. */
const LOOK_BAND =
  "absolute inset-x-0 bottom-0 z-10 bg-black/80 text-center text-scaled-11 leading-scaled-15 font-semibold text-white";

/**
 * "Accessory" in a pouch tile: set a little closer, and where large text leaves it no room
 * it wraps out of its one line, so the outline stands alone instead of a cut word.
 */
const LONG_NAME =
  "flex h-[calc(11px*var(--font-scale,1))] flex-wrap content-start justify-center overflow-hidden tracking-[-0.6px] before:h-full before:w-0 before:content-['']";

const EMPTY_TILE = "bg-foreground/[0.08] hover:bg-foreground/[0.13]";

const CHOSEN_RING = "ring-2 ring-ring ring-offset-2";

/** Slots an item can go in, while it is dragged, opened or under the pointer. */
const FIT_RING = "ring-[3px] ring-green-600 ring-offset-1 dark:ring-green-400";

/** The fitting slot a drop would fill now: larger, in a wider glowing ring. */
const DROP_RING =
  "z-20 scale-[1.12] ring-[4px] shadow-[0_0_14px_7px_color-mix(in_srgb,var(--color-green-500)_55%,transparent)] motion-reduce:transition-none";

/** Fitting slots beside the one the open card's button, or a drop, fills. */
const OTHER_FIT_RING = "ring-2 ring-green-600/60 dark:ring-green-400/60";

/** A round mark in the top right corner: a battle warning or low wear. */
const CORNER_MARK =
  "absolute top-[3px] right-[3px] z-20 flex h-[16px] w-[16px] items-center justify-center rounded-full font-extrabold text-scaled-11 text-white leading-none ring-[1.5px] ring-card";

const TINY_MARK = "top-[2px] right-[2px] h-[13px] w-[13px] text-scaled-10";

const TILE_SIZE: Record<TileSize, string> = {
  doll: "h-[48px] w-[48px]",
  board: "aspect-square w-full",
  strip: "h-[44px] w-full",
  pouch: "aspect-square w-full",
  rail: "h-[36px] w-[36px] rounded-[9px] pointer-coarse:h-[44px] pointer-coarse:w-[44px]",
};

/**
 * Where the text is large for the board, its four hand slots share the whole row, so their
 * longer names have room; the slots keep their size.
 */
const TIGHT_BOARD = {
  grid: "@max-[23rem]/figure:grid-cols-[repeat(20,minmax(0,1fr))]",
  armor: "@max-[23rem]/figure:col-span-4",
  hand: "@max-[23rem]/figure:col-span-5 @max-[23rem]/figure:[&_button]:w-4/5",
};

type TileSize = FigureLayout;

/** How the figure lays out its slots; see `EquipmentFigure`. */
export type FigureLayout = "doll" | "board" | "strip" | "pouch" | "rail";

type SlotEntry = { slot: ItemSlot; label: string };

interface EquipmentFigureProps {
  layout?: FigureLayout;
  /** Carried items; the figure shows those equipped. */
  userItems: UserItemWithRelations[];
  /**
   * Look mode: the slots that take a cosmetic, the cosmetic shown in a slot, and what sits
   * under the doll in place of the battle pouch.
   */
  look?: {
    slots: ItemSlot[];
    cosmeticFor: (
      slot: ItemSlot,
    ) => { name: string; image: string | null; rarity: ItemRarity } | undefined;
    /** Until the wardrobe is there, a slot says neither cosmetic nor gear. */
    isLoaded: boolean;
    below: React.ReactNode;
    /** Wraps a slot that takes a look, e.g. in a context menu. */
    wrap?: (slot: ItemSlot, tile: React.ReactNode) => React.ReactNode;
  };
  /** Slot whose picker is open. */
  activeSlot: ItemSlot | undefined;
  /** While an item is dragged: the slots it can be dropped on. */
  dropTargets: ItemSlot[] | undefined;
  /** Slots the opened item can go in, lit without dimming the rest. */
  fitSlots?: ItemSlot[];
  /** Of those, the one the open card's main button fills. */
  targetSlot?: ItemSlot;
  /** Why an equipped item does not work in battle, if it does not. */
  masteryWarning: (userItem: UserItemWithRelations) => string | undefined;
  /** Battle keys by item id, shown on devices with a keyboard. */
  hotkeys?: Record<string, string>;
  onSlotClick: (slot: ItemSlot) => void;
  onDropItem: (userItemId: string, slot: ItemSlot) => void;
  /** Called with the worn item a drag starts on, and with null when it ends. */
  onDragItem?: (userItem: UserItemWithRelations | null) => void;
  /** Wraps each tile, e.g. in a context menu. */
  wrapTile?: (
    slot: ItemSlot,
    userItem: UserItemWithRelations | undefined,
    tile: React.ReactNode,
  ) => React.ReactNode;
  /** The live character, between or beside the slots. */
  character?: React.ReactNode;
  /** Whether doll and board have the battle pouch below them. */
  hasPouch?: boolean;
}
