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
import { NonActionItemTypes } from "@/drizzle/constants";
import type { UserItemWithRelations, UserItemWithVariants } from "@/drizzle/schema";
import Link from "@/layout/Link";
import { hasFinePointer } from "@/libs/combat/hotkeys";
import {
  applyActiveVariant,
  calcItemSellingPrice,
  isUnsellableCard,
  nonCombatConsume,
} from "@/libs/item";
import { fittingSlots, slotName } from "@/libs/itemsPage";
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
  children,
}: {
  entries: (
    later: (action: (trigger: HTMLButtonElement | null) => void) => () => void,
  ) => React.ReactNode;
  children: React.ReactNode;
}) {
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
export function ItemContextMenu({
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
  children,
}: ItemContextMenuProps) {
  const openedAt = useRef(0);
  const triggerRef = useRef<HTMLSpanElement>(null);
  const pendingAction = useRef<
    | { kind: "inspect"; userItemId: string; action?: CardAction }
    | { kind: "hotkey"; userItem: UserItemWithRelations }
    | null
  >(null);
  return (
    <ContextMenu
      onOpenChange={(open) => {
        if (open) openedAt.current = Date.now();
      }}
    >
      <ContextMenuTrigger
        ref={triggerRef}
        className="contents"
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
          const action = pendingAction.current;
          if (!action) return;
          // Open after the menu releases its focus trap so the destination can take focus.
          event.preventDefault();
          pendingAction.current = null;
          const trigger = triggerRef.current?.querySelector("button") ?? null;
          if (action.kind === "inspect") {
            if (action.action) onInspect(action.userItemId, trigger, action.action);
            else onInspect(action.userItemId, trigger);
          } else {
            // The capture dialog remembers the mounted equipment button as its opener.
            trigger?.focus();
            onSetHotkey?.(action.userItem);
          }
        }}
      >
        <ItemMenuEntries
          userItem={userItem}
          allUserItems={allUserItems}
          userData={userData}
          getBlockedReason={getBlockedReason}
          onInspect={(userItemId, _trigger, action) => {
            pendingAction.current = { kind: "inspect", userItemId, action };
          }}
          storage={storage}
          onFavorite={onFavorite}
          onEquip={onEquip}
          onUnequip={onUnequip}
          onMerge={onMerge}
          onSetHotkey={
            onSetHotkey
              ? (userItem) => {
                  pendingAction.current = { kind: "hotkey", userItem };
                }
              : undefined
          }
        />
      </ContextMenuContent>
    </ContextMenu>
  );
}

/** Offers equipped or backpack actions, sending operations with dialogs to the inspector. */
function ItemMenuEntries({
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
}: Omit<ItemContextMenuProps, "children">) {
  const { item } = userItem;
  const look = applyActiveVariant(userItem);
  const inspect = () => onInspect(userItem.id);
  const open = (action: CardAction) => () => onInspect(userItem.id, null, action);
  const equippedIn = userItem.equipped === "NONE" ? null : userItem.equipped;
  // Battle keys fire only for equipped items.
  const canSetHotkey =
    !!onSetHotkey &&
    !!equippedIn &&
    hasFinePointer() &&
    userItem.quantity > 0 &&
    !NonActionItemTypes.includes(item.itemType);
  const hotkeyEntry = canSetHotkey && (
    <ContextMenuItem onSelect={() => onSetHotkey?.(userItem)}>
      Set hotkey…
    </ContextMenuItem>
  );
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
        {hotkeyEntry}
        {repairEntry}
      </>
    );
  }

  const slots = fittingSlots(item);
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
          <ContextMenuLabel>Equip in</ContextMenuLabel>
          {slots.map((slot) => {
            const reason = getBlockedReason(userItem, slot);
            const occupied = allUserItems.some((ui) => ui.equipped === slot);
            return (
              <ContextMenuItem
                key={slot}
                disabled={!!reason}
                title={reason ?? undefined}
                onSelect={() => onEquip(userItem.id, slot)}
              >
                {slotName(slot)}{" "}
                <span className="text-muted-foreground ml-auto pl-3 text-xs">
                  {occupied ? "Replaces" : "Empty"}
                </span>
              </ContextMenuItem>
            );
          })}
        </>
      )}
      {hotkeyEntry}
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
