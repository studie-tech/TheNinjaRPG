"use client";

import { TriangleAlert, X } from "lucide-react";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from "@/components/ui/dialog";
import type { UserItemWithRelations } from "@/drizzle/schema";
import { useSecondPressGuard } from "@/hooks/useSecondPressGuard";
import { WINDOW, WINDOW_BODY, WINDOW_FOOT } from "@/layout/items/controls";
import {
  FavoriteMark,
  ItemArt,
  rarityDotClass,
  rarityLabel,
  rarityTextClass,
} from "@/layout/items/ItemCard";
import { RyoAmount } from "@/layout/items/RyoAmount";
import { applyActiveVariant, calcItemSellingPrice } from "@/libs/item";
import {
  bulkSellTotals,
  bulkSellVerb,
  rarityCounts,
  warnedItems,
} from "@/libs/itemsPage";
import { surplusCopiesLabel } from "@/libs/kessen/cardSale";
import { cn } from "@/libs/shadui";
import type { UserWithRelations } from "@/routers/profile";

/**
 * The two confirmations of a bulk sell. The review counts the ticked stacks by rarity and
 * lists each with its art, name, quantity and what it gives; ticks there edit the
 * selection. When a Rare or better stack is still ticked, Continue shows only those,
 * larger, before the final Confirm; otherwise the review itself sells. Both steps show their
 * button in one place, so a second press right after a step opened does nothing.
 */
