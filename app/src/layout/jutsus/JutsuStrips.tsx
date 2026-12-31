"use client";

import type { LucideIcon } from "lucide-react";
import { Droplet, LayoutGrid, Star } from "lucide-react";
import { Fragment } from "react";
import { ScrollStrip } from "@/layout/items/ScrollStrip";
import { JUTSU_CLASS_ICONS } from "@/layout/jutsus/jutsuIcons";
import { JUTSU_CATEGORIES, type JutsuCategory } from "@/libs/jutsuSections";
import { cn } from "@/libs/shadui";

/** Which jutsu the list shows: a column at its left, in narrow windows a row to swipe. */
export function JutsuCategoryStrip({
  category,
  onChange,
}: {
  category: JutsuCategory;
  onChange: (category: JutsuCategory) => void;
}) {
  return (
    <fieldset
      aria-label="Category"
      className="flex min-w-0 shrink-0 @max-[600px]:px-[6px]"
    >
      <ScrollStrip
        active={category}
        isUpright
        noun="categories"
        // The arrows stand on the frame. The column is wide enough for the longest word at
        // every text size.
        className="w-full @min-[600px]:w-[calc(72px*var(--font-scale,1))] [&>button]:text-current"
      >
        {JUTSU_CATEGORIES.map(({ id, label }) => (
          <Fragment key={id}>
            {id === "bloodline" && (
              // Between the player's own choices and the kinds of jutsu.
              <span
                aria-hidden
                className="mx-[14px] my-[2px] hidden h-px shrink-0 bg-current/20 @min-[600px]:block"
              />
            )}
            <CategoryButton
              icon={CATEGORY_ICONS[id]}
              label={label}
              isPressed={category === id}
              onClick={() => onChange(id)}
            />
          </Fragment>
        ))}
      </ScrollStrip>
    </fieldset>
  );
}

/**
 * An icon with its word: in the column under it on a card while pressed, in the row beside it
 * on a chip, around which the whole height of the row takes taps.
 */
function CategoryButton({
  icon: Icon,
  label,
  isPressed,
  onClick,
}: {
  icon: LucideIcon;
  label: string;
  isPressed: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      aria-pressed={isPressed}
      onClick={onClick}
      className="group flex h-[44px] shrink-0 cursor-pointer items-center px-[2px] whitespace-nowrap outline-none @min-[600px]:h-auto @min-[600px]:max-h-[calc(56px*var(--font-scale,1))] @min-[600px]:min-h-[44px] @min-[600px]:flex-1 @min-[600px]:items-stretch @min-[600px]:px-0"
    >
      <span
        className={cn(
          "text-scaled-13/16 flex h-[36px] items-center gap-[6px] rounded-[18px] px-[12px] font-bold group-focus-visible:ring-2 group-focus-visible:ring-current group-focus-visible:ring-inset",
          "@min-[600px]:text-scaled-12/14 @min-[600px]:h-auto @min-[600px]:w-full @min-[600px]:flex-col @min-[600px]:justify-center @min-[600px]:gap-[4px] @min-[600px]:rounded-[12px] @min-[600px]:px-0",
          isPressed
            ? "bg-primary text-primary-foreground @min-[600px]:bg-card @min-[600px]:text-card-foreground @min-[600px]:shadow-sm"
            : "bg-current/10 group-hover:bg-current/15 @min-[600px]:bg-transparent @min-[600px]:group-hover:bg-current/10 dark:text-current/80 dark:group-hover:text-current",
        )}
      >
        <Icon
          className="h-[16px] w-[16px] shrink-0 @min-[600px]:h-[20px] @min-[600px]:w-[20px]"
          aria-hidden
        />
        {label}
      </span>
    </button>
  );
}

const CATEGORY_ICONS: Record<JutsuCategory, LucideIcon> = {
  all: LayoutGrid,
  favorites: Star,
  bloodline: Droplet,
  ...JUTSU_CLASS_ICONS,
};
