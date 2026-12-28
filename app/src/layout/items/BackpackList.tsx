"use client";

import type React from "react";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { TooltipProvider } from "@/components/ui/tooltip";
import type { ItemRarity } from "@/drizzle/constants";
import type { UserItemWithRelations } from "@/drizzle/schema";
import { useLocalStorage } from "@/hooks/localstorage";
import { BagHeader, FilterChips, type SelectTool } from "@/layout/items/BagHeader";
import { THIN_SCROLL } from "@/layout/items/controls";
import { FilterWindow } from "@/layout/items/FilterWindow";
import { ItemCard, rarityLabel } from "@/layout/items/ItemCard";
import { ScrollStrip } from "@/layout/items/ScrollStrip";
import { FILTER_ICONS, SidebarButton } from "@/layout/items/SidebarButton";
import type { BackpackFilter, BackpackSort } from "@/libs/itemsPage";
import {
  BACKPACK_SORTS,
  backpackFilterChips,
  filterBackpack,
  hasRarity,
  rarityCounts,
  sortBackpack,
  toggleRarity,
} from "@/libs/itemsPage";
import { isKessenGood } from "@/libs/kessen/cardSale";
import { cn } from "@/libs/shadui";
import type { UserWithRelations } from "@/routers/profile";
import { canChangeContent, getContentRole } from "@/utils/permissions";

/**
 * One inventory as a panel: its title, bags and tools on top, then a strip of the item
 * types it holds beside (in narrow containers above) a grid of tiles. Sort and type are
 * remembered per player and per inventory; hidden items show only to content staff. In a
 * fixed-height panel the strip and the grid scroll on their own; in narrow containers
 * (`isStacked`) the page scrolls, and `pin` can hold the tools and types at its top.
 */
