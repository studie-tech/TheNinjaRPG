"use client";

import type { LucideIcon } from "lucide-react";
import {
  Biohazard,
  ChevronsUp,
  Droplet,
  HandFist,
  LayoutGrid,
  Link as LinkIcon,
  Lock,
  Shield,
  Sparkles,
  Star,
  Sword,
  Swords,
  Users,
  Wind,
} from "lucide-react";
import { ScrollStrip } from "@/layout/items/ScrollStrip";
import { JUTSU_EFFECT_GROUPS, type JutsuEffectGroup } from "@/libs/jutsuDisplay";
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
    <fieldset aria-label="Category" className="flex min-w-0 shrink-0">
      <ScrollStrip
        active={category}
        isUpright
        noun="categories"
        // The arrows stand on the dark frame.
        className={cn("w-full [&>button]:text-current", STRIP_WIDTH)}
      >
        {JUTSU_CATEGORIES.map(({ id, label }) => (
          <StripButton
            key={id}
            icon={CATEGORY_ICONS[id]}
            label={label}
            isPressed={category === id}
            onClick={() => onChange(id)}
          />
        ))}
      </ScrollStrip>
    </fieldset>
  );
}

/** What the listed jutsu have to do, at the right of a wide list; the chosen one clears. */
export function JutsuGroupStrip({
  group,
  onChange,
}: {
  group: JutsuEffectGroup | null;
  onChange: (group: JutsuEffectGroup | null) => void;
}) {
  return (
    <fieldset
      aria-label="What it does"
      className={cn(
        "hidden min-h-0 shrink-0 [scrollbar-width:none] flex-col gap-[4px] overflow-y-auto @min-[600px]:flex [&::-webkit-scrollbar]:hidden",
        STRIP_WIDTH,
      )}
    >
      {JUTSU_EFFECT_GROUPS.map((name) => (
        <StripButton
          key={name}
          icon={GROUP_ICONS[name]}
          label={name}
          isPressed={group === name}
          onClick={() => onChange(group === name ? null : name)}
        />
      ))}
    </fieldset>
  );
}

/** An icon over its word; the pressed one is filled and has a bar at the edge. */
function StripButton({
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
      className={cn(
        "text-scaled-11.5/12 relative flex h-[50px] min-w-[64px] shrink-0 cursor-pointer flex-col items-center justify-center gap-[4px] px-[4px] font-semibold whitespace-nowrap outline-none focus-visible:ring-2 focus-visible:ring-current focus-visible:ring-inset @min-[600px]:h-auto @min-[600px]:max-h-[62px] @min-[600px]:min-h-[44px] @min-[600px]:min-w-0 @min-[600px]:flex-1 @min-[600px]:px-0",
        isPressed
          ? "bg-primary text-primary-foreground after:absolute after:inset-x-0 after:bottom-0 after:h-[3px] after:bg-current @min-[600px]:after:inset-y-0 @min-[600px]:after:right-auto @min-[600px]:after:h-auto @min-[600px]:after:w-[3px]"
          : "text-white/75 hover:text-white",
      )}
    >
      <Icon className="h-[19px] w-[19px] shrink-0" aria-hidden />
      {label}
    </button>
  );
}

/** Wide enough for the longest word at every text size. */
const STRIP_WIDTH = "@min-[600px]:w-[calc(66px*var(--font-scale,1))]";

const CATEGORY_ICONS: Record<JutsuCategory, LucideIcon> = {
  all: LayoutGrid,
  favorites: Star,
  bloodline: Droplet,
  Ninjutsu: Wind,
  Genjutsu: Sparkles,
  Taijutsu: HandFist,
  Bukijutsu: Sword,
  locked: Lock,
};

const GROUP_ICONS: Record<JutsuEffectGroup, LucideIcon> = {
  Damage: Swords,
  Guard: Shield,
  Boost: ChevronsUp,
  Weaken: Biohazard,
  Control: LinkIcon,
  Summon: Users,
};
