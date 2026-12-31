import { vi } from "bun:test";
import { createEvent, fireEvent } from "@testing-library/react";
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

/**
 * An event the player caused at `timeStamp`, on the clock of performance.now(), that is only
 * handled now.
 */
export const stampedAt = <T extends Event>(event: T, timeStamp: number) =>
  Object.defineProperty(event, "timeStamp", { value: timeStamp });

/** The second half of a double click: a press on `target` in this very moment. */
export const pressAtOnce = (target: Element) =>
  fireEvent(target, stampedAt(createEvent.click(target), performance.now()));

/** The same for what closes a dialog or popover: a press beside it, on `target`. */
export const pointAtOnce = (target: Element) =>
  fireEvent(target, stampedAt(createEvent.pointerDown(target), performance.now()));
