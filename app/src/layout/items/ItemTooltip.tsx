"use client";

import { Lock } from "lucide-react";
import type { UserItemWithRelations } from "@/drizzle/schema";
import { kindLabel, rarityLabel } from "@/layout/items/ItemCard";
import { RyoAmount } from "@/layout/items/RyoAmount";
import { StatTone } from "@/layout/items/StatTone";
import {
  applyActiveVariant,
  cosmeticSlotsForItem,
  finishedImbuementItems,
  showsItemLevelBadge,
} from "@/libs/item";
import { shownEffectRows, showsDurability, wornComparisons } from "@/libs/itemStats";
import { characterSlotName, fittingSlots, itemPlaceName } from "@/libs/itemsPage";
import { cn } from "@/libs/shadui";

/**
 * The summary shown while the pointer rests on a backpack item: name and level, kind and
 * slot, its effects, how it differs from what it would replace, wear, and its sale value.
 * Clicking the item opens the full card.
 */
export function ItemTooltip({ userItem, carried, sellPrice }: ItemTooltipProps) {
  const { item } = userItem;
  const look = applyActiveVariant(userItem);
  const rows = shownEffectRows(userItem);
  // Battles skip the imbuements of an item that no longer allows them.
  const imbuements = item.canBeImbued ? finishedImbuementItems(userItem) : [];
  const compares = wornComparisons(userItem, carried).flatMap(
    ({ slot, worn, stats }) =>
      worn
        ? [{ slot, worn, differences: stats.filter((stat) => stat.change !== "same") }]
        : [],
  );
  const durability = showsDurability(userItem)
    ? Math.round((userItem.durability / item.maxDurability) * 100)
    : null;
  // A cosmetic has its place in the wardrobe, and a worn item has one whatever it fits.
  const isPlaced =
    item.itemType === "COSMETIC" || userItem.equipped !== "NONE"
      ? cosmeticSlotsForItem(item).length > 0
      : fittingSlots(item).length > 0;
  return (
    <div className="flex w-[270px] flex-col gap-[8px] text-left">
      <div className="flex flex-col gap-px">
        <p className="flex items-baseline justify-between gap-[8px]">
          <span
            className={cn(
              "text-scaled-15 leading-tight font-bold",
              RARITY_TEXT[item.rarity],
            )}
          >
            {userItem.isFavorite && (
              <>
                <span aria-hidden>★ </span>
                <span className="sr-only">Favorite: </span>
              </>
            )}
            {look.name}
          </span>
          {showsItemLevelBadge(item) && (
            <span className="text-scaled-12 shrink-0 font-semibold text-white/70">
              Lv {userItem.level}
            </span>
          )}
        </p>
        <p className="text-scaled-12.5 flex items-baseline justify-between gap-[8px]">
          <span>
            <span className={cn("font-semibold", RARITY_TEXT[item.rarity])}>
              {rarityLabel[item.rarity]}
            </span>{" "}
            <span className="text-white/85">{kindLabel(userItem)}</span>
          </span>
          {/* The kind of an accessory or keystone already says where it goes. */}
          {isPlaced && itemPlaceName(item) !== kindLabel(userItem) && (
            <span className="shrink-0 text-white/60">{itemPlaceName(item)}</span>
          )}
        </p>
      </div>
      {rows.length > 0 && (
        <div className="flex flex-col gap-[2px]">
          {rows.map((row) => (
            <p
              key={row.key}
              className="text-scaled-13 flex items-baseline justify-between gap-[8px]"
            >
              <span>{row.stat}</span>
              <span className="text-right font-bold">{row.value}</span>
            </p>
          ))}
        </div>
      )}
      {imbuements.map((imbuement, index) => (
        // Two crystals of one kind can sit in the same item.
        <p
          key={`${imbuement.name}-${index}`}
          className="text-scaled-12.5 text-white/85"
        >
          Imbued with {imbuement.name}
        </p>
      ))}
      {compares.map(({ slot, worn, differences }) => (
        <div
          key={slot}
          className="flex flex-col gap-[2px] border-t border-white/15 pt-[6px]"
        >
          <p className="text-scaled-12 flex items-center gap-[6px] text-white/60">
            vs{" "}
            <strong className="font-semibold text-[#f6ead6]">
              {applyActiveVariant(worn).name}
            </strong>
            <span className="text-scaled-10.5 rounded-[6px] bg-white/10 px-[6px] leading-4 font-semibold">
              {characterSlotName(slot)}
            </span>
          </p>
          {/* Every difference shows, losses too: what the worn item gives, then this one. */}
          {differences.map((stat) => (
            <p
              key={stat.key}
              className="text-scaled-12.5 flex items-baseline justify-between gap-[8px]"
            >
              <span>{stat.label}</span>
              <span className="text-right">
                <span className="text-white/60">{stat.worn ?? "None"}</span>
                <span aria-hidden> → </span>
                <span className="sr-only"> to </span>
                <span className="font-bold">
                  <StatTone tone={stat.tone} isOnDark>
                    {stat.value ?? "None"}
                  </StatTone>
                </span>
              </span>
            </p>
          ))}
          {differences.length === 0 && (
            <p className="text-scaled-12.5 text-white/85">The same stats</p>
          )}
        </div>
      ))}
      {durability !== null && (
        <div className="text-scaled-11.5 flex items-center gap-[8px] text-white/60">
          <span>Durability</span>
          <span className="h-[5px] flex-1 overflow-hidden rounded-full bg-white/15">
            <span
              className={cn(
                "block h-full rounded-full",
                durability < 25
                  ? "bg-red-400"
                  : durability < 50
                    ? "bg-orange-300"
                    : "bg-green-400",
              )}
              style={{ width: `${durability}%` }}
            />
          </span>
          <span className="font-semibold text-[#f6ead6] tabular-nums">
            {durability}%
          </span>
        </div>
      )}
      {(!item.canBeTraded || sellPrice !== undefined) && (
        <div className="flex items-center justify-between gap-[8px] border-t border-white/15 pt-[8px]">
          <span>
            {!item.canBeTraded && (
              <span className="text-scaled-11 leading-scaled-17 inline-flex items-center gap-[4px] rounded-[6px] bg-white/10 px-[6px] text-white/75">
                <Lock className="h-[11px] w-[11px]" aria-hidden />
                Untradeable
              </span>
            )}
          </span>
          {sellPrice !== undefined && (
            <RyoAmount
              amount={sellPrice}
              label="Sells for"
              className="text-scaled-13 text-amber-200"
            />
          )}
        </div>
      )}
    </div>
  );
}

/** Rarity colours readable on the dark summary. */
const RARITY_TEXT: Record<UserItemWithRelations["item"]["rarity"], string> = {
  COMMON: "text-slate-200",
  RARE: "text-blue-300",
  EPIC: "text-violet-300",
  LEGENDARY: "text-amber-300",
};

interface ItemTooltipProps {
  userItem: UserItemWithRelations;
  /** Every carried item, for the worn items it would replace. */
  carried: UserItemWithRelations[];
  /** What selling the whole stack gives, when it can be sold. */
  sellPrice?: number;
}
