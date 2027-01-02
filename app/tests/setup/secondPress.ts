import { vi } from "bun:test";
import { act, fireEvent } from "@testing-library/react";
import { SECOND_PRESS_MS } from "@/hooks/useSecondPressGuard";

/**
 * Stops the clocks: the one steps read, and the date that stamps the events of the test DOM.
 * Called before a step opens, it keeps an early press early on a slow machine. Restore mocks
 * after each test.
 */
export const stopClocks = (at = performance.now()) => {
  vi.spyOn(performance, "now").mockImplementation(() => at);
  vi.spyOn(Date, "now").mockImplementation(() => performance.timeOrigin + at);
};

/** Stops the clocks past the moment in which a new step ignores a second press. */
export const waitOutSecondPress = () =>
  // A millisecond more than needed, as the two clocks agree only to a fraction of one.
  stopClocks(performance.now() + SECOND_PRESS_MS + 1);

/** Moves the stopped clocks on by `ms`. */
export const passTime = (ms: number) => stopClocks(performance.now() + ms);

/**
 * An event the player caused at `timeStamp`, on the clock of performance.now(), that is only
 * handled now.
 */
export const stampedAt = <T extends Event>(event: T, timeStamp: number) =>
  Object.defineProperty(event, "timeStamp", { value: timeStamp });

/** Clicks once a step has stood long enough to take a press for one of its own. */
export const clickAfterPause = (element: HTMLElement) =>
  fireEvent(
    element,
    stampedAt(
      new MouseEvent("click", { bubbles: true, cancelable: true }),
      performance.now() + SECOND_PRESS_MS + 1,
    ),
  );

/**
 * Presses the page beside an open dialog. The dialog hears such presses a moment after it
 * opened, and answers to the click that ends one.
 */
export const pressBesideDialog = () =>
  act(async () => {
    const aMoment = () => new Promise((resolve) => setTimeout(resolve, 5));
    await aMoment();
    fireEvent.pointerDown(document.body);
    fireEvent.click(document.body);
    await aMoment();
  });
