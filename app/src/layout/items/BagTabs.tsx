"use client";

import { useEffect, useEffectEvent } from "react";
import { ScrollStrip } from "@/layout/items/ScrollStrip";
import { cn } from "@/libs/shadui";
import { safeLocalStorageGetItem, safeLocalStorageSetItem } from "@/utils/storage";

/**
 * The inventory's bags as words over how full they are, in a row that scrolls; the chosen
 * bag is remembered.
 */
export function BagTabs({
  bags,
  active,
  onChange,
  storageKey = BAG_STORAGE_KEY,
  noun = "bag",
}: BagTabsProps) {
  // Restore after mount or an inventory switch, preserving the server's first tab during hydration.
  // With no bag remembered, an empty first bag gives way to a card collection that has cards.
  const restore = useEffectEvent(() => {
    const stored =
      safeLocalStorageGetItem(storageKey) ??
      (bags.find((bag) => bag.value === active)?.count === 0 &&
      bags.find((bag) => bag.value === "cards")?.count
        ? "cards"
        : null);
    if (stored && stored !== active && bags.some((bag) => bag.value === stored)) {
      onChange(stored);
    }
  });
  useEffect(() => {
    restore();
  }, [storageKey]);

  // Empty bags stay out of the row unless open or over their limit.
  const shown = bags.filter(
    (bag) => bag.value === "all" || bag.count > 0 || bag.value === active || bag.over,
  );
  const hasCards = shown.some((bag) => bag.value === "cards");

  return (
    <fieldset aria-label={noun === "bag" ? "Bags" : "Storage"} className="min-w-0">
      <ScrollStrip active={active} noun={noun === "bag" ? "bags" : "storage"}>
        {shown.map((bag) => {
          // Everything together has no limit of its own; the panel's title has the total.
          const holds = bag.only ?? bag.value;
          const max = holds === "all" ? undefined : bag.max;
          const isActive = bag.value === active;
          return (
            <button
              key={bag.value}
              type="button"
              aria-pressed={isActive}
              aria-label={`${bagButtonLabel(holds, hasCards, noun)}, ${max ? `${bag.count} of ${max}` : bag.count}${bag.over ? ", over the limit" : ""}`}
              data-over={bag.over ? "true" : undefined}
              onClick={() => {
                safeLocalStorageSetItem(storageKey, bag.value);
                onChange(bag.value);
              }}
              className={cn(
                "text-muted-foreground hover:text-foreground focus-visible:ring-ring relative flex h-[44px] min-w-[44px] shrink-0 cursor-pointer flex-col justify-center gap-[1px] rounded-[8px] px-[7px] pb-[3px] text-left whitespace-nowrap outline-none focus-visible:ring-2 focus-visible:ring-inset",
                isActive &&
                  "text-foreground after:absolute after:inset-x-[7px] after:bottom-0 after:h-[3px] after:rounded-full after:bg-current",
              )}
            >
              <span
                className={cn(
                  "text-scaled-13/15",
                  isActive ? "font-bold" : "font-semibold",
                )}
              >
                {bagWord(holds, hasCards, noun)}
              </span>
              <span
                className={cn(
                  "text-scaled-11/13 tabular-nums",
                  max && bag.count >= max && "text-warning font-bold",
                  bag.over && "text-destructive dark:text-red-400",
                )}
              >
                {max
                  ? `${bag.count}/${max}`
                  : `${bag.count} ${bag.count === 1 ? "item" : "items"}`}
              </span>
            </button>
          );
        })}
      </ScrollStrip>
    </fieldset>
  );
}

/** Storage key for the remembered inventory bag. */
const BAG_STORAGE_KEY = "backpackSelection";

const BAG_LABELS: Record<string, string> = {
  all: "All",
  normal: "Gear",
  event: "Event",
  materials: "Materials",
  cooking: "Cooking",
  cards: "Cards",
};

/** A bag as its button shows it. With the card collection beside it, "all" is the rest. */
const bagWord = (bag: string, hasCards: boolean, noun: "bag" | "storage") => {
  if (noun === "storage" && bag === "normal") return "Main";
  if (bag === "all" && noun === "bag") return hasCards ? "Item bags" : "All bags";
  return BAG_LABELS[bag] ?? bag;
};

/** A bag's full name, set apart from the item types below it (the Materials type). */
const bagButtonLabel = (bag: string, hasCards: boolean, noun: "bag" | "storage") => {
  if (bag === "cards") return "Card collection";
  const word = bagWord(bag, hasCards, noun);
  return bag === "all" && noun === "bag" ? word : `${word} ${noun}`;
};

interface BagTabsProps {
  /**
   * `over` marks a bag holding more than its limit. `only` names the one bag that holds
   * everything "all" lists, whose name and limit then stand on that button.
   */
  bags: {
    value: string;
    count: number;
    max?: number;
    over?: boolean;
    only?: string;
  }[];
  active: string;
  onChange: (bag: string) => void;
  /** Where the chosen bag is remembered; home storage keeps its own. */
  storageKey?: string;
  /** What each bucket is called in its button's name: carried bags or home storage. */
  noun?: "bag" | "storage";
}
