"use client";

import { Check, Star } from "lucide-react";
import type React from "react";
import { useId, useSyncExternalStore } from "react";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import type { ItemRarity } from "@/drizzle/constants";
import type { UserItemWithRelations, UserItemWithVariants } from "@/drizzle/schema";
import { useItemDrag } from "@/hooks/useItemDrag";
import ContentImage from "@/layout/ContentImage";
import DurabilityBar from "@/layout/DurabilityBar";
import { applyActiveVariant, showsItemLevelBadge } from "@/libs/item";
import { itemKindWord } from "@/libs/itemStats";
import { isKessenGood, shortBlockReason } from "@/libs/kessen/cardSale";
import { isKessenPackId } from "@/libs/kessen/packs";
import { cn } from "@/libs/shadui";
import { capitalizeFirstLetter } from "@/utils/string";

/**
 * One backpack item as a tile in its rarity's soft colour: the whole picture under a thin
 * rarity edge, with its level, stack size and a short tag on it, and its name and slot
 * below. Wear shows as a strip along the art's bottom edge once the item has lost
 * durability. The tile is a toggle: it stays pressed, on the theme's main colour, while its
 * item's card is open.
 */
export function ItemCard({
  userItem,
  isSelected,
  onSelect,
  onDragStart,
  onDragEnd,
  isTicked,
  blockReason,
  notice,
  isHighlighted = false,
  tag,
  tooltip,
  tooltipBoundary,
  onHoverChange,
  onFavorite,
  isFavoritePending = false,
}: ItemCardProps) {
  const { item } = userItem;
  const isDragged = useItemDrag((drag) => drag.sourceId === userItem.id);
  const look = applyActiveVariant(userItem as UserItemWithVariants);
  const isWorn =
    item.maxDurability > 0 &&
    !isKessenGood(item) &&
    userItem.durability < item.maxDurability;
  const isCard = item.itemType === "CARD";
  const isPack = isKessenPackId(item.id);
  const marker = cardMarker(userItem);
  const where = isCard
    ? cardKindLabel(userItem)
    : isPack
      ? "Card pack"
      : tilePlace(userItem);
  const level = showsItemLevelBadge(item) ? userItem.level : undefined;
  // A ticked stack that can no longer be sold can still be unticked.
  const isBlocked = !!blockReason && !isTicked;
  const card = (
    <button
      type="button"
      data-item-name={item.name}
      data-item-id={item.id}
      data-user-item-id={userItem.id}
      aria-pressed={isTicked ?? isSelected}
      disabled={isBlocked}
      title={blockReason ? `${item.name} ${blockReason}` : undefined}
      draggable={!!onDragStart}
      onDragStart={
        onDragStart
          ? (event) => {
              event.dataTransfer.setData(USER_ITEM_DRAG_TYPE, userItem.id);
              event.dataTransfer.effectAllowed = "move";
              onDragStart(userItem);
            }
          : undefined
      }
      onDragEnd={onDragEnd}
      onClick={() => onSelect(userItem.id)}
      className={cn(
        tileClass(item.rarity, isSelected || isTicked),
        isSelected && PRESSED_TILE,
        isBlocked && "bg-muted/40 cursor-not-allowed hover:brightness-100",
        isHighlighted && "after:ring-success after:animate-pulse after:ring-[3px]",
        isDragged && DRAGGED_TILE,
      )}
    >
      <ItemArt
        image={look.image}
        alt={look.name}
        rarity={item.rarity}
        className={cn(
          TILE_ART,
          // Only the art fades, so the reason below stays readable.
          isBlocked && "opacity-40 grayscale",
          notice && "opacity-50",
        )}
      >
        {notice && (
          <span className="bg-destructive text-destructive-foreground text-scaled-10 absolute inset-x-0 top-1/2 z-20 mx-auto w-fit -translate-y-1/2 rounded-[6px] px-[6px] leading-4 font-bold">
            {notice}
          </span>
        )}
        {tag && (
          <span
            className={cn(
              "text-scaled-11 leading-scaled-16 absolute top-[5px] left-[5px] z-10 rounded-[6px] px-[5px] font-bold",
              // While selecting the star has the corner.
              isTicked !== undefined && userItem.isFavorite && "left-[31px]",
              tag === NEW_TAG
                ? "bg-orange-600 text-white"
                : "bg-amber-200 text-amber-950 dark:bg-amber-900 dark:text-amber-50",
            )}
          >
            {tag}
          </span>
        )}
        {isTicked !== undefined && !isBlocked && (
          // Select mode marks every tickable card with a circle, filled once ticked.
          <span
            className={cn(
              "absolute top-[5px] right-[5px] z-10 flex h-[22px] w-[22px] items-center justify-center rounded-full border-2",
              isTicked
                ? "border-card bg-primary text-primary-foreground"
                : "border-muted-foreground/70 bg-card/90 shadow-sm",
            )}
          >
            {isTicked && <Check className="h-[14px] w-[14px]" aria-hidden />}
          </span>
        )}
        {level !== undefined && (
          <span className={cn(ART_LABEL, "bottom-[7px] left-[6px]")}>Lv {level}</span>
        )}
        {userItem.quantity > 1 && (
          <span className={cn(ART_LABEL, "text-scaled-12 right-[6px] bottom-[7px]")}>
            ×{userItem.quantity}
          </span>
        )}
        {isWorn && (
          <span className="absolute inset-x-0 bottom-0 z-10 h-[4px] bg-black/50">
            <DurabilityBar
              currentDurability={userItem.durability}
              maxDurability={item.maxDurability}
              position="bottom"
              size="strip"
            />
          </span>
        )}
      </ItemArt>
      <span className={tileNameClass(look.name)}>{look.name}</span>
      <span
        className={cn(
          TILE_NOTE,
          "flex flex-wrap items-center gap-x-[4px] gap-y-[2px]",
          isSelected && "text-primary-foreground",
        )}
      >
        <span className="sr-only">
          {rarityLabel[item.rarity]}, {userItem.isFavorite ? "favorite, " : ""}
        </span>
        {isWorn && (
          <span className="sr-only">
            {Math.round((userItem.durability / item.maxDurability) * 100)}% durability,{" "}
          </span>
        )}
        {marker && (
          <span className="shrink-0 rounded-[4px] bg-red-950 px-[4px] font-bold tracking-wide text-red-50 uppercase dark:bg-red-900">
            {marker}
          </span>
        )}
        <span
          className={cn(
            "truncate",
            item.cardData?.kind === "LEADER" &&
              !blockReason &&
              "rounded-[4px] bg-amber-200 px-[4px] font-bold text-amber-950 dark:bg-amber-900 dark:text-amber-50",
          )}
        >
          {blockReason ? shortBlockReason(blockReason) : where}
        </span>
      </span>
    </button>
  );
  const hovered = (
    <ItemHoverSummary
      summary={tooltip}
      boundary={tooltipBoundary}
      onOpenChange={onHoverChange}
    >
      {card}
    </ItemHoverSummary>
  );
  const isFavorite = !!userItem.isFavorite;
  // The star sits on the art's top-right corner, beside the card rather than inside its
  // button. Outside select mode it toggles; hovering shows it on cards that are not starred.
  // The wrapper stays without a star, so starring never rebuilds the tile's button.
  const canToggle = !!onFavorite && isTicked === undefined;
  // While selecting, the tick has that corner and the star moves to the other one.
  const starClass = cn(
    FAVORITE_STAR,
    isTicked === undefined ? "right-[5px]" : "left-[5px]",
  );
  return (
    <div data-item-tile className="group/tile relative h-full">
      {hovered}
      {canToggle ? (
        <button
          type="button"
          aria-label={`${isFavorite ? "Remove" : "Add"} ${look.name} ${isFavorite ? "from" : "to"} favorites`}
          aria-pressed={isFavorite}
          disabled={isFavoritePending}
          onClick={onFavorite}
          className={cn(
            starClass,
            "cursor-pointer",
            !isFavorite &&
              "opacity-0 group-hover/tile:opacity-100 focus-visible:opacity-100 pointer-coarse:hidden",
          )}
        >
          <Star
            className={cn(
              "h-[14px] w-[14px]",
              isFavorite ? "fill-amber-400 text-amber-600" : "text-muted-foreground",
            )}
            aria-hidden
          />
        </button>
      ) : (
        isFavorite && (
          <span aria-hidden className={cn(starClass, "pointer-events-none")}>
            <Star className="h-[14px] w-[14px] fill-amber-400 text-amber-600" />
          </span>
        )
      )}
    </div>
  );
}

