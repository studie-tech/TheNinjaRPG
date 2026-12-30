"use client";

import type React from "react";
import { useRef } from "react";
import {
  ContextMenu,
  ContextMenuContent,
  ContextMenuItem,
  ContextMenuLabel,
  ContextMenuSeparator,
  ContextMenuTrigger,
} from "@/components/ui/context-menu";
import type { ItemSlot } from "@/drizzle/constants";
import type { UserItemWithRelations, UserItemWithVariants } from "@/drizzle/schema";
import { useItemSlots } from "@/hooks/useItemSlots";
import Link from "@/layout/Link";
import { hasFinePointer } from "@/libs/combat/hotkeys";
import {
  applyActiveVariant,
  calcItemSellingPrice,
  isUnsellableCard,
  nonCombatConsume,
} from "@/libs/item";
import { canSetItemHotkey, offeredSlots, slotName } from "@/libs/itemsPage";
import {
  auctionListingHref,
  canListAtAuction,
  canMergeStacks,
  cardSale,
  isEarnedKessenPack,
  surplusCopiesLabel,
} from "@/libs/kessen/cardSale";
import { isKessenPackId } from "@/libs/kessen/packs";
import { needsInventoryRepair } from "@/libs/repair";
import type { UserWithRelations } from "@/routers/profile";

/** A card action a menu entry opens: its confirmation or dialog, or focus on it. */
export type CardAction = "sell" | "meal" | "consume" | "split" | "variants" | "repair";

/**
 * A right-click (and long-press) menu around a tile. `entries` gets `later`, which runs an
 * action once the menu has closed and released focus, for actions that open a panel or a
 * dialog; the tile's button is passed along as the focus return target.
 */
export function TileMenu({
  entries,
  isMouseOnly = false,
  children,
}: {
  entries: (later: TileMenuLater) => React.ReactNode;
  /** Where a long press means something else, such as a drag. */
  isMouseOnly?: boolean;
  children: React.ReactNode;
}) {
  // The menu leaves alone what is prevented here.
  const ignoreTouch = (event: React.PointerEvent | React.MouseEvent) => {
    if (isMouseOnly && (event.nativeEvent as PointerEvent).pointerType === "touch")
      event.preventDefault();
  };
  const openedAt = useRef(0);
  const triggerRef = useRef<HTMLSpanElement>(null);
  const pending = useRef<((trigger: HTMLButtonElement | null) => void) | null>(null);
  return (
    <ContextMenu
      onOpenChange={(open) => {
        if (open) openedAt.current = Date.now();
      }}
    >
      <ContextMenuTrigger
        ref={triggerRef}
        className="contents"
        onPointerDown={ignoreTouch}
        onContextMenu={ignoreTouch}
        onClickCapture={(event) => {
          if (Date.now() - openedAt.current < LONG_PRESS_CLICK_MS) {
            event.preventDefault();
            event.stopPropagation();
          }
        }}
      >
        {children}
      </ContextMenuTrigger>
      <ContextMenuContent
        className={MENU}
        collisionPadding={8}
        onCloseAutoFocus={(event) => {
          const action = pending.current;
          if (!action) return;
          event.preventDefault();
          pending.current = null;
          action(triggerRef.current?.querySelector("button") ?? null);
        }}
      >
        {entries((action) => () => {
          pending.current = action;
        })}
      </ContextMenuContent>
    </ContextMenu>
  );
}

/**
 * Right-click (and long-press on touch screens) actions for an item. Quick actions run
 * directly; actions with their own dialog or confirmation open the card with that
 * dialog open (Sell…, Drop…, Split stack…), or with focus on the action.
 */
export function ItemContextMenu({ children, ...props }: ItemContextMenuProps) {
  return (
    <TileMenu entries={(later) => <ItemMenuEntries {...props} later={later} />}>
      {children}
    </TileMenu>
  );
}

