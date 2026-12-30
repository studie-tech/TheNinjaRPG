"use client";

import { ArrowRight, X } from "lucide-react";
import type { ReactNode } from "react";
import { Button } from "@/components/ui/button";
import type { ItemSlot } from "@/drizzle/constants";
import type { UserItemWithRelations, UserItemWithVariants } from "@/drizzle/schema";
import { useItemSlots } from "@/hooks/useItemSlots";
import DurabilityBar from "@/layout/DurabilityBar";
import { CHOSEN, SHEET_HEAD } from "@/layout/items/controls";
import { ART_LABEL, FavoriteMark, ItemArt, NEW_TAG } from "@/layout/items/ItemCard";
import { StatTone } from "@/layout/items/StatTone";
import {
  applyActiveVariant,
  finishedImbuementItems,
  isHandSwap,
  showsItemLevelBadge,
} from "@/libs/item";
import type { ComparedStat } from "@/libs/itemStats";
import {
  compareUserItems,
  isEquipment,
  itemKindWord,
  shortDifferences,
  shownEffectRows,
} from "@/libs/itemStats";
import { inSlot, offeredSlots, rankSlotCandidates, slotName } from "@/libs/itemsPage";
import { cn } from "@/libs/shadui";

/**
 * Change what one slot holds: the item worn there now, then every item that fits, favorites
 * and the rarest first, each with what it would change about the worn one and its Equip
 * button. Tapping an item opens its card; while that stands beside the list, `openedId`
 * marks its row. Items the server would refuse stay listed, last, with the reason. It draws
 * no frame of its own, so a sheet or a panel can hold it.
 */
export function SlotPicker({
  slot,
  userItems,
  getBlockedReason,
  isNew,
  onEquip,
  onUnequip,
  onInspect,
  openedId,
  onClose,
  isPending = false,
}: SlotPickerProps) {
  const itemSlots = useItemSlots();
  const label = slotName(slot, itemSlots);
  const current = userItems.find((ui) => ui.equipped === slot);
  const candidates = rankSlotCandidates(userItems, slot, getBlockedReason, itemSlots);
  const noAccessories = slot === itemSlots.accessorySlot && candidates.length === 0;
  const canEquipFromBackpack =
    noAccessories &&
    !current &&
    userItems.some(
      (ui) =>
        ui.equipped === "NONE" &&
        offeredSlots(ui.item, itemSlots).includes(slot) &&
        !getBlockedReason(ui, slot),
    );

  return (
    <section
      aria-label={`Change ${label}`}
      aria-busy={isPending}
      className="flex flex-col"
    >
      <div className={cn("flex min-h-[32px] items-center gap-[8px]", SHEET_HEAD)}>
        <h2 className="text-scaled-18/22 font-bold">
          <span className="sr-only">Change</span> {label}
        </h2>
        {!noAccessories && (
          <span className="text-muted-foreground text-scaled-13">
            {candidates.length === 1 ? "1 item fits" : `${candidates.length} items fit`}
          </span>
        )}
        <Button
          variant="ghost"
          size="icon"
          className="-mr-[8px] ml-auto h-[32px] w-[32px] pointer-coarse:-my-[6px] pointer-coarse:-mr-[12px] pointer-coarse:h-[44px] pointer-coarse:w-[44px]"
          aria-label="Close Change item"
          onClick={onClose}
        >
          <X className="h-[18px] w-[18px]" aria-hidden />
        </Button>
      </div>

      {current && (
        <section
          aria-label="Wearing now"
          className="bg-muted -mx-[8px] mt-[8px] rounded-[12px] px-[8px]"
        >
          <PickerRow
            userItem={current}
            onInspect={onInspect}
            isOpened={current.id === openedId}
            action={
              <Button
                variant="outline"
                className={ROW_BUTTON}
                disabled={isPending}
                onClick={() => onUnequip(current.id, slot)}
              >
                Unequip
              </Button>
            }
          >
            <span className="text-muted-foreground">
              Wearing now, {itemKindWord(current.item).toLowerCase()}
            </span>
            <OwnEffects userItem={current} />
            <Imbuements userItem={current} />
          </PickerRow>
        </section>
      )}

      {candidates.length > 0 ? (
        <ul aria-label="Items that fit" className="mt-[4px] flex flex-col">
          {candidates.map(({ userItem, equippedIn, blockedReason }) => {
            const name = applyActiveVariant(userItem).name;
            // A weapon in the other hand trades places with the one worn here.
            const isSwap = isHandSwap(userItem.equipped, slot);
            // Gear says what it changes; a potion or bomb, and anything for an empty
            // slot, says what it does.
            const isCompared = !!current && !isSwap && isEquipment(userItem.item);
            return (
              <li
                key={userItem.id}
                data-item-name={userItem.item.name}
                className="border-input border-t first:border-t-0"
              >
                <PickerRow
                  userItem={userItem}
                  onInspect={onInspect}
                  isOpened={userItem.id === openedId}
                  isNew={isNew?.(userItem)}
                  kind={itemKindWord(userItem.item)}
                  action={
                    <Button
                      variant="outline"
                      className={ROW_BUTTON}
                      aria-label={`Equip ${name}`}
                      disabled={!!blockedReason || isPending}
                      onClick={() => onEquip(userItem.id, slot)}
                    >
                      {equippedIn ? "Move here" : "Equip"}
                    </Button>
                  }
                >
                  {equippedIn && (
                    <span className="text-muted-foreground">
                      Worn {inSlot(equippedIn, itemSlots)}
                    </span>
                  )}
                  {isSwap ? (
                    <span>{current ? "Swaps the two hands" : `Moves to ${label}`}</span>
                  ) : isCompared ? (
                    <Differences stats={compareUserItems(userItem, current)} />
                  ) : (
                    <OwnEffects userItem={userItem} />
                  )}
                  {!isSwap && <Imbuements userItem={userItem} />}
                  {blockedReason && (
                    <span className="text-destructive font-semibold dark:text-red-400">
                      {blockedReason}
                    </span>
                  )}
                </PickerRow>
              </li>
            );
          })}
        </ul>
      ) : (
        <p className="text-muted-foreground text-scaled-13/18 py-[16px] text-center">
          {noAccessories
            ? "No accessories in your bags."
            : "Nothing in your bags fits this slot"}
          {canEquipFromBackpack &&
            " You can equip a pouch item here from your backpack."}
        </p>
      )}
    </section>
  );
}

