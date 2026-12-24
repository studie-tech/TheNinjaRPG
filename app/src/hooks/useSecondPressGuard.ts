import { type KeyboardEvent, type MouseEvent, useLayoutEffect, useRef } from "react";

/**
 * Keeps the press that opened a step from also confirming it: a double tap lands on whatever
 * then stands under the finger, and a held Enter presses whatever has the focus. Spread the
 * result on the confirming button, or on a dialog around it: clicks do nothing for a moment
 * after `step` last changed (or the caller mounted), and a repeating Enter never does.
 */
export const useSecondPressGuard = (step?: unknown, isEnabled = true) => {
  const isSecondPress = useIsSecondPress(step);
  if (!isEnabled) return undefined;
  return {
    onClickCapture: (event: MouseEvent) => {
      if (!isSecondPress(event.nativeEvent)) return;
      event.preventDefault();
      event.stopPropagation();
    },
    onKeyDownCapture: (event: KeyboardEvent) => {
      if (event.key === "Enter" && event.repeat) event.preventDefault();
    },
  };
};

/**
 * Tells whether a press belongs to the one that opened `step`. It goes by when the player
 * pressed, not by when the page got to it: a slow page handles a queued press late.
 */
export const useIsSecondPress = (step?: unknown) => {
  const shownAt = useRef(0);
  // Each step starts the moment anew.
  useLayoutEffect(() => {
    shownAt.current = performance.now();
  }, [step]);
  return (event: Event) => event.timeStamp - shownAt.current < SECOND_PRESS_MS;
};

/** The longest pause between two presses that still belong together, as in a double click. */
export const SECOND_PRESS_MS = 500;
