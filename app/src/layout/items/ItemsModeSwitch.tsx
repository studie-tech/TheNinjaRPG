"use client";

import { House, Sparkles, Swords } from "lucide-react";
import { cn } from "@/libs/shadui";

/**
 * What the Items page shows: the worn gear, the look over it, or, with a home, its storage.
 * It keeps its place at the top left in every mode. Phones pin it once it has scrolled away
 * (`onBack`): there each is an icon over its word, and the active one leads back up.
 */
export function ItemsModeSwitch({
  mode,
  hasHome,
  onChange,
  onBack,
}: {
  mode: ItemsMode;
  hasHome: boolean;
  onChange: (mode: ItemsMode) => void;
  /** Pinned: the active mode was pressed, which leads to the top of the page. */
  onBack?: () => void;
}) {
  const isPinned = !!onBack;
  return (
    <fieldset
      aria-label="Show"
      className={cn(
        "bg-muted flex shrink-0 rounded-[12px]",
        isPinned ? "h-[44px]" : "h-[40px] p-[2px] pointer-coarse:h-[48px]",
      )}
    >
      {MODES.filter((entry) => hasHome || entry.value !== "home").map(
        ({ value, label, icon: Icon }) => (
          <button
            key={value}
            type="button"
            aria-pressed={mode === value}
            aria-label={
              isPinned && mode === value
                ? `${label}, back to the ${value === "gear" ? "full view" : "top"}`
                : undefined
            }
            onClick={() => {
              if (mode !== value) onChange(value);
              else onBack?.();
            }}
            className={cn(
              "focus-visible:ring-ring flex cursor-pointer items-center justify-center rounded-[10px] whitespace-nowrap outline-none focus-visible:ring-2",
              isPinned
                ? "text-scaled-11/11 relative isolate w-[44px] flex-col gap-[4px] font-bold"
                : "text-scaled-13 gap-[6px] px-[13px] @max-[26rem]:px-[8px]",
              mode === value
                ? cn(
                    "text-foreground font-bold",
                    // Pinned, the whole height takes taps around the marked face.
                    isPinned
                      ? "before:bg-card before:absolute before:inset-[2px] before:-z-10 before:rounded-[10px] before:shadow-sm"
                      : "bg-card shadow-sm",
                  )
                : cn(
                    "text-muted-foreground hover:text-foreground",
                    !isPinned && "font-medium",
                  ),
            )}
          >
            <Icon
              className={isPinned ? "h-[17px] w-[17px]" : "h-[15px] w-[15px]"}
              aria-hidden
            />
            {label}
          </button>
        ),
      )}
    </fieldset>
  );
}

const MODES = [
  { value: "gear", label: "Gear", icon: Swords },
  { value: "look", label: "Look", icon: Sparkles },
  { value: "home", label: "Home", icon: House },
] as const;

export type ItemsMode = (typeof MODES)[number]["value"];