/** One item: its art, name and lines, which open its card, and its button. */
function PickerRow({
  userItem,
  kind,
  isNew = false,
  isOpened,
  onInspect,
  action,
  children,
}: {
  userItem: UserItemWithRelations;
  /** The item's kind, beside its name. */
  kind?: string;
  isNew?: boolean;
  /** Its card is open. */
  isOpened: boolean;
  onInspect: (userItemId: string) => void;
  action: ReactNode;
  children: ReactNode;
}) {
  const { name } = applyActiveVariant(userItem);
  return (
    <div
      className={cn(
        // The mark reaches past the row, whose text keeps its column.
        "-mx-[8px] flex items-center gap-[10px] rounded-[12px] px-[8px]",
        isOpened && CHOSEN,
      )}
    >
      <button
        type="button"
        data-picker-item={userItem.id}
        aria-label={`Details of ${name}`}
        aria-current={isOpened ? "true" : undefined}
        onClick={() => onInspect(userItem.id)}
        className="hover:bg-foreground/[0.04] focus-visible:ring-ring flex min-w-0 flex-1 cursor-pointer items-center gap-[12px] rounded-[10px] py-[8px] text-left outline-none focus-visible:ring-2"
      >
        <PickerArt userItem={userItem} />
        <span className="text-scaled-12/15 flex min-w-0 flex-1 flex-col">
          <span className="flex flex-wrap items-center gap-x-[6px]">
            <span className="text-scaled-13.5/17 font-bold wrap-break-word">
              {name}
            </span>
            {userItem.isFavorite && <FavoriteMark />}
            {isNew && (
              <span className="text-scaled-11/16 rounded-[6px] bg-orange-600 px-[5px] font-bold text-white">
                {NEW_TAG}
              </span>
            )}
            {kind && <span className="text-muted-foreground">{kind}</span>}
          </span>
          {children}
        </span>
      </button>
      {action}
    </div>
  );
}

