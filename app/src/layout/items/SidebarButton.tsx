"use client";

import type { LucideIcon } from "lucide-react";
import {
  Boxes,
  Diamond,
  FlaskConical,
  Gem,
  KeyRound,
  Lamp,
  Layers,
  LayoutGrid,
  Shapes,
  Shield,
  Shirt,
  Soup,
  Sparkles,
  Star,
  Swords,
  Wheat,
  Wrench,
} from "lucide-react";
import type React from "react";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import type { ItemType } from "@/drizzle/constants";
import { CHOSEN } from "@/layout/items/controls";
import { cn } from "@/libs/shadui";

/**
 * One button of the type strip: its icon over how many items it shows, with the name as a
 * tooltip and in the accessible name. The first, which shows everything, says All. Pressing
 * a button changes only its colours and outline, so nothing in the strip shifts, and the
 * tooltip stands beside the strip, clear of the other buttons.
 */
export function SidebarButton({
  icon: Icon,
  label,
  count,
  isAll = false,
  isPressed,
  onClick,
}: SidebarButtonProps) {
  const [tooltipSide, setTooltipSide] = useState<"top" | "right">("right");
  // The strip is a column or a row by its container's width, which only CSS knows.
  const placeTooltip = ({ currentTarget }: React.SyntheticEvent<HTMLElement>) => {
    const strip = currentTarget.parentElement;
    const isRow = !!strip && getComputedStyle(strip).flexDirection !== "column";
    setTooltipSide(isRow ? "top" : "right");
  };
  return (
    <TooltipProvider delayDuration={50}>
      <Tooltip>
        <TooltipTrigger asChild onPointerEnter={placeTooltip} onFocus={placeTooltip}>
          <Button
            type="button"
            variant="ghost"
            aria-pressed={isPressed}
            aria-label={`${label}, ${count}`}
            onClick={onClick}
            className={cn(
              "text-muted-foreground hover:text-foreground text-scaled-11/11 h-[50px] w-[48px] shrink-0 flex-col gap-[5px] rounded-[12px] p-0 font-semibold tabular-nums @min-[600px]:w-[44px]",
              isPressed && CHOSEN,
            )}
          >
            <Icon className="size-[20px]" aria-hidden />
            {isAll ? "All" : count}
          </Button>
        </TooltipTrigger>
        <TooltipContent side={tooltipSide}>{label}</TooltipContent>
      </Tooltip>
    </TooltipProvider>
  );
}

/** Icons of the backpack's item-type filters. */
export const FILTER_ICONS: Record<
  ItemType | "ALL" | "NEEDS_REPAIR" | "FAVORITES" | "NEW",
  LucideIcon
> = {
  ALL: LayoutGrid,
  FAVORITES: Star,
  NEW: Sparkles,
  WEAPON: Swords,
  CONSUMABLE: FlaskConical,
  ARMOR: Shield,
  ACCESSORY: Gem,
  MATERIAL: Boxes,
  COOKING: Wheat,
  MEAL: Soup,
  KEYSTONE: KeyRound,
  CRYSTAL: Diamond,
  FURNITURE: Lamp,
  COSMETIC: Shirt,
  CARD: Layers,
  OTHER: Shapes,
  NEEDS_REPAIR: Wrench,
};

interface SidebarButtonProps {
  icon: LucideIcon;
  label: string;
  count: number;
  /** Shows everything, so it says All instead of a count. */
  isAll?: boolean;
  isPressed: boolean;
  onClick: () => void;
}
