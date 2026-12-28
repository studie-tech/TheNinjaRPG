"use client";

import type React from "react";
import { useRef } from "react";

/**
 * Pointer handlers that count a sideways drag in whole steps: `onSteps` gets how many steps
 * the pointer moved since the last call, negative to the left. The element needs
 * `touch-action: pan-y`, so a vertical swipe scrolls the page and cancels the drag.
 */
export const useSidewaysDrag = ({
  isEnabled,
  stepPx,
  onSteps,
}: {
  isEnabled: boolean;
  stepPx: number;
  onSteps: (steps: number) => void;
}): Pick<
  React.DOMAttributes<HTMLElement>,
  | "onPointerDown"
  | "onPointerMove"
  | "onPointerUp"
  | "onPointerCancel"
  | "onLostPointerCapture"
> => {
  const drag = useRef<{ pointerId: number; x: number } | null>(null);
  const end = (event: React.PointerEvent) => {
    if (drag.current?.pointerId === event.pointerId) drag.current = null;
  };
  return {
    onPointerDown: (event) => {
      if (!isEnabled || drag.current || event.button !== 0) return;
      drag.current = { pointerId: event.pointerId, x: event.clientX };
      // Keep tracking the drag past the element's edges while capture holds.
      event.currentTarget.setPointerCapture?.(event.pointerId);
    },
    onPointerMove: (event) => {
      if (!isEnabled || drag.current?.pointerId !== event.pointerId) return;
      const steps = Math.trunc((event.clientX - drag.current.x) / stepPx);
      if (steps === 0) return;
      drag.current.x += steps * stepPx;
      onSteps(steps);
    },
    onPointerUp: end,
    onPointerCancel: end,
    onLostPointerCapture: end,
  };
};