/**
 * An item's picture on its rarity texture: whole and centred whatever the box's shape, under
 * a thin edge in the rarity's colour and a shade at the foot for the labels there. The box
 * takes its size and corners from `className`; badges go in as children.
 */
export function ItemArt({
  image,
  alt,
  rarity,
  isShaded = true,
  edgeClass = rarityFrameClass[rarity],
  className,
  children,
}: {
  image: string | null | undefined;
  alt: string;
  rarity: ItemRarity;
  /** Without labels on the art the shade can stay off. */
  isShaded?: boolean;
  /** The edge's colour, where it marks something other than the rarity. */
  edgeClass?: string;
  className?: string;
  children?: React.ReactNode;
}) {
  return (
    <span className={cn("relative block shrink-0 overflow-hidden", className)}>
      {/* ContentImage fills its box with the texture first, however large the box, then the
          art. The art keeps its square shape at the box's full height; its sides fade into
          the texture where the box is wider. */}
      <span className="absolute inset-0 block [&_img]:rounded-none! [&>div:first-child]:max-h-none! [&>div:first-child]:max-w-none! [&>div:last-child]:right-auto! [&>div:last-child]:w-auto! [&>div:last-child]:rounded-none! [&>div:last-child]:[mask-image:linear-gradient(90deg,transparent,black_6%,black_94%,transparent)]">
        <ContentImage
          image={image}
          alt={alt}
          rarity={rarity}
          className="h-full max-h-none w-full max-w-none"
          hideBorder
        />
      </span>
      <span
        aria-hidden
        className={cn(
          "pointer-events-none absolute inset-0 z-[1] rounded-[inherit] border-2",
          edgeClass,
          isShaded && "bg-linear-to-b from-transparent from-50% to-black/65",
        )}
      />
      {children}
    </span>
  );
}

