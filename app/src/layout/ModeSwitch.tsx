"use client";

import type { LucideIcon } from "lucide-react";
import { cn } from "@/libs/shadui";

/**
 * What a page or window shows, as a row of words of which one is raised. Pinned (`onBack`)
 * each is an icon over its word, and the active one leads back up.
 */
export function ModeSwitch<T extends string>({
  modes,
  mode,
  onChange,
  onBack,
  backTo = "top",
  isOnFrame = false,
}: {
  modes: readonly ModeOption<T>[];
  mode: T;
  onChange: (mode: T) => void;
  /** Pinned: the active mode was pressed, which leads to the top of the page. */
  onBack?: () => void;
  /** Where the active mode leads while pinned, for its name. */
  backTo?: string;
  /**
   * Stands on a window's frame, whose colour it takes: no tray, and only the active mode is a
   * card. Beside other tools the narrowest windows have room for the words alone.
   */
  isOnFrame?: boolean;
}) {
  const isPinned = !!onBack;
  return (
    <fieldset
      aria-label="Show"
      className={cn(
        "flex shrink-0 rounded-[12px]",
        !isOnFrame && "bg-muted",
        isPinned || isOnFrame ? "h-[44px]" : "h-[40px] p-[2px] pointer-coarse:h-[48px]",
      )}
    >
      {modes.map(({ value, label, icon: Icon, id }) => (
        <button
          key={value}
          id={id}
          type="button"
          aria-pressed={mode === value}
          aria-label={
            isPinned && mode === value ? `${label}, back to the ${backTo}` : undefined
          }
          onClick={() => {
            if (mode !== value) onChange(value);
            else onBack?.();
          }}
          className={cn(
            "focus-visible:ring-ring flex cursor-pointer items-center justify-center rounded-[10px] whitespace-nowrap outline-none focus-visible:ring-2",
            isPinned
              ? "text-scaled-11/11 relative isolate w-[44px] flex-col gap-[4px] font-bold"
              : isOnFrame
                ? "text-scaled-13 gap-[6px] px-[12px] font-bold @max-[600px]:gap-[4px] @max-[600px]:px-[7px]"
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
                  isOnFrame
                    ? "hover:text-current dark:text-current/80 dark:hover:text-current"
                    : "text-muted-foreground hover:text-foreground",
                  !isPinned && !isOnFrame && "font-medium",
                ),
          )}
        >
          <Icon
            className={cn(
              isPinned ? "h-[17px] w-[17px]" : "h-[15px] w-[15px]",
              isOnFrame && "@max-[28rem]:hidden",
            )}
            aria-hidden
          />
          {label}
        </button>
      ))}
    </fieldset>
  );
}

export interface ModeOption<T extends string> {
  value: T;
  label: string;
  icon: LucideIcon;
  /** What a lesson points at. */
  id?: string;
}
