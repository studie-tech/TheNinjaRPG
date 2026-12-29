import DurabilityBar from "@/layout/DurabilityBar";
import { ART_LABEL } from "@/layout/items/ItemCard";
import { cn } from "@/libs/shadui";

/**
 * What stands on an item's art: its level at the lower left, its stack size at the lower
 * right and, once it has lost durability, its wear as a strip along the bottom edge. A
 * stack of one and unworn gear show nothing.
 */
export function ArtBadges({
  level,
  quantity = 1,
  wear,
  isLarge = false,
}: ArtBadgeProps) {
  const isWorn = !!wear && wear.max > 0 && wear.current < wear.max;
  return (
    <>
      {level !== undefined && (
        <span className={cn(ART_LABEL, "bottom-[7px] left-[6px]")}>Lv {level}</span>
      )}
      {quantity > 1 && (
        <span
          className={cn(
            ART_LABEL,
            "right-[6px] bottom-[7px]",
            isLarge && "text-scaled-12",
          )}
        >
          ×{quantity.toLocaleString()}
        </span>
      )}
      {isWorn && (
        <span className="absolute inset-x-0 bottom-0 z-10 h-[4px] bg-black/50">
          <DurabilityBar
            currentDurability={wear.current}
            maxDurability={wear.max}
            position="bottom"
            size="strip"
          />
          <span className="sr-only">
            {Math.round((wear.current / wear.max) * 100)}% durability,{" "}
          </span>
        </span>
      )}
    </>
  );
}

export interface ArtBadgeProps {
  /** Left out for items without levels, such as consumables. */
  level?: number;
  quantity?: number;
  /** Durability left, for items that can wear. */
  wear?: { current: number; max: number };
  /** On a tile's wide art the stack size is a little larger. */
  isLarge?: boolean;
}
