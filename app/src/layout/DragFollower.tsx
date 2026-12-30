"use client";

import type React from "react";
import { createPortal } from "react-dom";
import { usePortalContainer } from "@/components/ui/portal-container";
import { DARK_SURFACE } from "@/layout/items/controls";
import { cn } from "@/libs/shadui";
import { getFixedArea } from "@/utils/dom";

/**
 * What is being dragged, drawn beside the pointer: its picture over a label with its name and
 * what letting go does. `placeFollower` moves it, outside React.
 */
export function DragFollower({
  name,
  effect,
  isRefused = false,
  isFading,
  children,
  ...props
}: {
  name: string;
  /** What letting go here does, or why it cannot be done. */
  effect: string | null | undefined;
  isRefused?: boolean;
  /** The drag is over. */
  isFading: boolean;
  /** The picture. */
  children: React.ReactNode;
} & Pick<React.ComponentProps<"div">, "ref"> & {
    [data: `data-${string}`]: string;
  }) {
  const container = usePortalContainer();
  return createPortal(
    <div
      {...props}
      aria-hidden
      className={cn(
        "pointer-events-none fixed top-0 left-0 z-[100] flex w-max max-w-[200px] flex-col items-start gap-[8px] transition-opacity duration-150 will-change-transform motion-reduce:transition-none",
        isFading && "opacity-0",
      )}
    >
      {children}
      <div
        className={cn(
          "text-scaled-12/16 flex max-w-full flex-col rounded-[9px] border px-[9px] py-[5px] shadow-lg",
          DARK_SURFACE,
        )}
      >
        <span className="font-semibold break-words">{name}</span>
        {effect && (
          <span
            className={cn(
              "font-bold break-words",
              isRefused ? "text-red-300" : "text-green-300",
            )}
          >
            {effect}
          </span>
        )}
      </div>
    </div>,
    container ?? document.body,
  );
}

/**
 * Puts the follower below the pointer, so what is under it stays in view: above it near the
 * window's foot, and never past the sides. Below a finger nothing could be read, so there it
 * stands centred above it.
 */
export const placeFollower = (
  follower: HTMLElement | null,
  { x, y }: { x: number; y: number },
  isTouch = false,
) => {
  if (!follower) return;
  const { offsetWidth: width, offsetHeight: height } = follower;
  const area = getFixedArea(follower);
  const beside = isTouch ? x - width / 2 : x + POINTER_GAP;
  const left = Math.min(beside, area.right - width - EDGE_GAP);
  const below = y + POINTER_GAP;
  const isAbove = isTouch || below + height > area.bottom - EDGE_GAP;
  const top = isAbove ? y - (isTouch ? FINGER_GAP : POINTER_GAP) - height : below;
  const fromLeft = Math.max(EDGE_GAP, left - area.left);
  const fromTop = Math.max(EDGE_GAP, top - area.top);
  follower.style.transform = `translate3d(${fromLeft}px, ${fromTop}px, 0)`;
};

/** How long the follower takes to fade once the drag is over. */
export const FOLLOWER_FADE_MS = 150;

const POINTER_GAP = 14;
/** Half a fingertip and some air. */
const FINGER_GAP = 28;
const EDGE_GAP = 8;