/**
 * The dark summary of an item, beside its tile, while the pointer rests on it with Shift
 * held; pressing Shift over the item opens it and letting go closes it. Plain hovering
 * still reports itself through `onOpenChange`, which lights up the item's slots. The
 * wrapper stays while summaries are switched off, so the tile's button is never rebuilt
 * and an opener keeps its focus target.
 */
export function ItemHoverSummary({
  summary,
  boundary,
  side = "bottom",
  onOpenChange,
  children,
}: {
  /** Build the summary only while this tooltip is open. */
  summary?: () => React.ReactNode;
  /** The element the summary stays inside. */
  boundary?: Element | null;
  side?: "bottom" | "right";
  /** Told when the summary opens or closes. */
  onOpenChange?: (isOpen: boolean) => void;
  children: React.ReactNode;
}) {
  const id = useId();
  const isOpen = useSyncExternalStore(
    subscribeSummary,
    () => !!summary && activeSummary === id && isShiftHeld,
    () => false,
  );
  // The pointer or focus decides which item is "under" the player; only that one may show
  // its summary, so leaving an item always lets its summary go.
  const enter = () => {
    setActiveSummary(id);
    onOpenChange?.(true);
  };
  const leave = () => {
    if (activeSummary === id) setActiveSummary(null);
    onOpenChange?.(false);
  };
  return (
    <Tooltip open={isOpen}>
      <TooltipTrigger
        asChild
        onPointerEnter={enter}
        onPointerLeave={leave}
        onFocus={enter}
        onBlur={leave}
      >
        {children}
      </TooltipTrigger>
      {isOpen && summary && (
        <TooltipContent
          side={side}
          align="start"
          collisionBoundary={boundary ?? undefined}
          collisionPadding={8}
          className={cn(
            "pointer-events-none z-40 rounded-[12px] border px-[14px] py-[12px] shadow-xl",
            DARK_SURFACE,
          )}
        >
          {summary()}
        </TooltipContent>
      )}
    </Tooltip>
  );
}

