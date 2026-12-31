"use client";

import { ChevronUp, Lock } from "lucide-react";
import type React from "react";
import { useEffect, useRef } from "react";
import type { UserJutsuWithRelations } from "@/drizzle/schema";
import { useJutsuDrag } from "@/hooks/useJutsuDrag";
import { resetSheet, useSheetPull } from "@/hooks/useSheetPull";
import Image from "@/layout/Image";
import { THIN_SCROLL } from "@/layout/items/controls";
import { JutsuListDrop } from "@/layout/jutsus/JutsuDragFollower";
import { SheetHandle } from "@/layout/SheetHandle";
import type { JutsuLocks } from "@/libs/jutsuRequirements";
import { cn } from "@/libs/shadui";
import { getTabStops } from "@/utils/dom";

/**
 * Where the loadout stands: the foot of a wide window, and in a narrow one a sheet over its
 * lower part, which on low screens leaves little of the window in view. That one comes up when
 * it is opened, at its top, and for as long as a jutsu is dragged; a pull down closes it. A
 * jutsu dragged out of one of its places can be let go anywhere above it. The loadout is there
 * all the time, so a drag has its places at once and a dialog opened from it outlives a turned
 * phone.
 */
export function JutsuLoadoutSheet({
  isNarrow,
  isOpen,
  onClose,
  children,
}: {
  isNarrow: boolean;
  /** The player opened it, or has to choose a place; only in narrow windows. */
  isOpen: boolean;
  onClose: () => void;
  children: React.ReactNode;
}) {
  const isDragging = useJutsuDrag((drag) => !!drag.jutsuId);
  const isShown = !isNarrow || isOpen || isDragging;
  // A long press on a slot drags its jutsu instead.
  const { sheet, ...pull } = useSheetPull({
    canPull: () => isNarrow && isOpen && !isDragging,
    onClose,
  });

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
    if (!sheet || wasOpenRef.current === isOpen) return;
    wasOpenRef.current = isOpen;
    resetSheet(sheet);
    // The question for a place takes the focus on to the slots.
    if (isOpen) return sheet.focus();
    // Whatever closed it may have taken the focus elsewhere already.
    const active = document.activeElement;
    if (active === document.body || sheet.contains(active)) focusLoadoutLine(sheet);
  }, [isOpen, sheet]);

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
      {isNarrow && (
        <div className="relative min-h-0 flex-1">
          <JutsuListDrop />
        </div>
      )}
      <div
        {...pull}
        {...(isOpen && {
          role: "dialog",
          "aria-label": "Loadout",
          onKeyDown: keepFocus,
        })}
        tabIndex={isNarrow ? -1 : undefined}
        style={{ visibility: isShown ? undefined : "hidden" }}
        className={cn(
          isNarrow &&
            // The sector layout has a limit of its own for the dialogs of the page. What the
            // focus goes to stays clear of the first row, which does not scroll.
            "bg-card text-card-foreground pointer-events-auto relative max-h-[calc(100%-56px)]! scroll-pt-[calc(24px+60px*var(--font-scale,1))] overflow-y-auto overscroll-contain rounded-t-[18px] shadow-[0_-8px_30px_rgb(0_0_0/0.35)] outline-none",
          isNarrow && THIN_SCROLL,
          // Without a transition it is visible, and can take the focus, from the first moment.
          isNarrow &&
            isShown &&
            "animate-in slide-in-from-bottom-8 fade-in-0 transition-none duration-150 motion-reduce:animate-none",
        )}
      >
        {isNarrow && (
          <div data-sheet-head className="sticky top-0 z-20">
            <SheetHandle />
          </div>
        )}
        {children}
      </div>
    </div>
  );
}

/** Gives the focus to the line that stands for the closed sheet, from anywhere in its window. */
export const focusLoadoutLine = (inside: HTMLElement | null) =>
  inside
    ?.closest("[data-jutsu-window]")
    ?.querySelector<HTMLElement>("[data-jutsu-loadout-line]")
    ?.focus({ preventScroll: true });

/**
 * Everything of the window beside the loadout. An open sheet takes it out of reach, except
 * while a jutsu is dragged. What a narrow window still shows of it above the sheet, with or
 * without a part of the list, takes a jutsu out of the loadout.
 */
export function JutsuSheetBackground({
  isNarrow,
  isCovered,
  children,
}: {
  isNarrow: boolean;
  isCovered: boolean;
  children: React.ReactNode;
}) {
  const isDragging = useJutsuDrag((drag) => !!drag.jutsuId);
  const isFromSlot = useJutsuDrag((drag) => drag.from === "slot");
  return (
    <div
      inert={isCovered && !isDragging}
      data-jutsu-list-area={isNarrow && isFromSlot ? "" : undefined}
      className="flex min-h-0 flex-1 flex-col"
    >
      {children}
    </div>
  );
}

/** The loadout in one line at the foot of a narrow window, which opens its sheet. */
export function JutsuLoadoutLine({
  equipped,
  count,
  maxEquip,
  locks,
  isOpen,
  onOpen,
}: {
  /** The equipped jutsu this player may see, in the order of the loadout. */
  equipped: UserJutsuWithRelations[];
  /** How many places are taken; undefined until that is known. */
  count: number | undefined;
  maxEquip: number;
  /** What cannot be used now; undefined until that is known. */
  locks: JutsuLocks | undefined;
  isOpen: boolean;
  onOpen: () => void;
}) {
  const lockedCount = equipped.filter(({ jutsuId }) => locks?.has(jutsuId)).length;
  const name = [
    "Loadout",
    count !== undefined && `${count} of ${maxEquip} equipped`,
    lockedCount > 0 && `${lockedCount} cannot be used now`,
  ];
  return (
    <button
      type="button"
      data-jutsu-bar
      data-jutsu-loadout-line
      aria-haspopup="dialog"
      aria-expanded={isOpen}
      aria-label={name.filter(Boolean).join(", ")}
      onClick={onOpen}
      className="text-scaled-13/18 flex h-[54px] w-full shrink-0 cursor-pointer items-center gap-[10px] border-t border-current/15 px-[12px] text-left font-bold outline-none hover:bg-current/5 focus-visible:ring-2 focus-visible:ring-current focus-visible:ring-inset"
    >
      <span className="shrink-0 whitespace-nowrap tabular-nums">
        {count === undefined ? "Loadout" : `${count}/${maxEquip} equipped`}
      </span>
      {lockedCount > 0 && (
        <span className="flex shrink-0 items-center gap-[3px] tabular-nums">
          <Lock className="h-[15px] w-[15px] shrink-0" aria-hidden />
          {lockedCount}
        </span>
      )}
      {/* One that does not fit beside the words goes to a second row, out of view. */}
      <span className="flex h-[32px] min-w-0 flex-1 flex-wrap justify-end overflow-hidden">
        {equipped.slice(0, LINE_PICTURES).map(({ jutsuId, jutsu }) => (
          <Image
            key={jutsuId}
            src={jutsu.image}
            alt=""
            width={96}
            height={96}
            className={cn(
              "bg-muted border-card -ml-[8px] h-[32px] w-[32px] rounded-[8px] border-2 object-cover first:ml-0",
              locks?.has(jutsuId) && "grayscale",
            )}
          />
        ))}
      </span>
      <ChevronUp className="h-[20px] w-[20px] shrink-0" aria-hidden />
    </button>
  );
}

/** How many pictures the line shows at most. */
const LINE_PICTURES = 6;