export function BackpackList({
  title,
  bag,
  items,
  userData,
  selectedId,
  onSelect,
  onDragItem,
  wrapCard,
  tagFor,
  tooltipFor,
  onHoverItem,
  tooltipBoundary,
  isNewItem,
  onFavorite,
  favoritePendingIds,
  selectTool,
  selection,
  bagNav,
  note,
  label = "Backpack items",
  scope = "bag",
  searchLabel = "Search items",
  highlightIds,
  isStacked = false,
  pin,
}: BackpackListProps) {
  const { query, setQuery, sort, setSort, storedType, setStoredType } =
    useBackpackFilters(userData.userId, scope);
  const [rarities, setRarities] = useState<ItemRarity[]>([]);
  const [isFilterOpen, setIsFilterOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const visible = visibleItems(items, userData);
  const kinds = backpackFilterChips(visible, isNewItem);
  // A bag of a single item type, such as the card collection, needs no type strip.
  const showKinds = kinds.length > 2;
  // A type remembered from another bag falls back to everything in this one.
  const kind = kinds.find((entry) => entry.value === storedType) ?? kinds[0];
  const type = kind?.value ?? "ALL";
  // Card names and type lines need wider tiles than gear.
  const isCardBag = visible.length > 0 && visible.every((ui) => isKessenGood(ui.item));
  const matching = filterBackpack(visible, { query, type }, isNewItem);
  const shown = sortBackpack(matching.filter(hasRarity(rarities)), sort);
  const counts = rarityCounts(matching);
  const { chips, clearFilters, onRarity } = activeFilters(
    kind,
    counts,
    rarities,
    setStoredType,
    setRarities,
  );
  // The opened item's tile stands out while the others step back.
  const hasOpened = !selection && shown.some((ui) => ui.id === selectedId);
  // Ticks by rarity cover what the panel shows, so selecting hears of each filter change.
  const shownKey = shown.map((ui) => ui.id).join();
  const onShown = selection?.onShown;
  useEffect(() => {
    onShown?.(shown.map((ui) => ui.id));
  }, [shownKey, onShown]);

  const scrollerRef = useListScroll(
    [bag, type, query, sort, ...rarities].join(),
    pin?.onNewList,
  );

  // A star moves its tile to its new place, or back when it is refused, and the scroll must
  // not follow. Elsewhere the browser keeps the items in place as the panel changes width.
  const listRef = useRef<HTMLUListElement>(null);
  const isStarSaving = !!favoritePendingIds?.length;
  useLayoutEffect(() => {
    const list = listRef.current;
    if (!list) return;
    // A refusal moves the tile as the last saving ends, so that is laid out before letting go.
    if (!isStarSaving) list.getBoundingClientRect();
    list.style.setProperty("overflow-anchor", isStarSaving ? "none" : "auto");
  }, [isStarSaving]);

  const header = (
    <BagHeader
      title={isStacked ? undefined : title}
      bags={bagNav}
      query={query}
      onQueryChange={setQuery}
      onSearch={pin?.onSearch}
      onSearchEnd={pin?.onSearchEnd}
      searchLabel={searchLabel}
      filterCount={chips.length}
      onFilter={() => setIsFilterOpen(true)}
      select={selectTool}
    />
  );
  const types = showKinds && (
    <nav aria-label="Item types" className="flex min-w-0 shrink-0">
      <ScrollStrip active={type} isUpright noun="item types" className="min-w-0 flex-1">
        {kinds.map((entry) => (
          <SidebarButton
            key={entry.value}
            icon={FILTER_ICONS[entry.value]}
            label={entry.value === "ALL" ? "All types" : entry.label}
            isAll={entry.value === "ALL"}
            count={entry.count}
            isPressed={entry.value === type}
            onClick={() => setStoredType(entry.value)}
          />
        ))}
      </ScrollStrip>
    </nav>
  );

  return (
    <div
      ref={rootRef}
      className="flex min-h-0 min-w-0 flex-1 flex-col gap-[8px] @min-[600px]:gap-[10px]"
    >
      {isStacked ? (
        <>
          {title}
          <div
            ref={pin?.ref}
            data-list-head
            className={cn(
              "flex min-w-0 shrink-0 flex-col gap-[4px]",
              // Right below the title, whose lower edge says when the tools pin.
              title && "-mt-[8px] pt-[8px]",
              pin && "pb-[8px]",
              pin?.isSticky && PINNABLE,
            )}
          >
            {header}
            {types}
          </div>
        </>
      ) : (
        header
      )}
      {note && <p className="text-muted-foreground text-scaled-12/16">{note}</p>}
      <div className="flex min-h-0 min-w-0 flex-1 flex-col gap-[8px] @min-[600px]:flex-row">
        {!isStacked && types}
        <div
          ref={scrollerRef}
          className={cn(
            // Positioned, so the screen-reader-only text inside the tiles stays inside this
            // scroller instead of stretching the panel or the page below it; isolated, so
            // tile badges stay under the page's fixed navigation.
            "relative isolate flex min-h-0 min-w-0 flex-1 flex-col gap-[8px] @min-[600px]:overflow-y-auto @min-[600px]:pr-[2px]",
            THIN_SCROLL,
          )}
        >
          <FilterChips
            chips={chips}
            onClear={clearFilters}
            onTaken={() => focusFilterTool(rootRef.current)}
          />
          <TooltipProvider disableHoverableContent>
            <ul
              ref={listRef}
              aria-label={label}
              className={cn(
                "grid gap-[8px]",
                // Tiles keep one size: three per row beside the character (the 76px
                // minimum shrinks to a third of a narrow panel, as wider scrollbars leave
                // less room), more when the panel is wider (the character folded to its
                // rail). The rem minimums leave two where large text would break names, and
                // never fewer; the wider one counts only above the default text size.
                isCardBag
                  ? "grid-cols-[repeat(auto-fill,minmax(120px,1fr))]"
                  : "grid-cols-[repeat(auto-fill,minmax(min(calc((100%_-_8px)/2),max(5.5rem,min(76px,calc((100%_-_16px)/3)),min(6.35rem,calc((var(--font-scale)_-_1)*999px)))),1fr))]",
              )}
            >
              {shown.map((userItem) => {
                if (selection) {
                  return (
                    <li key={userItem.id}>
                      <ItemCard
                        userItem={userItem}
                        isSelected={false}
                        onSelect={selection.onToggle}
                        isTicked={selection.ids.includes(userItem.id)}
                        blockReason={selection.blockReason(userItem)}
                        notice={selection.noticeFor?.(userItem)}
                        tag={tagFor?.(userItem)}
                      />
                    </li>
                  );
                }
                const card = (
                  <ItemCard
                    userItem={userItem}
                    isSelected={userItem.id === selectedId}
                    onSelect={onSelect}
                    onDragStart={onDragItem}
                    onDragEnd={onDragItem ? () => onDragItem(null) : undefined}
                    tag={tagFor?.(userItem)}
                    tooltip={tooltipFor ? () => tooltipFor(userItem) : undefined}
                    onHoverChange={
                      onHoverItem
                        ? (isOpen) => onHoverItem(isOpen ? userItem : null)
                        : undefined
                    }
                    tooltipBoundary={tooltipBoundary}
                    onFavorite={onFavorite ? () => onFavorite(userItem) : undefined}
                    isFavoritePending={favoritePendingIds?.includes(userItem.id)}
                    isHighlighted={highlightIds?.includes(userItem.id)}
                  />
                );
                return (
                  <li
                    key={userItem.id}
                    className={cn(
                      "transition-opacity",
                      hasOpened &&
                        userItem.id !== selectedId &&
                        "opacity-70 focus-within:opacity-100 hover:opacity-100",
                    )}
                  >
                    {wrapCard ? wrapCard(userItem, card) : card}
                  </li>
                );
              })}
            </ul>
          </TooltipProvider>
          {shown.length === 0 && (
            <p className="text-muted-foreground text-scaled-13/18 py-[24px] text-center">
              {visible.length === 0 ? "Nothing in here" : "No items match"}
            </p>
          )}
        </div>
      </div>
      {isFilterOpen && (
        <FilterWindow
          sorts={BACKPACK_SORTS}
          sort={sort}
          onSort={setSort}
          kinds={kinds.map((entry) => ({
            ...entry,
            label: entry.value === "ALL" ? "All types" : entry.label,
            icon: FILTER_ICONS[entry.value],
          }))}
          kind={type}
          onKind={setStoredType}
          rarities={counts}
          pickedRarities={rarities}
          onRarity={onRarity}
          onClear={clearFilters}
          shownCount={shown.length}
          onClose={() => setIsFilterOpen(false)}
          onCloseAutoFocus={(event) => returnToTool(event, rootRef.current)}
        />
      )}
    </div>
  );
}

/** Start a new list at the top while keeping the scroll position across item updates. */
export const useListScroll = (listKey: string, onNewList?: () => void) => {
  const lastListKey = useRef(listKey);
  const scrollerRef = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    if (lastListKey.current === listKey) return;
    lastListKey.current = listKey;
    if (scrollerRef.current) scrollerRef.current.scrollTop = 0;
    onNewList?.();
  }, [listKey, onNewList]);
  return scrollerRef;
};