/** Track Shift even before the pointer or focus reaches an item. */
let activeSummary: string | null = null;
let isShiftHeld = false;
const summaryListeners = new Set<() => void>();
const notifySummaryListeners = () => {
  for (const listener of summaryListeners) listener();
};
const setActiveSummary = (id: string | null) => {
  if (activeSummary === id) return;
  activeSummary = id;
  if (isShiftHeld) notifySummaryListeners();
};
const setShift = (held: boolean) => {
  if (held === isShiftHeld) return;
  isShiftHeld = held;
  if (activeSummary) notifySummaryListeners();
};
const onShiftKey = (event: KeyboardEvent) => {
  if (event.key === "Shift") setShift(event.type === "keydown");
};
const onShiftReset = () => setShift(false);
const subscribeSummary = (listener: () => void) => {
  if (summaryListeners.size === 0) {
    window.addEventListener("keydown", onShiftKey);
    window.addEventListener("keyup", onShiftKey);
    window.addEventListener("blur", onShiftReset);
  }
  summaryListeners.add(listener);
  return () => {
    summaryListeners.delete(listener);
    if (summaryListeners.size > 0) return;
    window.removeEventListener("keydown", onShiftKey);
    window.removeEventListener("keyup", onShiftKey);
    window.removeEventListener("blur", onShiftReset);
    isShiftHeld = false;
  };
};

/**
 * The dark surface of hover summaries: the theme's primary colour darkened, with light
 * text, so every styling keeps a warm or cool tone of its own. Browsers without color-mix
 * show the first colour alone.
 */
export const DARK_SURFACE =
  "border-white/10 bg-[color-mix(in_oklab,black_70%,hsl(var(--primary)))] text-[#f6ead6]";

/** The favorite star on a top corner of the art. */
const FAVORITE_STAR =
  "absolute top-[5px] z-20 flex h-[22px] w-[22px] items-center justify-center rounded-full bg-card/95 pointer-coarse:before:absolute pointer-coarse:before:-inset-[11px] pointer-coarse:before:content-['']";

/** Data-transfer type carrying a dragged user item's id. */
export const USER_ITEM_DRAG_TYPE = "application/x-tnr-user-item";

/** Player-facing rarity names shared by cards and inspectors. */
export const rarityLabel: Record<ItemRarity, string> = {
  COMMON: "Common",
  RARE: "Rare",
  EPIC: "Epic",
  LEGENDARY: "Legendary",
};

/** Rarity text colors shared by cards and inspectors. */
export const rarityTextClass: Record<ItemRarity, string> = {
  COMMON: "text-slate-600 dark:text-slate-300",
  RARE: "text-blue-700 dark:text-blue-300",
  EPIC: "text-violet-700 dark:text-violet-300",
  LEGENDARY: "text-amber-700 dark:text-amber-300",
};

/** "Hand", "Item", … for gear; the item type for everything else. */
export const slotLabel = (userItem: UserItemWithRelations) => {
  const value =
    userItem.item.slot === "NONE" ? userItem.item.itemType : userItem.item.slot;
  return capitalizeFirstLetter(value);
};

