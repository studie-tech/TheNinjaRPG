"use client";

import { X } from "lucide-react";
import { type RefObject, useId } from "react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  CHOICE,
  FLAT,
  GROUP_TITLE,
  RAISED,
  TRAY,
  WINDOW,
  WINDOW_BODY,
  WINDOW_FOOT,
} from "@/layout/items/controls";
import { JutsuFilterFields, type JutsuFilteringState } from "@/layout/JutsuFiltering";
import { JUTSU_EFFECT_GROUPS, type JutsuEffectGroup } from "@/libs/jutsuDisplay";
import { cn } from "@/libs/shadui";

/**
 * Every filter of the jutsu list in one window: what a jutsu does, then all other fields
 * and exclusions. Each choice changes the list at once.
 */
export function JutsuFilterWindow({
  state,
  group,
  onGroup,
  onClear,
  shownCount,
  hasMore,
  onClose,
  returnFocusRef,
}: {
  state: JutsuFilteringState;
  group: JutsuEffectGroup | null;
  onGroup: (group: JutsuEffectGroup | null) => void;
  onClear: () => void;
  shownCount: number;
  /** Further jutsu are still to be loaded. */
  hasMore: boolean;
  onClose: () => void;
  /** Has the focus again once the window is closed. */
  returnFocusRef: RefObject<HTMLElement | null>;
}) {
  const id = useId();
  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent
        className={WINDOW}
        showCloseButton={false}
        onCloseAutoFocus={(event) => {
          event.preventDefault();
          returnFocusRef.current?.focus();
        }}
        // The window itself takes the focus, so no choice opens with a focus ring.
        onOpenAutoFocus={(event) => {
          event.preventDefault();
          (event.currentTarget as HTMLElement | null)?.focus();
        }}
      >
        <div className="flex h-[32px] shrink-0 items-center">
          <DialogTitle className="text-scaled-18/22 font-bold tracking-normal">
            Filter
          </DialogTitle>
          <DialogClose asChild>
            <Button
              variant="ghost"
              size="icon"
              aria-label="Close"
              className="text-foreground -mr-[12px] ml-auto h-[44px] w-[44px] rounded-[12px]"
            >
              <X className="h-[20px] w-[20px]" aria-hidden />
            </Button>
          </DialogClose>
        </div>
        <DialogDescription className="sr-only">
          Choices change the list at once.
        </DialogDescription>
        <div className={cn(WINDOW_BODY, "pb-[14px]")}>
          <h3 id={`${id}-group`} className={cn(GROUP_TITLE, "mt-[8px]")}>
            What it does
          </h3>
          <fieldset
            aria-labelledby={`${id}-group`}
            className={cn(TRAY, "grid grid-cols-3 gap-[2px]")}
          >
            {JUTSU_EFFECT_GROUPS.map((name) => (
              <button
                key={name}
                type="button"
                aria-pressed={group === name}
                onClick={() => onGroup(group === name ? null : name)}
                className={cn(
                  CHOICE,
                  "justify-center px-[4px]",
                  group === name ? RAISED : FLAT,
                )}
              >
                {name}
              </button>
            ))}
          </fieldset>
          <h3 className={GROUP_TITLE}>More filters</h3>
          <JutsuFilterFields state={state} />
        </div>
        <div className={WINDOW_FOOT}>
          <Button variant="outline" className="bg-card" onClick={onClear}>
            Clear
          </Button>
          <Button onClick={onClose}>
            <span aria-live="polite">
              {shownCount > 0
                ? `Show ${shownCount}${hasMore ? "+" : ""} jutsu`
                : hasMore
                  ? "Show jutsu"
                  : "No jutsu match"}
            </span>
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