/** The active type or cosmetic slot and rarities. Clearing them keeps search and sort. */
export const activeFilters = (
  kind: { value: string; label: string; count: number } | undefined,
  counts: ReturnType<typeof rarityCounts>,
  rarities: ItemRarity[],
  setKind: (value: "ALL") => void,
  setRarities: React.Dispatch<React.SetStateAction<ItemRarity[]>>,
) => {
  const clearKind = () => setKind("ALL");
  const clearFilters = () => {
    clearKind();
    setRarities([]);
  };
  const onRarity = (rarity: ItemRarity) =>
    setRarities((old) => toggleRarity(old, rarity));
  const chips = [];
  if (kind && kind.value !== "ALL")
    chips.push({
      key: kind.value,
      label: kind.label,
      count: kind.count,
      onRemove: clearKind,
    });
  for (const { rarity, count } of counts) {
    if (rarities.includes(rarity))
      chips.push({
        key: rarity,
        label: rarityLabel[rarity],
        count,
        onRemove: () => onRarity(rarity),
      });
  }
  return { chips, clearFilters, onRarity };
};

/**
 * Search text, sort order and item type of one inventory view. Sort and type are
 * remembered per player and inventory; a remembered type the list lacks reads as all.
 */
export const useBackpackFilters = (userId: string, scope = "bag") => {
  const keys = scope === "bag" ? userId : `${scope}:${userId}`;
  const [query, setQuery] = useState("");
  const [sort, setSort] = useLocalStorage<BackpackSort>(`items:sort:${keys}`, "rarity");
  const [storedType, setStoredType] = useLocalStorage<BackpackFilter["type"]>(
    `items:filter:${keys}`,
    "ALL",
  );
  return {
    query,
    setQuery,
    sort: knownSort(sort),
    setSort,
    storedType,
    setStoredType,
  };
};

/**
 * The tools while the page can hold them at its top; `usePinnedBlock` says where, right under
 * the block above them, and else far enough up to let them scroll away. Pinned, they are one
 * surface as wide as the page's frame, over the panel's own edges and closed behind Pixel's
 * translucent header, with a line below.
 */
const PINNABLE =
  "bg-card data-[pinned=true]:before:border-input data-[pinned=true]:before:bg-card data-[pinned=true]:after:bg-card sticky -top-[200vh] z-10 data-[pinned=true]:before:absolute data-[pinned=true]:before:-inset-x-[22px] data-[pinned=true]:before:inset-y-0 data-[pinned=true]:before:-z-10 data-[pinned=true]:before:border-b data-[pinned=true]:after:absolute data-[pinned=true]:after:-inset-x-[22px] data-[pinned=true]:after:bottom-full data-[pinned=true]:after:h-[max(0px,var(--items-top))]";