/** An item's kind after its rarity: "Dagger", "Meal", "Card pack", or a card's own kind. */
export const kindLabel = (userItem: Pick<UserItemWithRelations, "item">) =>
  userItem.item.itemType === "CARD"
    ? cardKindLabel(userItem)
    : itemKindWord({ ...userItem.item, isPack: isKessenPackId(userItem.item.id) });

/** "Unit", "Leader" or "Tactic" for a card; "Card" when its card data is missing. */
const cardKindLabel = (userItem: Pick<UserItemWithRelations, "item">) => {
  const kind = userItem.item.cardData?.kind;
  return kind ? capitalizeFirstLetter(kind) : "Card";
};

/** The star beside the name of a favorite in a list. */
export function FavoriteMark() {
  return (
    <Star
      role="img"
      aria-label="Favorite"
      className="h-[14px] w-[14px] shrink-0 fill-amber-400 text-amber-600"
    />
  );
}

/** The badge that sets Forbidden variants apart from their base cards. */
const cardMarker = (userItem: UserItemWithRelations) =>
  userItem.item.itemType === "CARD" && userItem.item.cardData?.variant === "FORBIDDEN"
    ? "Forbidden"
    : null;

/** The tag the backpack puts on stacks received since the last visit. */
export const NEW_TAG = "New";

/** Rarity frame colours around item art, in the backpack and on the equipment figure. */
export const rarityFrameClass: Record<ItemRarity, string> = {
  COMMON: "border-slate-400",
  RARE: "border-blue-500",
  EPIC: "border-violet-500",
  LEGENDARY: "border-amber-500",
};

/** A small mark in the rarity's colour, beside its name. */
export const rarityDotClass: Record<ItemRarity, string> = {
  COMMON: "bg-slate-400",
  RARE: "bg-blue-500",
  EPIC: "bg-violet-500",
  LEGENDARY: "bg-amber-500",
};

/** Rarity tints behind a picked rarity chip; light enough for text, dimmed in dark mode. */
export const rarityTintClass: Record<ItemRarity, string> = {
  COMMON: "bg-slate-200 dark:bg-slate-700/60",
  RARE: "bg-blue-100 dark:bg-blue-900/60",
  EPIC: "bg-violet-100 dark:bg-violet-900/60",
  LEGENDARY: "bg-amber-100 dark:bg-amber-900/60",
};

/**
 * Rarity surfaces of whole tiles, mixed into the theme's own card colour so names stay
 * readable in light and dark. Amber turns harsh on light cards, so there it only warms the
 * muted surface. The surface comes first: browsers without color-mix show it alone.
 */
const rarityTileClass: Record<ItemRarity, string> = {
  COMMON: "bg-[color-mix(in_srgb,hsl(var(--card))_80%,var(--color-slate-400))]",
  RARE: "bg-[color-mix(in_srgb,hsl(var(--card))_82%,var(--color-blue-500))]",
  EPIC: "bg-[color-mix(in_srgb,hsl(var(--card))_83%,var(--color-violet-500))]",
  LEGENDARY:
    "bg-[color-mix(in_srgb,hsl(var(--muted))_93%,var(--color-amber-500))] dark:bg-[color-mix(in_srgb,hsl(var(--card))_80%,var(--color-amber-500))]",
};

/**
 * A backpack or cosmetic tile's button. A chosen tile gets a strong outline drawn over its
 * edge, so it keeps the size of its neighbours.
 */
export const tileClass = (rarity: ItemRarity, isChosen = false) =>
  cn(
    "relative flex h-full w-full min-w-0 cursor-pointer flex-col overflow-hidden rounded-[12px] pb-[6px] text-left outline-none hover:brightness-95 dark:hover:brightness-110",
    "focus-visible:after:ring-ring after:pointer-events-none after:absolute after:inset-0 after:z-20 after:rounded-[inherit] after:ring-inset focus-visible:after:ring-2",
    rarityTileClass[rarity],
    isChosen && "after:ring-ring after:ring-[3px] focus-visible:after:ring-[3px]",
  );

