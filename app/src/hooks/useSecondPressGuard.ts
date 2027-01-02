import {
  type KeyboardEvent,
  type MouseEvent,
  useCallback,
  useLayoutEffect,
  useRef,
} from "react";

/**
 * Keeps the press that opened a step from also confirming it: a double tap lands on whatever
 * then stands under the finger, and a held Enter presses whatever has the focus. Spread the
 * result on the confirming button, or on an element around it: clicks do nothing for a moment
 * after `step` last changed (or the caller mounted), and a repeating Enter never does.
 */
export const useSecondPressGuard = (step?: unknown) =>
  pressHandlers(useIsSecondPress(step));

/**
 * The same for a whole dialog, which comes into the page later than the state that opens it,
 * on a slow page by more than the moment lasts. Spread `contentProps` on its `DialogContent`:
 * the moment starts when that stands in the page, and anew when `step` changes. Ask
 * `isSecondPress` about presses beside the dialog.
 */
export const useDialogPressGuard = (step?: unknown, isEnabled = true) => {
  const { start, isSecondPress } = usePressMoment(step);
  // Stable, as a new ref would be handed the same element again and start the moment anew.
  const ref = useCallback(
    (content: HTMLElement | null) => {
      if (content) start();
    },
    [start],
  );
  return {
    contentProps: isEnabled ? { ref, ...pressHandlers(isSecondPress) } : undefined,
    isSecondPress,
  };
};

/**
 * Tells whether a press belongs to the one that opened `step`. It goes by when the player
 * pressed, not by when the page got to it: a slow page handles a queued press late.
 */
export const useIsSecondPress = (step?: unknown) => usePressMoment(step).isSecondPress;

/** The moment after a step opened, in which a press still belongs to the one before. */
const usePressMoment = (step: unknown) => {
  const shownAt = useRef(0);
  const start = useCallback(() => {
    shownAt.current = performance.now();
  }, []);
  // Each step starts the moment anew.
  useLayoutEffect(start, [step]);
  return {
    start,
    isSecondPress: (event: Event) =>
      event.timeStamp - shownAt.current < SECOND_PRESS_MS,
  };
};

const pressHandlers = (isSecondPress: (event: Event) => boolean) => ({
  onClickCapture: (event: MouseEvent) => {
    if (!isSecondPress(event.nativeEvent)) return;
    event.preventDefault();
    event.stopPropagation();
  },
  onKeyDownCapture: (event: KeyboardEvent) => {
    if (event.key === "Enter" && event.repeat) event.preventDefault();
  },
});

/** The longest pause between two presses that still belong together, as in a double click. */
export const SECOND_PRESS_MS = 500;