export function BulkSellDialog({
  items,
  selectedIds,
  userData,
  isSelling,
  onToggle,
  onConfirm,
  onClose,
  onCloseAutoFocus,
}: BulkSellDialogProps) {
  const [rareIds, setRareIds] = useState<string[] | null>(null);
  const structures = userData.village?.structures;
  const ticked = items.filter((ui) => selectedIds.includes(ui.id));
  const warned = warnedItems(ticked);
  const totals = bulkSellTotals(ticked, userData, structures);
  const rows = groupCardStacks(
    rareIds ? items.filter((ui) => rareIds.includes(ui.id)) : items,
  );
  const isRareStep = rareIds !== null;
  const secondPressGuard = useSecondPressGuard(isRareStep);
  const confirm = () => onConfirm(ticked.map((ui) => ui.id));
  const verb = bulkSellVerb(totals);
  const hasCards = items.some((ui) => ui.item.itemType === "CARD");
  const noun = items.every((ui) => ui.item.itemType === "CARD") ? "card stack" : "item";

  return (
    <Dialog open onOpenChange={(open) => !open && !isSelling && onClose()}>
      <DialogContent
        aria-busy={isSelling}
        showCloseButton={false}
        onCloseAutoFocus={onCloseAutoFocus}
        className={WINDOW}
        // The window takes the focus, not its close button.
        onOpenAutoFocus={(event) => {
          event.preventDefault();
          (event.currentTarget as HTMLElement | null)?.focus();
        }}
      >
        <div className="flex min-h-[32px] shrink-0 items-center gap-[8px]">
          <DialogTitle className="text-scaled-18/22 font-bold tracking-normal">
            {isRareStep
              ? "These are Rare or better"
              : `${verb} ${ticked.length} ${noun}${ticked.length === 1 ? "" : "s"}?`}
          </DialogTitle>
          <DialogClose asChild>
            <Button
              variant="ghost"
              size="icon"
              aria-label="Close"
              disabled={isSelling}
              className="text-foreground -mr-[12px] ml-auto h-[44px] w-[44px] shrink-0 rounded-[12px]"
            >
              <X className="h-[20px] w-[20px]" aria-hidden />
            </Button>
          </DialogClose>
        </div>
        {!isRareStep && ticked.length > 0 && (
          <ul
            aria-label="By rarity"
            className="text-scaled-13/20 flex flex-wrap gap-x-[12px] gap-y-[2px] pt-[4px] font-bold"
          >
            {rarityCounts(ticked)
              .filter(({ count }) => count > 0)
              .map(({ rarity, count }) => (
                <li
                  key={rarity}
                  className={cn("flex items-center gap-[6px]", rarityTextClass[rarity])}
                >
                  <span
                    aria-hidden
                    className={cn(
                      "h-[11px] w-[11px] rounded-[3px]",
                      rarityDotClass[rarity],
                    )}
                  />
                  {count} {rarityLabel[rarity]}
                </li>
              ))}
          </ul>
        )}
        <DialogDescription
          className={cn(
            "text-scaled-13/18 shrink-0 pt-[2px] pb-[10px]",
            isRareStep && "text-destructive font-semibold dark:text-red-400",
          )}
        >
          {isRareStep ? (
            <>
              <TriangleAlert className="mr-1 inline h-4 w-4" aria-hidden />
              They can't be bought back. Untick any you want to keep.
            </>
          ) : hasCards ? (
            "Only surplus copies are sold; your deck copies stay. Untick anything you want to keep."
          ) : (
            "Untick anything you want to keep."
          )}
        </DialogDescription>
        <ul className={cn(WINDOW_BODY, "relative")}>
          {rows.map((stacks) => {
            const [first] = stacks;
            if (!first) return null;
            const tickedStacks = stacks.filter((ui) => selectedIds.includes(ui.id));
            const isTicked = tickedStacks.length === stacks.length;
            return (
              <BulkSellRow
                key={first.id}
                userItem={{
                  ...first,
                  quantity: stacks.reduce((sum, ui) => sum + ui.quantity, 0),
                  isFavorite: stacks.some((ui) => ui.isFavorite),
                }}
                price={stacks.reduce(
                  (sum, ui) => sum + calcItemSellingPrice(userData, ui, structures),
                  0,
                )}
                isTicked={isTicked}
                isLarge={isRareStep}
                disabled={isSelling}
                onToggle={() => {
                  if (isSelling) return;
                  // A card's stacks tick together: all off when all are ticked, else all on.
                  for (const ui of stacks) {
                    if (isTicked || !selectedIds.includes(ui.id)) onToggle(ui.id);
                  }
                }}
              />
            );
          })}
        </ul>
        <BulkSellTotals totals={totals} />
        <div className={cn(WINDOW_FOOT, "border-t-0 pt-[4px]")}>
          <Button
            variant="outline"
            className="bg-card"
            disabled={isSelling}
            onClick={() => (isRareStep ? setRareIds(null) : onClose())}
          >
            Back
          </Button>
          {!isRareStep && warned.length > 0 ? (
            <Button
              disabled={ticked.length === 0 || isSelling}
              {...secondPressGuard}
              onClick={() => setRareIds(warned.map((ui) => ui.id))}
            >
              Continue
            </Button>
          ) : (
            <Button
              variant="destructive"
              disabled={ticked.length === 0 || isSelling}
              loading={isSelling}
              {...secondPressGuard}
              onClick={confirm}
            >
              {isRareStep ? "Confirm" : verb}
            </Button>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}

/** What the ticked stacks bring, and how many are dropped for nothing. */
function BulkSellTotals({ totals }: { totals: ReturnType<typeof bulkSellTotals> }) {
  const { sellCount, dropCount, ryo } = totals;
  return (
    <p
      aria-live="polite"
      className="border-input/50 text-scaled-13 -mx-[16px] flex min-h-[40px] shrink-0 flex-wrap items-center justify-between gap-x-[12px] border-t px-[16px]"
    >
      {sellCount > 0 && (
        <span className="flex items-center gap-[5px]">
          {sellCount} {sellCount === 1 ? "sells" : "sell"} for
          <RyoAmount amount={ryo} isSmall className="gap-[5px]" />
        </span>
      )}
      {dropCount > 0 && (
        <span className="ml-auto">
          {dropCount} {dropCount === 1 ? "is" : "are"} dropped
        </span>
      )}
      {sellCount + dropCount === 0 && "Nothing selected"}
    </p>
  );
}

/** One stack in a confirmation, with a tick that keeps it in the selection. */
function BulkSellRow({
  userItem,
  price,
  isTicked,
  isLarge,
  disabled,
  onToggle,
}: {
  userItem: UserItemWithRelations;
  price: number;
  isTicked: boolean;
  isLarge: boolean;
  disabled: boolean;
  onToggle: () => void;
}) {
  const look = applyActiveVariant(userItem);
  const id = `bulk-sell-${userItem.id}`;
  return (
    // The whole row toggles the tick: the box sits in its own label so it gets a
    // finger-sized target, and the art, name and price label the same box.
    <li aria-label={look.name} className="border-input/50 flex items-stretch border-t">
      <label
        htmlFor={id}
        className="-ml-[6px] flex w-[40px] shrink-0 cursor-pointer items-center pl-[6px] pointer-coarse:w-[46px]"
      >
        <Checkbox
          id={id}
          checked={isTicked}
          disabled={disabled}
          onCheckedChange={onToggle}
          aria-label={`Keep selling ${look.name}`}
          className="bg-card dark:border-ring h-[22px] w-[22px] rounded-[6px] border-2"
        />
      </label>
      <label
        htmlFor={id}
        className={cn(
          "flex min-h-[52px] min-w-0 flex-1 cursor-pointer items-center gap-[12px] py-[5px]",
          !isTicked && "opacity-60",
        )}
      >
        <ItemArt
          image={look.image}
          alt={look.name}
          rarity={userItem.item.rarity}
          isShaded={false}
          className={cn(
            "rounded-[10px]",
            isLarge ? "h-[64px] w-[64px]" : "h-[40px] w-[40px]",
          )}
        />
        <span className="min-w-0 flex-1">
          <span className="flex items-center gap-[6px]">
            <span className="text-scaled-13/17 min-w-0 font-bold break-words">
              {look.name}
            </span>
            {userItem.isFavorite && <FavoriteMark />}
          </span>
          <span
            className={cn(
              "text-scaled-12/15 block font-semibold",
              rarityTextClass[userItem.item.rarity],
            )}
          >
            {rarityLabel[userItem.item.rarity]}
            {(userItem.item.itemType === "CARD" || userItem.quantity > 1) && (
              <span className="text-muted-foreground ml-[4px] font-medium">
                {userItem.item.itemType === "CARD"
                  ? surplusCopiesLabel(userItem.quantity)
                  : `×${userItem.quantity}`}
              </span>
            )}
          </span>
        </span>
        {price > 0 ? (
          <RyoAmount
            amount={price}
            label="Sells for"
            isSmall
            className="text-scaled-13 gap-[5px]"
          />
        ) : (
          <span className="text-muted-foreground text-scaled-13 shrink-0">Drop</span>
        )}
      </label>
    </li>
  );
}

/**
 * Review rows: each card's surplus stacks (a split-off surplus beside the surplus left on
 * a deck stack) share one row, so a card is listed once; other items keep a row per stack.
 */
const groupCardStacks = (items: UserItemWithRelations[]) => {
  const rows: UserItemWithRelations[][] = [];
  const cardRows = new Map<string, UserItemWithRelations[]>();
  for (const ui of items) {
    if (ui.item.itemType !== "CARD") {
      rows.push([ui]);
      continue;
    }
    const row = cardRows.get(ui.itemId);
    if (row) {
      row.push(ui);
    } else {
      const next = [ui];
      cardRows.set(ui.itemId, next);
      rows.push(next);
    }
  }
  return rows;
};

interface BulkSellDialogProps {
  /** Every stack the review opened with, ticked or not; card stacks hold only their surplus. */
  items: UserItemWithRelations[];
  selectedIds: string[];
  userData: NonNullable<UserWithRelations>;
  isSelling: boolean;
  onToggle: (userItemId: string) => void;
  onConfirm: (userItemIds: string[]) => void;
  onClose: () => void;
  onCloseAutoFocus: (event: Event) => void;
}