/** The tile whose card is open: filled and lifted, where a ticked one is only outlined. */
const PRESSED_TILE =
  "bg-primary text-primary-foreground shadow-[0_3px_10px_rgb(0_0_0/0.4)] dark:bg-primary";

/** The place a dragged item came from: kept, faded, in a dashed outline. */
export const DRAGGED_TILE =
  "opacity-45 transition-opacity after:pointer-events-none after:absolute after:inset-0 after:z-20 after:rounded-[inherit] after:border-2 after:border-dashed after:border-foreground";

/** The art across a tile's top: a little wider than high, flatter still on phones. */
export const TILE_ART =
  "aspect-[5/4] w-full rounded-t-[12px] @min-[600px]:aspect-[8/7]";

/** A name whose longest word is too wide for a narrow tile is set a little smaller. */
export const tileNameClass = (name: string) =>
  cn(
    TILE_NAME,
    name.split(/[\s-]+/).some((word) => word.length > 10) &&
      "text-scaled-11/15 tracking-[-0.4px]",
  );

/**
 * A tile's name: at least two lines high, and a third where the name needs it. The line
 * below it stands at the tile's foot, so those lines align along a row.
 */
const TILE_NAME =
  "mr-[2px] ml-[6px] mt-[5px] line-clamp-3 min-h-[calc(30px*var(--font-scale))] shrink-0 font-semibold text-scaled-12/15 tracking-[-0.2px] break-words hyphens-auto";

/** The small line under a tile's name. */
export const TILE_NOTE =
  "mr-[2px] ml-[6px] mt-auto pt-[1px] min-w-0 text-scaled-11/14 text-card-foreground/75";

/** White text on the art's shaded foot: level or stack size. */
export const ART_LABEL =
  "absolute z-10 font-bold text-scaled-11 leading-none text-white tabular-nums [text-shadow:0_1px_2px_#000,0_0_3px_#000]";

/**
 * Where a tile's item goes: its slot, "Pouch" for gear carried in the battle pouch, and the
 * item type for consumables and everything without a slot.
 */
const tilePlace = (userItem: UserItemWithRelations) => {
  const { item } = userItem;
  if (item.slot !== "ITEM") return slotLabel(userItem);
  return showsItemLevelBadge(item) ? "Pouch" : capitalizeFirstLetter(item.itemType);
};

interface ItemCardProps {
  userItem: UserItemWithRelations;
  /** Its card is open. */
  isSelected: boolean;
  onSelect: (userItemId: string) => void;
  /** Makes the card a drag-to-equip source; the page passes it on devices with a mouse or trackpad. */
  onDragStart?: (userItem: UserItemWithRelations) => void;
  onDragEnd?: () => void;
  /** While selecting, whether the card is ticked; undefined outside select mode. */
  isTicked?: boolean;
  /** While selecting, why the card cannot be ticked. */
  blockReason?: string | null;
  /** A short note on the art, such as "Surplus" on a card stack. */
  tag?: string;
  /** Shown while the pointer rests on the card; needs a TooltipProvider around the list. */
  tooltip?: () => React.ReactNode;
  /** A short warning on the art, such as "No room" for a ticked stack that will stay. */
  notice?: string;
  /** Briefly marks a stack that just arrived, such as one moved from home. */
  isHighlighted?: boolean;
  /** The element the tooltip stays inside. */
  tooltipBoundary?: Element | null;
  /** Told when the hover summary opens or closes. */
  onHoverChange?: (isOpen: boolean) => void;
  /** Toggles the favorite star; without it a favorite shows a fixed star. */
  onFavorite?: () => void;
  /** The star is saving. */
  isFavoritePending?: boolean;
}
