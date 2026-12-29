"use client";

import type { LucideIcon } from "lucide-react";
import { X } from "lucide-react";
import { useId } from "react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from "@/components/ui/dialog";
import type { ItemRarity } from "@/drizzle/constants";
import { WINDOW, WINDOW_BODY, WINDOW_FOOT } from "@/layout/items/controls";
import {
  rarityFrameClass,
  rarityLabel,
  rarityTintClass,
} from "@/layout/items/ItemCard";
import { cn } from "@/libs/shadui";

/**
 * Sorting and filtering in one window: the order, one kind of item to show and any
 * rarities. Every choice acts on the list at once and the chosen kind clears itself again;
 * the foot says how many items are left. Lists that load page by page know no counts and
 * leave them out; a list with one order or one kind has no such group.
 */
export function FilterWindow<S extends string, K extends string>({
  sorts,
  sort,
  onSort,
  kinds,
  kind,
  onKind,
  rarities,
  pickedRarities,
  onRarity,
  onClear,
  shownCount,
  noun = "item",
  onClose,
  onCloseAutoFocus,
}: {
  sorts: { value: S; label: string }[];
  sort: S;
  onSort: (sort: S) => void;
  /** What the list can be narrowed to, everything first. */
  kinds: { value: K; label: string; icon: LucideIcon; count?: number }[];
  kind: K;
  onKind: (kind: K) => void;
  /** How many items of each rarity the chosen kind has. */
  rarities: { rarity: ItemRarity; count?: number }[];
  pickedRarities: ItemRarity[];
  onRarity: (rarity: ItemRarity) => void;
  onClear: () => void;
  shownCount?: number;
  noun?: string;
  onClose: () => void;
  onCloseAutoFocus?: (event: Event) => void;
}) {
  const id = useId();
  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent
        className={WINDOW}
        showCloseButton={false}
        onCloseAutoFocus={onCloseAutoFocus}
        // The window itself takes the focus, so no choice opens with a focus ring.
        onOpenAutoFocus={(event) => {
          event.preventDefault();
          (event.currentTarget as HTMLElement | null)?.focus();
        }}
      >
        <div className="flex h-[32px] shrink-0 items-center">
          <DialogTitle className="text-scaled-18/22 font-bold tracking-normal">
            Filter and sort
          </DialogTitle>
          <DialogClose asChild>
            <Button
              variant="ghost"
              size="icon"
              aria-label="Close"
              className="text-foreground -mr-[12px] ml-auto h-[44px] w-[44px] rounded-[12px]"
            >
              <X className="h-[20px] w-[20px]" aria-hidden />
            </Button>
          </DialogClose>
        </div>
        <DialogDescription className="sr-only">
          Choices change the list at once.
        </DialogDescription>
        <div className={cn(WINDOW_BODY, "pb-[14px]")}>
          {sorts.length > 1 && (
            <>
              <h3 id={`${id}-sort`} className={cn(GROUP_TITLE, "mt-[8px]")}>
                Sort by
              </h3>
              <fieldset
                aria-labelledby={`${id}-sort`}
                className={cn(TRAY, "flex flex-wrap")}
              >
                {sorts.map((option) => (
                  <button
                    key={option.value}
                    type="button"
                    aria-pressed={option.value === sort}
                    onClick={() => onSort(option.value)}
                    className={cn(
                      CHOICE,
                      "flex-auto justify-center px-[4px]",
                      option.value === sort ? RAISED : FLAT,
                    )}
                  >
                    {option.label}
                  </button>
                ))}
              </fieldset>
            </>
          )}
          {kinds.length > 1 && (
            <>
              <h3 id={`${id}-kind`} className={GROUP_TITLE}>
                Show only
              </h3>
              <fieldset
                aria-labelledby={`${id}-kind`}
                className={cn(
                  TRAY,
                  "grid grid-cols-[repeat(auto-fill,minmax(max(12.25rem,40%),1fr))] gap-[2px]",
                )}
              >
                {kinds.map(({ value, label, icon: Icon, count }) => {
                  const isOn = value === kind;
                  return (
                    <button
                      key={value}
                      type="button"
                      aria-pressed={isOn}
                      aria-label={withCount(label, count)}
                      // The chosen kind clears itself, back to everything.
                      onClick={() =>
                        onKind((isOn ? kinds[0]?.value : undefined) ?? value)
                      }
                      className={cn(
                        CHOICE,
                        "gap-[8px] px-[8px] text-left",
                        isOn ? RAISED : FLAT,
                      )}
                    >
                      <Icon className="h-[18px] w-[18px] shrink-0" aria-hidden />
                      <span className="min-w-0 truncate">{label}</span>
                      {count !== undefined && (
                        <span className="text-scaled-12 ml-auto tabular-nums">
                          {count}
                        </span>
                      )}
                    </button>
                  );
                })}
              </fieldset>
            </>
          )}
          <h3 id={`${id}-rarity`} className={GROUP_TITLE}>
            Rarity
          </h3>
          <fieldset
            aria-labelledby={`${id}-rarity`}
            className="flex flex-wrap gap-[6px]"
          >
            {rarities.map(({ rarity, count }) => {
              const isOn = pickedRarities.includes(rarity);
              return (
                <button
                  key={rarity}
                  type="button"
                  aria-pressed={isOn}
                  aria-label={withCount(rarityLabel[rarity], count)}
                  // A rarity the kind has none of can only be taken off again.
                  disabled={count === 0 && !isOn}
                  onClick={() => onRarity(rarity)}
                  className={cn(
                    CHOICE,
                    "leading-scaled-15 flex-auto flex-col justify-center px-[4px] disabled:cursor-default disabled:opacity-50",
                    // Only outlined in its colour until it is picked, then filled with it.
                    isOn
                      ? cn(RAISED, rarityTintClass[rarity])
                      : cn(FLAT, rarityFrameClass[rarity]),
                  )}
                >
                  {rarityLabel[rarity]}
                  {count !== undefined && (
                    <span className="text-scaled-11/13 font-medium tabular-nums">
                      {count}
                    </span>
                  )}
                </button>
              );
            })}
          </fieldset>
        </div>
        <div className={WINDOW_FOOT}>
          <Button variant="outline" className="bg-card" onClick={onClear}>
            Clear
          </Button>
          <Button onClick={onClose}>
            <span aria-live="polite">
              {shownCount === undefined
                ? `Show ${noun}s`
                : shownCount === 0
                  ? `No ${noun}s match`
                  : `Show ${shownCount} ${noun}${shownCount === 1 ? "" : "s"}`}
            </span>
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}

const withCount = (label: string, count: number | undefined) =>
  count === undefined ? label : `${label}, ${count}`;

const GROUP_TITLE =
  "mt-[14px] mb-[8px] font-bold text-scaled-13/16 text-muted-foreground";

/** What a group's choices lie on, as in the page's mode switch. */
const TRAY = "rounded-[12px] bg-muted p-[2px]";

/** One choice; chosen or not, its border, type and size are the same, so none moves. */
const CHOICE =
  "flex h-[40px] min-w-0 cursor-pointer items-center rounded-[10px] border-2 font-semibold text-scaled-13 outline-none focus-visible:ring-2 focus-visible:ring-ring pointer-coarse:h-[44px]";

/** A chosen one: raised off the tray under a strong border. */
const RAISED = "border-ring bg-card text-foreground shadow-sm";

const FLAT = "border-transparent text-muted-foreground hover:text-foreground";