/** What an item changes about the worn one, up to three lines and how many are left. */
function Differences({ stats }: { stats: ComparedStat[] }) {
  const { shown, more } = shortDifferences(stats);
  if (shown.length === 0)
    return <span className="text-muted-foreground">The same stats</span>;
  return (
    <>
      {shown.map((stat) => (
        <span key={stat.key}>
          {stat.change === "changed" ? (
            <>
              {stat.label} <span className="text-muted-foreground">{stat.worn}</span>
              <ArrowRight
                className="mx-[3px] inline h-[11px] w-[11px] align-[-1px]"
                aria-hidden
              />
              <span className="sr-only"> to </span>
              <StatTone tone={stat.tone}>{stat.value}</StatTone>
            </>
          ) : (
            <StatTone tone={stat.tone}>{changeText(stat)}</StatTone>
          )}
        </span>
      ))}
      {more > 0 && (
        <span className="text-muted-foreground">
          {more === 1 ? "1 more change" : `${more} more changes`}
        </span>
      )}
    </>
  );
}

/** What an item does by itself, up to three lines and how many are left. */
function OwnEffects({ userItem }: { userItem: UserItemWithRelations }) {
  const rows = shownEffectRows(userItem);
  const more = rows.length - MAX_EFFECT_LINES;
  return (
    <>
      {rows.slice(0, MAX_EFFECT_LINES).map((row) => (
        <span key={row.key}>{statText(row.stat, row.value)}</span>
      ))}
      {more > 0 && (
        <span className="text-muted-foreground">
          {more === 1 ? "1 more effect" : `${more} more effects`}
        </span>
      )}
    </>
  );
}

/** The crystals in an item; battles skip those of one that no longer allows them. */
function Imbuements({ userItem }: { userItem: UserItemWithRelations }) {
  if (!userItem.item.canBeImbued) return null;
  return finishedImbuementItems(userItem).map(({ name }, index) => (
    // Two crystals of one kind can sit in the same item.
    <span key={`${name}-${index}`} className="text-muted-foreground">
      Imbued with {name}
    </span>
  ));
}

/** The item's art with its level or stack size, and its wear along the bottom edge. */
function PickerArt({ userItem }: { userItem: UserItemWithRelations }) {
  const look = applyActiveVariant(userItem as UserItemWithVariants);
  const { item } = userItem;
  return (
    <ItemArt
      image={look.image}
      alt={look.name}
      rarity={item.rarity}
      className="h-[60px] w-[60px] rounded-[12px]"
    >
      {showsItemLevelBadge(item) && (
        <span className={cn(ART_LABEL, "bottom-[7px] left-[6px]")}>
          Lv {userItem.level}
        </span>
      )}
      {userItem.quantity > 1 && (
        <span className={cn(ART_LABEL, "right-[6px] bottom-[7px]")}>
          ×{userItem.quantity}
        </span>
      )}
      {item.maxDurability > 0 && userItem.durability < item.maxDurability && (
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
  );
}

const MAX_EFFECT_LINES = 3;

const ROW_BUTTON =
  "h-[40px] shrink-0 rounded-[12px] border-input bg-card px-[14px] font-bold text-scaled-13 pointer-coarse:h-[44px]";

/** "Damage 27 Fire"; an effect without an amount is only named. */
const statText = (label: string, value: string | null) =>
  !value || value === "Yes" ? label : `${label} ${value}`;

/**
 * An effect only one of the two items has: "Loses pool cost +60%", "Adds afterburn 15%". A
 * gained one whose amount is itself a change says enough alone: "Damage taken −5%".
 */
const changeText = ({ change, label, value, worn }: ComparedStat) => {
  if (change === "gained" && /^[+−-]/.test(value ?? "")) return statText(label, value);
  return `${change === "gained" ? "Adds" : "Loses"} ${statText(lowerFirst(label), value ?? worn)}`;
};

const lowerFirst = (text: string) => text.charAt(0).toLowerCase() + text.slice(1);

interface SlotPickerProps {
  slot: ItemSlot;
  /** Carried items that can be equipped. */
  userItems: UserItemWithRelations[];
  /** Why the server would refuse to equip an item here, if it would. */
  getBlockedReason: (userItem: UserItemWithRelations, slot: ItemSlot) => string | null;
  /** Marks items received since the last visit. */
  isNew?: (userItem: UserItemWithRelations) => boolean;
  onEquip: (userItemId: string, slot: ItemSlot) => void;
  onUnequip: (userItemId: string, slot: ItemSlot) => void;
  onInspect: (userItemId: string) => void;
  /** The item whose card is open beside the list. */
  openedId?: string;
  onClose: () => void;
  /** An equip or unequip is saving; the buttons wait for it. */
  isPending?: boolean;
}