/** The filter window opens without a trigger of its own, so focus goes back to its tool. */
export const returnToTool = (event: Event, list: HTMLElement | null) => {
  event.preventDefault();
  list?.querySelector<HTMLElement>("[data-filter-tool]")?.focus();
};

/** For a filter taken off above the items, with the page standing still. */
export const focusFilterTool = (list: HTMLElement | null) =>
  list
    ?.querySelector<HTMLElement>("[data-filter-tool]")
    ?.focus({ preventScroll: true });

/** A remembered sort that no longer exists reads as rarity. */
const knownSort = (sort: BackpackSort): BackpackSort =>
  BACKPACK_SORTS.some((option) => option.value === sort) ? sort : "rarity";

/** Hidden items show to content staff only. */
const visibleItems = (
  items: UserItemWithRelations[],
  userData: BackpackListProps["userData"],
) =>
  canChangeContent(getContentRole(userData))
    ? items
    : items.filter((ui) => !ui.item.hidden);

interface BackpackListProps {
  /** The panel's title, beside the tools or, stacked, above them. */
  title?: React.ReactNode;
  /** In a narrow container: tools and item types in one block above the grid. */
  isStacked?: boolean;
  /** Stacked in a page that can pin that block at its top; see `usePinnedBlock`. */
  pin?: {
    ref: React.Ref<HTMLDivElement>;
    /** There is room to pin it. */
    isSticky: boolean;
    /** Another bag, filter, search or order changed the list. */
    onNewList: () => void;
    /** The search field opens. */
    onSearch: () => void;
    /** The search field has closed. */
    onSearchEnd: () => void;
  };
  /** The open bag or bucket. */
  bag?: string;
  items: UserItemWithRelations[];
  userData: Pick<NonNullable<UserWithRelations>, "userId" | "role" | "playsAsPlayer">;
  /** The stack whose card is open. */
  selectedId: string | undefined;
  /** A tile was clicked, the opened one included. */
  onSelect: (userItemId: string) => void;
  /** Called with the item a drag starts on, and with null when it ends. */
  onDragItem?: (userItem: UserItemWithRelations | null) => void;
  /** Wraps each card, e.g. in a context menu. */
  wrapCard?: (
    userItem: UserItemWithRelations,
    card: React.ReactNode,
  ) => React.ReactNode;
  /** A short note on a tile, such as the surplus a card stack holds. */
  tagFor?: (userItem: UserItemWithRelations) => string | undefined;
  /** Whether a stack arrived since the last visit, for the New filter. */
  isNewItem?: (userItem: UserItemWithRelations) => boolean;
  /** Stars or unstars a stack. */
  onFavorite?: (userItem: UserItemWithRelations) => void;
  /** The stacks whose stars are saving. */
  favoritePendingIds?: string[];
  /** The element hover summaries stay inside. */
  tooltipBoundary?: Element | null;
  /** A summary shown while the pointer rests on a card with Shift held. */
  tooltipFor?: (userItem: UserItemWithRelations) => React.ReactNode;
  /** The item under the pointer, or null once it leaves. */
  onHoverItem?: (userItem: UserItemWithRelations | null) => void;
  /** The bag or bucket switcher, under the title. */
  bagNav?: React.ReactNode;
  /** A note above the grid, such as stacks counted toward the bag but not listed. */
  note?: React.ReactNode;
  /** Starts and ends selecting, where the list's stacks can be selected. */
  selectTool?: SelectTool;
  /** The grid's accessible name. */
  label?: string;
  /** Which inventory the remembered sort and type belong to. */
  scope?: string;
  /** The search field's accessible name. */
  searchLabel?: string;
  /** Stacks to mark for a moment, such as those that just arrived. */
  highlightIds?: string[];
  /** Select mode: cards tick instead of opening, without menus or dragging. */
  selection?: {
    ids: string[];
    onToggle: (userItemId: string) => void;
    blockReason: (userItem: UserItemWithRelations) => string | null;
    /** Which stacks the filters and search show, in order, for ticking by rarity. */
    onShown?: (userItemIds: string[]) => void;
    /** A warning on a ticked stack, such as "No room" when it will stay. */
    noticeFor?: (userItem: UserItemWithRelations) => string | undefined;
  };
}
