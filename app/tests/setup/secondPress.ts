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

/**
 * One press with a mouse or finger, in the events browsers send and their order. Unlike
 * `fireEvent.click`, which stands for the keyboard, it has a place and a time. `whilePressed`
 * runs before the release. A control that went away meanwhile gets no click.
 */
export const tap = (
  target: Element,
  {
    at = performance.now(),
    x = 100,
    y = 100,
    pointerType = "mouse",
    button = 0,
    whilePressed,
  }: {
    /** When it goes down, on the clock of performance.now(). */
    at?: number;
    x?: number;
    y?: number;
    pointerType?: "mouse" | "touch";
    button?: number;
    whilePressed?: () => void;
  } = {},
) => {
  const place = { clientX: x, clientY: y, button };
  const pointer = { ...place, pointerType, pointerId: 1, isPrimary: true };
  const send = (event: Event, timeStamp: number) =>
    target.isConnected && fireEvent(target, stampedAt(event, timeStamp));
  const up = at + PRESS_MS;
  const mouse = [createEvent.mouseDown, createEvent.mouseUp] as const;
  const [down, release] = mouse.map((create) => create(target, place));
  send(createEvent.pointerDown(target, pointer), at);
  // For a finger both come after its release.
  if (pointerType === "mouse") send(down!, at);
  whilePressed?.();
  send(createEvent.pointerUp(target, pointer), up);
  if (pointerType === "touch") send(down!, up);
  send(release!, up);
  if (button === 0) send(createEvent.click(target, { ...place, detail: 1 }), up);
};

/** How long a press of `tap` takes. */
export const PRESS_MS = 50;