/** Offers equipped or backpack actions, sending operations with dialogs to the inspector. */
function ItemMenuEntries({
  later,
  userItem,
  allUserItems,
  userData,
  getBlockedReason,
  onInspect,
  onEquip,
  onUnequip,
  onMerge,
  onSetHotkey,
  storage,
  onFavorite,
}: Omit<ItemContextMenuProps, "children"> & { later: TileMenuLater }) {
  const { item } = userItem;
  const itemSlots = useItemSlots();
  const look = applyActiveVariant(userItem);
  const inspect = later((trigger) => onInspect(userItem.id, trigger));
  const open = (action: CardAction) =>
    later((trigger) => onInspect(userItem.id, trigger, action));
  const equippedIn = userItem.equipped === "NONE" ? null : userItem.equipped;
  const repairEntry = needsInventoryRepair(userItem) && (
    <ContextMenuItem onSelect={open("repair")}>Repair…</ContextMenuItem>
  );

  const favoriteEntry = onFavorite && (
    <ContextMenuItem onSelect={() => onFavorite(userItem)}>
      {userItem.isFavorite ? "Remove favorite" : "Favorite"}
    </ContextMenuItem>
  );

  if (equippedIn) {
    return (
      <>
        <ContextMenuLabel>{look.name}</ContextMenuLabel>
        <ContextMenuItem onSelect={() => onUnequip(userItem.id, equippedIn)}>
          Unequip
        </ContextMenuItem>
        <ContextMenuItem onSelect={inspect}>Inspect</ContextMenuItem>
        {favoriteEntry}
        {onSetHotkey && canSetItemHotkey(userItem) && hasFinePointer() && (
          <ContextMenuItem
            onSelect={later((trigger) => {
              // The capture dialog remembers the mounted equipment button as its opener.
              trigger?.focus();
              onSetHotkey(userItem);
            })}
          >
            Set hotkey…
          </ContextMenuItem>
        )}
        {repairEntry}
      </>
    );
  }

  const slots = offeredSlots(item, itemSlots);
  const asAccessory =
    item.itemType === "ACCESSORY" && slots[0] === itemSlots.accessorySlot;
  const isMeal = item.itemType === "MEAL";
  const canConsume = !isMeal && nonCombatConsume(item, userData);
  const hasVariants =
    ((userItem as UserItemWithVariants).item.variants?.length ?? 0) > 0;
  const drops =
    calcItemSellingPrice(userData, userItem, userData.village?.structures) <= 0;
  const sale = cardSale(userItem, allUserItems);
  const canMerge = canMergeStacks(userItem, allUserItems);
  const canSplit = item.canStack && userItem.quantity > 1 && item.itemType !== "CARD";
  const sellEntry =
    sale?.kind === "unsellable" ? (
      item.cardData?.kind === "LEADER" ? (
        <ContextMenuItem disabled>Leaders are never sold</ContextMenuItem>
      ) : canListAtAuction(userItem) ? (
        <ContextMenuItem asChild>
          <Link href={auctionListingHref(userItem.id)}>List at auction…</Link>
        </ContextMenuItem>
      ) : (
        <ContextMenuItem disabled>Sold only at the auction</ContextMenuItem>
      )
    ) : isUnsellableCard(item) ? (
      <ContextMenuItem disabled>Cannot be sold</ContextMenuItem>
    ) : isEarnedKessenPack(item) ? (
      <ContextMenuItem disabled>Earned packs are opened, not sold</ContextMenuItem>
    ) : sale?.kind === "listed" ? (
      <ContextMenuItem disabled>Listed at auction</ContextMenuItem>
    ) : sale?.kind === "kept" ? (
      <ContextMenuItem disabled>
        {sale.surplusElsewhere ? "Deck copies are not for sale" : "No surplus to sell"}
      </ContextMenuItem>
    ) : (
      <ContextMenuItem variant="destructive" onSelect={open("sell")}>
        {sale
          ? `Sell ${surplusCopiesLabel(sale.kind === "mixed" ? sale.surplus : sale.copies)}…`
          : drops
            ? "Drop…"
            : "Sell…"}
      </ContextMenuItem>
    );
  const nameLabel = (
    <ContextMenuLabel>
      {look.name}
      {userItem.quantity > 1 ? ` ×${userItem.quantity}` : ""}
    </ContextMenuLabel>
  );
  // At home the menu offers the move, like the card: no equipping, repairs or upgrades.
  if (storage) {
    const blockedReason = storage.blockReason();
    return (
      <>
        {nameLabel}
        <ContextMenuItem onSelect={inspect}>Inspect</ContextMenuItem>
        <ContextMenuItem
          disabled={!!blockedReason}
          onSelect={storage.onMove}
          // Only the move itself is faded, not the reason below it.
          className="group flex-wrap justify-between gap-y-0 data-[disabled]:opacity-100"
        >
          <span className="group-data-[disabled]:opacity-50">
            {userItem.storedAtHome ? "Take out" : "Store at home"}
          </span>
          {storage.destination && (
            <span className="text-muted-foreground text-xs group-data-[disabled]:opacity-50">
              {storage.destination}
            </span>
          )}
          {blockedReason && (
            // A line of its own that wraps within the menu instead of widening it.
            <span className="text-destructive w-0 min-w-full text-xs dark:text-red-400">
              {blockedReason}
            </span>
          )}
        </ContextMenuItem>
        {favoriteEntry}
        {!(userItem.storedAtHome && storage.isUnreachable) && (
          <>
            <ContextMenuSeparator />
            {sellEntry}
          </>
        )}
      </>
    );
  }
  return (
    <>
      {nameLabel}
      <ContextMenuItem onSelect={inspect}>Inspect</ContextMenuItem>
      {favoriteEntry}
      {slots.length > 0 && (
        <>
          <ContextMenuSeparator />
          <ContextMenuLabel>{asAccessory ? "Equip as" : "Equip in"}</ContextMenuLabel>
          {slots.map((slot) => {
            const reason = getBlockedReason(userItem, slot);
            if (reason && asAccessory) {
              return (
                <ContextMenuItem
                  key={slot}
                  disabled
                  className="flex-wrap gap-y-0 data-[disabled]:opacity-100"
                >
                  <span className="opacity-50">{slotName(slot, itemSlots)}</span>{" "}
                  <span className="text-destructive w-0 min-w-full text-xs wrap-anywhere dark:text-red-400">
                    {reason}
                  </span>
                </ContextMenuItem>
              );
            }
            const occupied = allUserItems.some((ui) => ui.equipped === slot);
            return (
              <ContextMenuItem
                key={slot}
                disabled={!!reason}
                title={reason ?? undefined}
                onSelect={() => onEquip(userItem.id, slot)}
              >
                {/* A full pouch's item can still take the place kept for an accessory. */}
                {slot === itemSlots.accessorySlot && item.itemType !== "ACCESSORY" ? (
                  "Empty accessory slot"
                ) : (
                  <>
                    {slotName(slot, itemSlots)}{" "}
                    <span className="text-muted-foreground ml-auto pl-3 text-xs">
                      {!occupied ? "Empty" : reason ? "In use" : "Replaces"}
                    </span>
                  </>
                )}
              </ContextMenuItem>
            );
          })}
        </>
      )}
      {(isMeal || canConsume) && (
        <ContextMenuItem onSelect={open(isMeal ? "meal" : "consume")}>
          {isMeal ? "Eat meal…" : isKessenPackId(item.id) ? "Open pack…" : "Use one…"}
        </ContextMenuItem>
      )}
      {(canMerge || canSplit || hasVariants || repairEntry) && <ContextMenuSeparator />}
      {canMerge && (
        <ContextMenuItem onSelect={() => onMerge(userItem)}>
          Merge stacks
        </ContextMenuItem>
      )}
      {canSplit && (
        <ContextMenuItem onSelect={open("split")}>Split stack…</ContextMenuItem>
      )}
      {hasVariants && (
        <ContextMenuItem onSelect={open("variants")}>Variants…</ContextMenuItem>
      )}
      {repairEntry}
      <ContextMenuSeparator />
      {sellEntry}
      {sale && sale.kind !== "unsellable" && canListAtAuction(userItem) && (
        <ContextMenuItem asChild>
          <Link href={auctionListingHref(userItem.id)}>List at auction…</Link>
        </ContextMenuItem>
      )}
    </>
  );
}

