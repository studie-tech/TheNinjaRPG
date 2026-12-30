"use client";

import type { RefObject } from "react";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { usePortalContainer } from "@/components/ui/portal-container";
import type { Jutsu } from "@/drizzle/schema";
import { useJutsuDrag } from "@/hooks/useJutsuDrag";
import { DARK_SURFACE } from "@/layout/items/controls";
import { JUTSU_MARK_ICONS } from "@/layout/jutsus/jutsuIcons";
import { getJutsuUse } from "@/libs/jutsuDetails";
import { compareJutsuEffects, fillJutsuSentence } from "@/libs/jutsuDisplay";
import type { JutsuRequirementFailure } from "@/libs/jutsuRequirements";
import { cn } from "@/libs/shadui";
import { clamp } from "@/utils/math";
import { stripHtmlPreview } from "@/utils/string";

/**
 * The jutsu the mouse rests on in a few words, right under its picture and so mostly over
 * its own name. It is gone as soon as the mouse goes on, so it is never in the way of the
 * next one. The keyboard and touch have the details, so only a mouse opens it.
 */
export function JutsuHoverSummary({
  frameRef,
  openId,
  find,
}: {
  /** The window with the tiles and slots. */
  frameRef: RefObject<HTMLElement | null>;
  /** The opened jutsu, whose details say the same. */
  openId: string | null;
  find: (jutsuId: string) => SummarizedJutsu | undefined;
}) {
  const container = usePortalContainer();
  const boxRef = useRef<HTMLDivElement>(null);
  const isDragging = useJutsuDrag((drag) => !!drag.jutsuId);
  const [pointed, setPointed] = useState<Pointed | null>(null);

  useEffect(() => {
    const frame = frameRef.current;
    if (!frame) return;
    return watchPointed(frame, setPointed);
  }, [frameRef]);

  const shown =
    pointed && !isDragging && pointed.jutsuId !== openId
      ? find(pointed.jutsuId)
      : undefined;

  // Its size follows its text, so it is placed once that is there and before it shows.
  useLayoutEffect(() => {
    const box = boxRef.current;
    const frame = frameRef.current;
    if (!box || !frame || !pointed) return;
    const { left, top } = placeUnder(frame, pointed.target, box);
    box.style.left = `${left}px`;
    box.style.top = `${top}px`;
  });

  if (!shown) return null;
  return createPortal(
    <div
      ref={boxRef}
      role="tooltip"
      className={cn(
        DARK_SURFACE,
        "animate-in fade-in-0 pointer-events-none fixed z-50 w-max max-w-[230px] rounded-[10px] border px-[10px] py-[8px] shadow-lg motion-reduce:animate-none",
      )}
    >
      <Summary {...shown} />
    </div>,
    container ?? document.body,
  );
}

function Summary({ jutsu, level, lock }: SummarizedJutsu) {
  const effects = compareJutsuEffects(jutsu, level || 1, null);
  return (
    <div className="text-scaled-12/16 flex flex-col gap-[3px]">
      <p className="text-scaled-13/17 font-bold">{jutsu.name}</p>
      {effects.map((row) => {
        const Icon = JUTSU_MARK_ICONS[row.mark];
        return (
          <p key={row.key} className="flex items-start gap-[6px]">
            <Icon
              className="mt-[2px] h-[12px] w-[12px] shrink-0 text-white/70"
              aria-hidden
            />
            {fillJutsuSentence(row)}
          </p>
        );
      })}
      {effects.length === 0 && (
        <p className="line-clamp-2">{stripHtmlPreview(jutsu.description)}</p>
      )}
      <p className="text-white/65">
        {getJutsuUse(jutsu)
          .map(({ value }) => value)
          .join(" · ")}
      </p>
      {lock && <p className="font-semibold text-amber-300">{lock.warning}</p>}
    </div>
  );
}

/**
 * Tells which tile or slot the mouse rests on. Every other one starts the wait anew, and a
 * press ends it until the mouse comes to another one.
 */
const watchPointed = (
  frame: HTMLElement,
  onChange: (pointed: Pointed | null) => void,
) => {
  let timer: ReturnType<typeof setTimeout> | undefined;
  let current: HTMLElement | null = null;
  const end = () => {
    clearTimeout(timer);
    onChange(null);
  };
  const onOver = (event: PointerEvent) => {
    if (event.pointerType !== "mouse" || event.buttons) return;
    const target =
      event.target instanceof Element
        ? event.target.closest<HTMLElement>("[data-jutsu-tile], [data-jutsu-slot]")
        : null;
    // The parts of one tile are the same tile.
    if (target === current) return;
    current = target;
    end();
    const jutsuId = target?.dataset.jutsuTile ?? target?.dataset.jutsuSlot;
    if (!target || !jutsuId) return;
    timer = setTimeout(() => onChange({ jutsuId, target }), REST_MS);
  };
  const onLeave = () => {
    current = null;
    end();
  };
  const listeners = [
    ["pointerover", onOver as EventListener],
    ["pointerleave", onLeave],
    ["pointerdown", end],
    // Scrolling moves the tile away from under it.
    ["wheel", end],
  ] as const;
  for (const [type, listener] of listeners)
    frame.addEventListener(type, listener, { passive: true });
  return () => {
    clearTimeout(timer);
    for (const [type, listener] of listeners) frame.removeEventListener(type, listener);
  };
};

/**
 * Under the picture of a tile or slot, or over it where the screen ends and where it would
 * cover the next row of slots. It stays within the window's sides.
 */
const placeUnder = (frame: HTMLElement, target: HTMLElement, box: HTMLElement) => {
  const outer = frame.getBoundingClientRect();
  const tile = target.getBoundingClientRect();
  // A tile is as wide as its square picture.
  const below = tile.top + Math.min(tile.width, tile.height) + SPACE;
  const { offsetWidth: width, offsetHeight: height } = box;
  const slots = target.closest("[data-jutsu-bar] ul")?.getBoundingClientRect();
  const hasSlotsBelow = !!slots && slots.bottom - tile.bottom > tile.height / 2;
  const isAbove = hasSlotsBelow || below + height > window.innerHeight;
  return {
    left: clamp(
      tile.left + (tile.width - width) / 2,
      outer.left + SPACE,
      Math.max(outer.left + SPACE, outer.right - width - SPACE),
    ),
    top: isAbove ? tile.top - height - SPACE : below,
  };
};

/** How long the mouse has to rest. */
const REST_MS = 450;

const SPACE = 6;

type Pointed = { jutsuId: string; target: HTMLElement };

type SummarizedJutsu = {
  jutsu: Jutsu;
  /** Undefined while it is not learned. */
  level: number | undefined;
  lock: JutsuRequirementFailure | undefined;
};
