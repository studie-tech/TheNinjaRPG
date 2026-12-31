"use client";

import { ChevronUp } from "lucide-react";
import type React from "react";
import { useEffect, useRef } from "react";
import type { UserJutsuWithRelations } from "@/drizzle/schema";
import { useJutsuDrag } from "@/hooks/useJutsuDrag";
import { useSecondPressGuard } from "@/hooks/useSecondPressGuard";
import { resetSheetPull, useSheetPull } from "@/hooks/useSheetPull";
import Image from "@/layout/Image";
import { THIN_SCROLL } from "@/layout/items/controls";
import { SheetHandle } from "@/layout/SheetHandle";
import { cn } from "@/libs/shadui";
import { getTabStops } from "@/utils/dom";

/**
 * Where the loadout stands: the foot of a wide window, and in a narrow one a sheet over the
 * list's lower part. That one comes up when it is opened, and for as long as a jutsu is
 * dragged, when the list above it stays in reach; a pull down closes it. The loadout is
 * there all the time, so a drag has its places at once and a dialog opened from it outlives a
 * turned phone.
 */
export function JutsuLoadoutSheet({
  isNarrow,
  isOpen,
  isChoosing,
  onClose,
  children,
}: {
  isNarrow: boolean;
  /** The player opened it, or has to choose a place; only in narrow windows. */
  isOpen: boolean;
  /** A place is being chosen, whose question takes the focus to the slots. */
  isChoosing: boolean;
  onClose: () => void;
  children: React.ReactNode;
}) {
  const panelRef = useRef<HTMLDivElement>(null);
  const isDragging = useJutsuDrag((drag) => !!drag.jutsuId);
  const isShown = !isNarrow || isOpen || isDragging;
  // A long press on a slot drags its jutsu instead.
  const pull = useSheetPull({
    canPull: () => isNarrow && isOpen && !isDragging,
    onClose,
  });

  // It comes up over the line that opens it, where a double tap would press a slot.
  const secondPressGuard = useSecondPressGuard(isOpen, isNarrow);

  /** Tab goes round in the open sheet, as what it covers is out of reach. */
  const keepFocus = (event: React.KeyboardEvent<HTMLElement>) => {
    const { key, shiftKey, target, currentTarget } = event;
    if (key !== "Tab" || isDragging) return;
    // Menus opened from it stand elsewhere in the page and look after the key themselves.
    if (!currentTarget.contains(target as Node)) return;
    const stops = getTabStops(currentTarget);
    const [first, last] = [stops[0], stops[stops.length - 1]];
    const isAtEnd = shiftKey
      ? target === first || target === currentTarget
      : target === last;
    if (!isAtEnd) return;
    event.preventDefault();
    (shiftKey ? last : first)?.focus();
  };

  const wasOpenRef = useRef(false);
  useEffect(() => {
    const wasOpen = wasOpenRef.current;
    wasOpenRef.current = isOpen;
    const panel = panelRef.current;
    if (!panel || wasOpen === isOpen) return;
    resetSheetPull(panel);
    if (isOpen) {
      if (!isChoosing) panel.focus();
      return;
    }
    // Whatever closed it may have taken the focus elsewhere already.
    const active = document.activeElement;
    if (active !== document.body && !panel.contains(active)) return;
    panel
      .closest("[data-jutsu-window]")
      ?.querySelector<HTMLElement>("[data-jutsu-loadout-line]")
      ?.focus({ preventScroll: true });
  }, [isOpen, isChoosing]);

  return (
    <div
      className={cn(
        "shrink-0",
        isNarrow &&
          "pointer-events-none absolute inset-0 z-40 flex flex-col justify-end",
      )}
    >
      {isOpen && !isDragging && (
        <div
          aria-hidden
          data-jutsu-sheet-shade
          onClick={onClose}
          className="animate-in fade-in-0 pointer-events-auto absolute inset-0 bg-black/60 motion-reduce:animate-none"
        />
      )}
      <div
        ref={panelRef}
        {...pull}
        {...secondPressGuard}
        {...(isOpen && {
          role: "dialog",
          "aria-label": "Loadout",
          onKeyDown: keepFocus,
        })}
        tabIndex={isNarrow ? -1 : undefined}
        style={{ visibility: isShown ? undefined : "hidden" }}
        className={cn(
          isNarrow &&
            // Its first line starts below the handle.
            "bg-card text-card-foreground pointer-events-auto relative max-h-[calc(100%-56px)] overflow-y-auto overscroll-contain rounded-t-[18px] pt-[8px] shadow-[0_-8px_30px_rgb(0_0_0/0.35)] outline-none",
          isNarrow && THIN_SCROLL,
          // Without a transition it is visible, and can take the focus, from the first moment.
          isNarrow &&
            isShown &&
            "animate-in slide-in-from-bottom-8 fade-in-0 transition-none duration-150 motion-reduce:animate-none",
        )}
      >
        {isNarrow && <SheetHandle />}
        {children}
      </div>
    </div>
  );
}

/**
 * Everything of the window beside the loadout. An open sheet takes it out of reach, except
 * while a jutsu is dragged out of it onto the list.
 */
export function JutsuSheetBackground({
  isCovered,
  children,
}: {
  isCovered: boolean;
  children: React.ReactNode;
}) {
  const isDragging = useJutsuDrag((drag) => !!drag.jutsuId);
  return (
    <div inert={isCovered && !isDragging} className="flex min-h-0 flex-1 flex-col">
      {children}
    </div>
  );
}

/** The loadout in one line at the foot of a narrow window, which opens its sheet. */
export function JutsuLoadoutLine({
  equipped,
  count,
  maxEquip,
  isOpen,
  onOpen,
}: {
  /** The equipped jutsu this player may see, in the order of the loadout. */
  equipped: UserJutsuWithRelations[];
  /** How many places are taken; undefined until that is known. */
  count: number | undefined;
  maxEquip: number;
  isOpen: boolean;
  onOpen: () => void;
}) {
  return (
    <button
      type="button"
      data-jutsu-bar
      data-jutsu-loadout-line
      aria-haspopup="dialog"
      aria-expanded={isOpen}
      aria-label={
        count === undefined ? "Loadout" : `Loadout, ${count} of ${maxEquip} equipped`
      }
      onClick={onOpen}
      className="text-scaled-13/18 flex h-[54px] w-full shrink-0 cursor-pointer items-center gap-[10px] border-t border-current/15 px-[12px] text-left font-bold outline-none hover:bg-current/5 focus-visible:ring-2 focus-visible:ring-current focus-visible:ring-inset"
    >
      <span className="tabular-nums">
        {count === undefined ? "Loadout" : `${count}/${maxEquip} equipped`}
      </span>
      <span className="ml-auto flex">
        {equipped.slice(0, LINE_PICTURES).map(({ jutsuId, jutsu }) => (
          <Image
            key={jutsuId}
            src={jutsu.image}
            alt=""
            width={96}
            height={96}
            className="bg-muted border-card -ml-[8px] h-[32px] w-[32px] rounded-[8px] border-2 object-cover first:ml-0"
          />
        ))}
      </span>
      <ChevronUp className="h-[20px] w-[20px] shrink-0" aria-hidden />
    </button>
  );
}

/** How many pictures the line has room for. */
const LINE_PICTURES = 6;
