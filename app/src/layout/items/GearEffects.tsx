"use client";

import { ChevronDown } from "lucide-react";
import { useId, useState } from "react";
import type { BattleType } from "@/drizzle/constants";
import type { UserItemWithRelations } from "@/drizzle/schema";
import ContentImage from "@/layout/ContentImage";
import { equipmentLayout } from "@/layout/items/EquipmentFigure";
import { fitsBattleUsage } from "@/libs/combat/participants";
import { applyActiveVariant } from "@/libs/item";
import { passiveGearEffects } from "@/libs/itemStats";
import type { ItemSlotLayout } from "@/libs/itemsPage";
import {
  gearMissingMastery,
  isActiveWornGear,
  MASTERY_REQUIREMENT_FIELDS,
  type MasteryBuffUser,
} from "@/libs/mastery";
import { cn } from "@/libs/shadui";
import { hasRequiredSkill } from "@/libs/skillRequirements";

/**
 * The passive effects the worn gear brings into battle, folded under a count: each
 * effect at the item's level, with the item's art and the slot it comes from. Weapon
 * attacks and pouch consumables are left out; they act only when used.
 */
export function GearEffects({ rows }: { rows: GearEffectRow[] }) {
  // Open by default: it fills the room under the battle pouch; it can still fold away.
  const [isOpen, setIsOpen] = useState(true);
  const listId = useId();
  if (rows.length === 0) return null;
  return (
    <div className="border-input border-t">
      <button
        type="button"
        aria-expanded={isOpen}
        aria-controls={listId}
        onClick={() => setIsOpen((open) => !open)}
        className="text-scaled-13 flex h-[40px] w-full cursor-pointer items-center justify-between gap-[8px] px-[2px] font-bold pointer-coarse:h-[44px]"
      >
        <span>
          Effects from your gear
          <EffectCount count={rows.length} />
        </span>
        <ChevronDown
          className={cn(
            "h-[16px] w-[16px] transition-transform",
            isOpen && "rotate-180",
          )}
          aria-hidden
        />
      </button>
      {isOpen && <GearEffectsList id={listId} rows={rows} />}
    </div>
  );
}

/** The effects' count under a small character, opening the list elsewhere in the panel. */
export function GearEffectsButton({
  count,
  isOpen,
  controls,
  onToggle,
}: {
  count: number;
  isOpen: boolean;
  /** Id of the list this opens. */
  controls: string;
  onToggle: () => void;
}) {
  if (count === 0) return null;
  return (
    <button
      type="button"
      aria-expanded={isOpen}
      aria-controls={controls}
      aria-label={`Effects from your gear: ${count}`}
      onClick={onToggle}
      className={cn(
        "text-foreground text-scaled-11 leading-scaled-13 relative z-10 flex cursor-pointer items-center font-bold whitespace-nowrap",
        // A finger's height around the small label, without taking that room.
        "before:absolute before:-inset-x-[4px] before:-inset-y-[15px] before:content-['']",
        isOpen && "underline underline-offset-2",
      )}
    >
      Effects
      <EffectCount count={count} isSmall />
    </button>
  );
}

/** One row per effect: the item, what it does, in which battles if not in all, and its slot. */
export function GearEffectsList({ id, rows }: { id?: string; rows: GearEffectRow[] }) {
  return (
    <ul id={id} className="flex flex-col gap-[6px] pb-[4px]">
      {rows.map((row) => {
        const look = applyActiveVariant(row.userItem);
        return (
          <li key={row.key} className="text-scaled-12 flex items-center gap-[8px]">
            <span className="relative h-[24px] w-[24px] shrink-0 overflow-hidden rounded-[6px]">
              <ContentImage
                image={look.image}
                alt=""
                rarity={row.userItem.item.rarity}
                className="h-[24px] w-[24px]"
                hideBorder
              />
            </span>
            <span className="min-w-0 flex-1">
              <span className="font-medium">{row.stat}</span>
              {row.value !== "Yes" && (
                <span
                  className={cn(
                    "ml-[4px] font-bold tabular-nums",
                    row.benefit > 0 && "text-success",
                    row.benefit < 0 && "text-destructive dark:text-red-400",
                  )}
                >
                  {row.value}
                </span>
              )}
              {row.usageNote && (
                <span className="text-muted-foreground ml-[6px]">{row.usageNote}</span>
              )}
            </span>
            <span className="text-muted-foreground shrink-0">{row.slot}</span>
          </li>
        );
      })}
    </ul>
  );
}

function EffectCount({ count, isSmall = false }: { count: number; isSmall?: boolean }) {
  return (
    <span
      className={cn(
        "bg-muted text-muted-foreground text-scaled-11 inline-block rounded-full text-center font-bold",
        isSmall
          ? "leading-scaled-14 ml-[3px] px-[5px]"
          : "ml-[6px] min-w-[20px] px-[6px] leading-5",
      )}
    >
      {count}
    </span>
  );
}

/**
 * The rows of the gear effects list. Gear that battles switch off grants nothing: worn out,
 * or without its bloodline, activated skill or mastery.
 */
export const gearEffectRows = (
  userItems: UserItemWithRelations[],
  wearer: MasteryBuffUser,
  itemSlots: ItemSlotLayout,
) => {
  const worn = userItems.filter(
    (ui) =>
      isActiveWornGear(ui, wearer.bloodlineId) && hasRequiredSkill(ui.item, wearer),
  );
  // Quest, PvP and arena represent the three combinations of allowed gear. Only
  // mastery-gated pieces need to check which other pieces can support them.
  const activeGear = (battleType: BattleType) => {
    const items = worn.filter((ui) =>
      fitsBattleUsage(battleType, ui.item.battleUsageType),
    );
    const owner = { ...wearer, items, isAi: false };
    return new Set(
      items.filter(
        (ui) =>
          !MASTERY_REQUIREMENT_FIELDS.some(([key]) => ui.item[key] != null) ||
          !gearMissingMastery(ui, owner),
      ),
    );
  };
  const pve = activeGear("QUEST");
  const pvp = activeGear("COMBAT");
  const mixed = activeGear("ARENA");
  const enabled = worn.filter((ui) => pve.has(ui) || pvp.has(ui) || mixed.has(ui));
  return passiveGearEffects(
    enabled,
    equipmentLayout(itemSlots),
    wearer.bloodlineId,
  ).map((row) => ({
    ...row,
    usageNote: usageNote(
      pve.has(row.userItem),
      pvp.has(row.userItem),
      mixed.has(row.userItem),
    ),
  }));
};

const usageNote = (pve: boolean, pvp: boolean, mixed: boolean) => {
  if (!mixed) {
    if (pve && pvp) return "Inactive when both PvE and PvP gear apply";
    return pve ? "Only when PvP gear is excluded" : "Only when PvE gear is excluded";
  }
  if (!pve && !pvp) return "Requires PvE and PvP gear";
  if (!pve) return "PvP only";
  if (!pvp) return "PvE only";
  return null;
};

type GearEffectRow = ReturnType<typeof gearEffectRows>[number];
