"use client";

import { X } from "lucide-react";
import { useId, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from "@/components/ui/dialog";
import type { UserItemWithRelations } from "@/drizzle/schema";
import { useHomeStorageToggle } from "@/hooks/useHomeStorageMove";
import { useDialogPressGuard, useSecondPressGuard } from "@/hooks/useSecondPressGuard";
import ItemWithEffects from "@/layout/ItemWithEffects";
import { BackpackList } from "@/layout/items/BackpackList";
import { WINDOW, WINDOW_BODY, WINDOW_FOOT } from "@/layout/items/controls";
import { ItemArt, rarityLabel, rarityTextClass } from "@/layout/items/ItemCard";
import type { HomeFurniture } from "@/libs/home";
import { homeStorageBlockReason } from "@/libs/itemsPage";
import { cn } from "@/libs/shadui";
import type { UserWithRelations } from "@/routers/profile";
import { parseHtml } from "@/utils/parse";

/**
 * Every piece of furniture the player owns, stored or carried, as item tiles. A tile opens
 * the piece with the one move the home keeps for itself: putting it away or taking it out.
 * Placing pieces in rooms belongs to decorating.
 */
export function HomeFurnitureList({
  userItems,
  furniture,
  placedIds,
  userData,
}: {
  userItems: UserItemWithRelations[];
  /** The home's own view of the pieces, with the look chosen for each. */
  furniture: HomeFurniture[];
  /** The pieces standing in a room of the draft. */
  placedIds: string[];
  userData: NonNullable<UserWithRelations>;
}) {
  const [{ openedId, movesDone }, setShown] = useState<{
    openedId?: string;
    /** Accepted moves that closed the window of their piece. */
    movesDone: number;
  }>({ movesDone: 0 });
  const open = (id?: string) => setShown((shown) => ({ ...shown, openedId: id }));
  // The answer to a quick move uncovers the tiles under the second half of a double press.
  const secondPressGuard = useSecondPressGuard(movesDone);
  const listRef = useRef<HTMLDivElement>(null);
  // A piece stays open after a refused move, so the player can read why and try again.
  const { toggleStoreItem, togglingId } = useHomeStorageToggle({
    onToggled: (data, moved) => {
      // The player may have closed it and opened another one by now.
      if (data.success)
        setShown((shown) =>
          shown.openedId === moved ? { movesDone: shown.movesDone + 1 } : shown,
        );
    },
  });

  const pieces = userItems
    .filter((ui) => ui.item.itemType === "FURNITURE" && ui.equipped === "NONE")
    .map((ui) => {
      const look = furniture.find((piece) => piece.id === ui.id);
      return look
        ? { ...ui, item: { ...ui.item, name: look.name, image: look.image } }
        : ui;
    });
  const storedCount = pieces.filter((ui) => ui.storedAtHome).length;
  const carriedCount = pieces.length - storedCount;
  const opened = pieces.find((ui) => ui.id === openedId);

  /**
   * Where a piece is, as the short tag on its tile; one that is only at home needs none. A
   * carried piece can still have its spot in a room, so being carried comes first.
   */
  const tagFor = (ui: UserItemWithRelations) =>
    !ui.storedAtHome ? "Carried" : placedIds.includes(ui.id) ? "Placed" : undefined;

  return (
    <div ref={listRef} className="@container">
      <div
        className="flex flex-col pr-[8px] @min-[600px]:max-h-[440px]"
        // Before the first move nothing was uncovered, and a press on a tile is meant.
        {...(movesDone ? secondPressGuard : undefined)}
      >
        <BackpackList
          title={
            <p className="text-muted-foreground text-scaled-13/18">
              {storedCount} at home
              {carriedCount > 0 && `, ${carriedCount} carried`}
            </p>
          }
          note="Close this window to place furniture."
          scope="furniture"
          label="Furniture"
          searchLabel="Search furniture"
          items={pieces}
          userData={userData}
          selectedId={openedId}
          onSelect={open}
          tagFor={tagFor}
        />
      </div>
      {opened && (
        <FurnitureWindow
          piece={opened}
          isPlaced={placedIds.includes(opened.id)}
          blockedReason={
            homeStorageBlockReason(userData) ??
            (opened.isInAuction && !opened.storedAtHome
              ? "Reserved in an auction or trade offer"
              : togglingId && togglingId !== opened.id
                ? "Another piece is still being moved."
                : null)
          }
          isMoving={togglingId === opened.id}
          onMove={() => toggleStoreItem(opened.id)}
          onClose={() => open()}
          onCloseAutoFocus={(event) => {
            // The window has no trigger of its own, so focus goes back to the tile.
            event.preventDefault();
            listRef.current
              ?.querySelector<HTMLElement>(
                `[data-user-item-id="${CSS.escape(opened.id)}"]`,
              )
              ?.focus();
          }}
        />
      )}
    </div>
  );
}

/** One piece of furniture with its details, where it is and the way in or out. */
function FurnitureWindow({
  piece,
  isPlaced,
  blockedReason,
  isMoving,
  onMove,
  onClose,
  onCloseAutoFocus,
}: {
  piece: UserItemWithRelations;
  isPlaced: boolean;
  /** Why it cannot move now, or null when it can. */
  blockedReason: string | null;
  isMoving: boolean;
  onMove: () => void;
  onClose: () => void;
  onCloseAutoFocus: (event: Event) => void;
}) {
  const reasonId = useId();
  // The window, or the page beside it, may lie where the tile was pressed. The one button
  // turns into its opposite when the piece changes sides.
  const { contentProps, isSecondPress } = useDialogPressGuard(piece.storedAtHome);
  const { item } = piece;
  const place = !piece.storedAtHome
    ? "In your backpack"
    : isPlaced
      ? "Placed in a room"
      : "Not placed";
  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent
        className={WINDOW}
        showCloseButton={false}
        aria-busy={isMoving}
        {...contentProps}
        onInteractOutside={(event) => {
          if (isSecondPress(event.detail.originalEvent)) event.preventDefault();
        }}
        onCloseAutoFocus={onCloseAutoFocus}
      >
        <div className="flex shrink-0 items-start gap-[12px]">
          <ItemArt
            image={item.image}
            alt=""
            rarity={item.rarity}
            isShaded={false}
            className="isolate h-[96px] w-[96px] rounded-[12px]"
          />
          <div className="min-w-0 flex-1 pt-[4px]">
            <DialogTitle className="text-scaled-18/22 font-bold tracking-normal break-words">
              {item.name}
            </DialogTitle>
            <p
              className={cn(
                "text-scaled-13/18 mt-[2px] font-semibold",
                rarityTextClass[item.rarity],
              )}
            >
              {rarityLabel[item.rarity]}
            </p>
            <DialogDescription className="text-muted-foreground text-scaled-13/18">
              {place}
            </DialogDescription>
          </div>
          <DialogClose asChild>
            <Button
              variant="ghost"
              size="icon"
              aria-label="Close"
              className="text-foreground -mt-[6px] -mr-[12px] h-[44px] w-[44px] shrink-0 rounded-[12px]"
            >
              <X className="h-[20px] w-[20px]" aria-hidden />
            </Button>
          </DialogClose>
        </div>
        <div className={cn(WINDOW_BODY, "text-scaled-13/19 py-[12px]")}>
          {item.description && (
            <div data-reading-text>{parseHtml(item.description)}</div>
          )}
          <section aria-label="Item details" className="mt-[8px]">
            <ItemWithEffects
              // The description above stands on its own.
              item={{ ...item, description: "" }}
              hideTitle
              hideImage
              hideDates
            />
          </section>
          {blockedReason && (
            <p id={reasonId} className="text-muted-foreground mt-[8px]">
              {blockedReason}
            </p>
          )}
        </div>
        <div className={WINDOW_FOOT}>
          <Button
            disabled={isMoving || !!blockedReason}
            aria-describedby={blockedReason ? reasonId : undefined}
            aria-busy={isMoving}
            loading={isMoving}
            onClick={onMove}
          >
            {piece.storedAtHome ? "Take out" : "Put away"}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
