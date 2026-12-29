"use client";

import type { LucideIcon } from "lucide-react";
import {
  Check,
  ChevronUp,
  CopyCheck,
  Search,
  SlidersHorizontal,
  X,
} from "lucide-react";
import type React from "react";
import { useCallback, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { Button } from "@/components/ui/button";
import { useEscapeKey } from "@/hooks/useEscapeKey";
import { isOverlayOpen, isTyping } from "@/layout/items/ItemShortcuts";
import { cn } from "@/libs/shadui";

/**
 * The head of a list of items: its title, the bags as words and the tools (Search, Filter,
 * Select). Wide, the tools stand beside the title; in a narrow container they share the
 * bags' row, or the title's when there are no bags. Search opens a field below that stays
 * while it holds text.
 */
export function BagHeader({
  title,
  bags,
  query,
  onQueryChange,
  onSearch,
  onSearchEnd,
  searchLabel,
  filterCount,
  onFilter,
  select,
}: {
  title?: React.ReactNode;
  bags?: React.ReactNode;
  query: string;
  onQueryChange: (query: string) => void;
  /** The search field opens. */
  onSearch?: () => void;
  /** The search field has closed. */
  onSearchEnd?: () => void;
  searchLabel: string;
  /** How many filters are on, shown on the Filter tool. */
  filterCount: number;
  onFilter: () => void;
  /** The Select tool, where the list's stacks can be selected. */
  select?: SelectTool;
}) {
  const [isOpened, setIsOpened] = useState(false);
  const isSearching = isOpened || !!query;
  const searchToolRef = useRef<HTMLButtonElement>(null);
  const closeSearch = () => {
    // The field leaves with the focus in it, which goes to its tool.
    if (fieldRef.current?.parentElement?.contains(document.activeElement))
      searchToolRef.current?.focus({ preventScroll: true });
    // At once, so that what follows measures the tools without the field.
    flushSync(() => {
      onQueryChange("");
      setIsOpened(false);
    });
    onSearchEnd?.();
  };
  const fieldRef = useRef<HTMLInputElement>(null);
  const attachField = useCallback((field: HTMLInputElement | null) => {
    fieldRef.current = field;
    focusOnMount(field);
  }, []);
  useEscapeKey(() => {
    // Elsewhere on the page an open card or list closes first.
    const isOwn = document.activeElement === fieldRef.current;
    const isTaken =
      isTyping() || isOverlayOpen() || !!document.querySelector("[data-items-panel]");
    if (!isOwn && isTaken) return false;
    closeSearch();
    return true;
  }, isSearching);
  return (
    <div className="flex min-w-0 shrink-0 flex-col gap-[6px]">
      <div className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-[4px] gap-y-[4px]">
        {title && (
          <div className={cn("min-w-0", bags && "col-span-2 @min-[600px]:col-span-1")}>
            {title}
          </div>
        )}
        {bags && (
          <div className="-ml-[8px] min-w-0 @min-[600px]:col-span-2 @min-[600px]:row-start-2">
            {bags}
          </div>
        )}
        <div
          className={cn(
            "-mr-[6px] flex justify-end @max-[340px]:-mr-[8px]",
            title && "@min-[600px]:col-start-2 @min-[600px]:row-start-1",
          )}
        >
          <ToolButton
            icon={Search}
            label="Search"
            isPressed={isSearching}
            data-search-tool
            ref={searchToolRef}
            onClick={() => {
              if (isSearching) return closeSearch();
              // The layout brings a focused field into view in the next frame, which ends a
              // smooth scroll in its dialog; so the field has the focus before one starts.
              flushSync(() => setIsOpened(true));
              onSearch?.();
            }}
          />
          <ToolButton
            icon={SlidersHorizontal}
            label="Filter"
            name={`Filter and sort${filterCount ? `, ${filterCount} on` : ""}`}
            count={filterCount}
            data-filter-tool
            aria-haspopup="dialog"
            onClick={onFilter}
          />
          {select && (
            <ToolButton
              icon={select.isSelecting ? Check : CopyCheck}
              label={select.isSelecting ? "Done" : "Select"}
              isFilled={select.isSelecting}
              data-select-tool
              onClick={select.onToggle}
            />
          )}
        </div>
      </div>
      {isSearching && (
        <div className="border-input bg-background text-muted-foreground focus-within:ring-ring flex h-[36px] items-center rounded-[10px] border pl-[10px] focus-within:ring-2 pointer-coarse:h-[44px]">
          <Search className="h-[16px] w-[16px] shrink-0" aria-hidden />
          <input
            type="search"
            // The field appears because Search was pressed, so typing starts at once.
            ref={attachField}
            aria-label={searchLabel}
            value={query}
            onChange={(event) => onQueryChange(event.target.value)}
            placeholder="Search by name"
            // The frame around it shows the focus, also where a layout outlines fields.
            className="text-foreground text-scaled-13 h-full min-w-0 flex-1 bg-transparent px-[8px] outline-none! pointer-coarse:text-[max(16px,calc(16px*var(--font-scale)))] [&::-webkit-search-cancel-button]:hidden"
          />
          <button
            type="button"
            aria-label="Close search"
            onClick={closeSearch}
            className="hover:text-foreground flex h-full w-[36px] shrink-0 cursor-pointer items-center justify-center pointer-coarse:w-[44px]"
          >
            <X className="h-[16px] w-[16px]" aria-hidden />
          </button>
        </div>
      )}
    </div>
  );
}

/** A panel's name with how full it is and, on phones, the way to it. */
export function PanelTitle({
  icon: Icon,
  title,
  fill,
  isOver = false,
  newCount = 0,
  isHeading = true,
  onGoTo,
}: {
  icon: LucideIcon;
  title: string;
  /** "115/240", or how many are owned. */
  fill?: string;
  isOver?: boolean;
  /** Stacks received since the last visit. */
  newCount?: number;
  /** Off where the same panel's own heading is on the page as well. */
  isHeading?: boolean;
  /** Scrolls to the panel's list; without it the title is only a heading. */
  onGoTo?: () => void;
}) {
  const Title = isHeading ? "h2" : "span";
  const content = (
    <>
      <Icon
        className={cn(
          "h-[18px] w-[18px] shrink-0",
          newCount > 0 && "@max-[20rem]:hidden",
        )}
        aria-hidden
      />
      <Title className="text-scaled-15/20 min-w-0 truncate font-bold">{title}</Title>
      {fill && (
        <span
          className={cn(
            "text-scaled-12 shrink-0 tabular-nums",
            isOver
              ? "text-destructive font-bold dark:text-red-400"
              : "text-muted-foreground",
          )}
        >
          {fill}
        </span>
      )}
      {newCount > 0 && (
        <span className="text-scaled-11 leading-scaled-19 shrink-0 rounded-[6px] bg-orange-700 px-[6px] font-bold text-white">
          {newCount}{" "}
          <span className="in-data-[game-layout=sector]:@max-[23rem]:sr-only @max-[21rem]:sr-only">
            new
          </span>
        </span>
      )}
    </>
  );
  if (!onGoTo)
    return (
      <div className="text-foreground flex min-h-[40px] min-w-0 flex-wrap items-center gap-x-[8px]">
        {content}
      </div>
    );
  return (
    // The heading stays a heading; the button beside it covers the whole line. How full the
    // panel is always shows whole: on a narrow line the word "new" makes way for it, then
    // the icon and some of the arrow.
    <div className="text-foreground @container relative -my-[6px] flex h-[44px] min-w-0 items-center gap-[8px]">
      {content}
      <button
        type="button"
        aria-label={`Go to the ${title.toLowerCase()}`}
        onClick={onGoTo}
        className="focus-visible:after:ring-ring ml-auto flex shrink-0 cursor-pointer outline-none after:absolute after:-inset-x-[4px] after:inset-y-0 after:rounded-[12px] focus-visible:after:ring-2"
      >
        <span
          className={cn(
            "border-input flex h-[32px] w-[36px] items-center justify-center rounded-[12px] border",
            newCount > 0 && "@max-[20rem]:w-[30px]",
          )}
        >
          <ChevronUp className="h-[18px] w-[18px]" aria-hidden />
        </span>
      </button>
    </div>
  );
}

/** The filters that are on, each with its count where known, and a way to take it off. */
export function FilterChips({
  chips,
  onClear,
  onTaken,
}: {
  chips: { key: string; label: string; count?: number; onRemove: () => void }[];
  onClear: () => void;
  /** A filter was taken off here, whose button leaves with the focus. */
  onTaken: () => void;
}) {
  if (chips.length === 0) return null;
  return (
    <fieldset
      aria-label="Filters on"
      className="text-foreground flex shrink-0 flex-wrap items-center gap-x-[6px]"
    >
      {chips.map((chip) => (
        <button
          key={chip.key}
          type="button"
          aria-label={`Remove filter ${chip.label}`}
          onClick={() => {
            chip.onRemove();
            onTaken();
          }}
          className="group focus-visible:ring-ring flex cursor-pointer items-center rounded-full outline-none focus-visible:ring-2 pointer-coarse:h-[44px]"
        >
          <span className="bg-muted group-hover:bg-muted/70 text-scaled-13 flex h-[30px] items-center gap-[6px] rounded-full pr-[10px] pl-[13px] font-bold">
            {chip.label}
            {chip.count !== undefined && (
              <span className="text-muted-foreground text-scaled-12 font-medium tabular-nums">
                {chip.count}
              </span>
            )}
            <X className="h-[14px] w-[14px]" aria-hidden />
          </span>
        </button>
      ))}
      <button
        type="button"
        aria-label="Clear filters"
        onClick={() => {
          onClear();
          onTaken();
        }}
        className="focus-visible:ring-ring text-scaled-13 h-[30px] cursor-pointer rounded-[8px] px-[8px] font-bold outline-none hover:underline focus-visible:ring-2 pointer-coarse:h-[44px]"
      >
        Clear
      </button>
    </fieldset>
  );
}

/** One tool: its icon over its word, without a box until it is switched on. */
function ToolButton({
  icon: Icon,
  label,
  name = label,
  count = 0,
  isPressed,
  isFilled = false,
  ...props
}: {
  icon: LucideIcon;
  label: string;
  /** The accessible name, where it says more than the word. */
  name?: string;
  count?: number;
  isPressed?: boolean;
  isFilled?: boolean;
} & Pick<React.ComponentProps<typeof Button>, "ref" | "onClick" | "aria-haspopup"> & {
    "data-search-tool"?: boolean;
    "data-filter-tool"?: boolean;
    "data-select-tool"?: boolean;
  }) {
  return (
    <Button
      type="button"
      variant={isFilled ? "default" : "ghost"}
      aria-label={name}
      aria-pressed={isPressed}
      className={cn(
        "text-scaled-11/11 relative h-[44px] min-w-[44px] shrink-0 flex-col gap-[4px] rounded-[12px] px-[2px] py-0 font-bold",
        !isFilled && "text-foreground",
        isPressed && "bg-muted",
      )}
      {...props}
    >
      <Icon className="h-[18px] w-[18px]" aria-hidden />
      <span aria-hidden>{label}</span>
      {count > 0 && (
        <span
          aria-hidden
          className="bg-primary text-primary-foreground dark:ring-ring text-scaled-11 leading-scaled-16 absolute top-0 right-[3px] min-w-[16px] rounded-full px-[4px] text-center tabular-nums dark:ring-1"
        >
          {count}
        </span>
      )}
    </Button>
  );
}

const focusOnMount = (input: HTMLInputElement | null) => input?.focus();

/** The Select tool of a list, called Done while stacks are being selected. */
export type SelectTool = {
  isSelecting: boolean;
  onToggle: () => void;
};