/**
 * As wide as the screen beside the finger allows; touch screens get finger-sized entries.
 * On the dark menu selling and dropping take the lighter red, also under the pointer.
 */
const MENU =
  "max-w-(--radix-context-menu-content-available-width) pointer-coarse:[&_[role=menuitem]]:min-h-[44px] pointer-coarse:[&_[role=menuitem]]:text-base dark:[&_[data-variant=destructive]]:text-red-400!";

/** A click right after the menu opened is the end of a long press, not a selection. */
const LONG_PRESS_CLICK_MS = 700;

export type TileMenuLater = (
  action: (trigger: HTMLButtonElement | null) => void,
) => () => void;

interface ItemContextMenuProps {
  userItem: UserItemWithRelations;
  /** Every carried item, to tell empty slots from ones an equip would swap. */
  allUserItems: UserItemWithRelations[];
  userData: NonNullable<UserWithRelations>;
  getBlockedReason: (userItem: UserItemWithRelations, slot: ItemSlot) => string | null;
  /**
   * Opens the card; the mounted card or equipment button remains its focus return target.
   * With an action, the card opens that action's dialog or puts focus on it.
   */
  onInspect: (
    userItemId: string,
    trigger?: HTMLButtonElement | null,
    action?: CardAction,
  ) => void;
  onEquip: (userItemId: string, slot: ItemSlot) => void;
  onUnequip: (userItemId: string, slot: ItemSlot) => void;
  onMerge: (userItem: UserItemWithRelations) => void;
  onSetHotkey?: (userItem: UserItemWithRelations) => void;
  /**
   * With home storage open: the move to or from home in place of equip, repair and
   * upgrade entries, where it goes (with how full that is), and why it cannot move, which
   * is worked out only for an open menu.
   */
  storage?: {
    destination?: string;
    blockReason: () => string | null;
    /** Away from home, stored stacks can only be looked at. */
    isUnreachable: boolean;
    onMove: () => void;
  };
  onFavorite?: (userItem: UserItemWithRelations) => void;
  children: React.ReactNode;
}
