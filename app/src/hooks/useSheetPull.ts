"use client";

import type React from "react";
import { useRef } from "react";
import { getFixedArea } from "@/utils/dom";

/**
 * Touch handlers that let a sheet follow a finger pulling it down, and close it once it went
 * far or fast enough; else it goes back up. A pull starts anywhere on the sheet where the
 * text under the finger is scrolled to its top. Closed, the sheet stays where it was let go
 * of until its owner takes it away; one that stays mounted resets it with `resetSheetPull`.
 */
export const useSheetPull = ({
  canPull,
  onPull,
  onClose,
}: {
  /** Asked as a finger goes down and at each of its moves, as a pull can end before it. */
  canPull: (sheet: HTMLElement) => boolean;
  /** The finger turned out to pull, so this touch is no other gesture. */
  onPull?: () => void;
  onClose: () => void;
}): Pick<
  React.DOMAttributes<HTMLElement>,
  "onTouchStart" | "onTouchMove" | "onTouchEnd" | "onTouchCancel"
> => {
  const pull = useRef<{ x: number; y: number; at: number; isOn: boolean } | null>(null);
  const letGo = (sheet: HTMLElement) => {
    if (pull.current?.isOn) resetSheetPull(sheet);
    pull.current = null;
  };
  return {
    onTouchStart: ({ touches, target, currentTarget, timeStamp }) => {
      letGo(currentTarget);
      const touch = touches[0];
      if (!touch || touches.length > 1 || !canPull(currentTarget)) return;
      if (!isScrolledUp(target, currentTarget)) return;
      pull.current = {
        x: touch.clientX,
        y: touch.clientY,
        at: timeStamp,
        isOn: false,
      };
    },
    onTouchMove: ({ touches, currentTarget }) => {
      if (!pull.current) return;
      const touch = touches[0];
      if (!touch) return;
      if (!canPull(currentTarget)) return letGo(currentTarget);
      const [x, y] = [touch.clientX - pull.current.x, touch.clientY - pull.current.y];
      if (!pull.current.isOn) {
        if (Math.max(Math.abs(x), Math.abs(y)) < START_PX) return;
        // Sideways and upwards belong to swipes and scrolling.
        if (y <= Math.abs(x)) {
          pull.current = null;
          return;
        }
        pull.current.isOn = true;
        onPull?.();
      }
      currentTarget.style.transition = "none";
      currentTarget.style.transform = `translateY(${Math.max(0, y)}px)`;
    },
    onTouchEnd: ({ changedTouches, currentTarget, timeStamp }) => {
      const touch = changedTouches[0];
      const started = pull.current;
      if (!started?.isOn || !touch) return letGo(currentTarget);
      const way = touch.clientY - started.y;
      const isFlung =
        way > FLING_PX && way / Math.max(1, timeStamp - started.at) > FLING_SPEED;
      if (!isFlung && way < currentTarget.offsetHeight * CLOSING_SHARE)
        return letGo(currentTarget);
      pull.current = null;
      onClose();
    },
    onTouchCancel: ({ currentTarget }) => letGo(currentTarget),
  };
};

/** Puts a pulled sheet back in its place. */
export const resetSheetPull = (sheet: HTMLElement) => {
  sheet.style.transition = "";
  sheet.style.transform = "";
};

/** Dialogs that stand in the middle of wide screens are sheets only at the bottom edge. */
export const isAtBottomEdge = (sheet: HTMLElement) =>
  sheet.getBoundingClientRect().bottom >= getFixedArea(sheet).bottom - 1;

/** Nothing between the finger and the sheet would scroll back up instead. */
const isScrolledUp = (target: EventTarget, sheet: HTMLElement) => {
  // Dialogs opened from the sheet stand elsewhere in the page.
  if (!(target instanceof Element) || !sheet.contains(target)) return false;
  for (let element: Element | null = target; element; element = element.parentElement) {
    if (element.scrollTop > 0) return false;
    if (element === sheet) break;
  }
  return true;
};

/** From here on a finger is pulling and not pressing. */
const START_PX = 8;
/** The share of its height a sheet is pulled down to close it. */
const CLOSING_SHARE = 0.25;
/** A quick pull closes it after this way already, at this many pixels per millisecond. */
const FLING_PX = 40;
const FLING_SPEED = 0.3;
