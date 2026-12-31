"use client";

import { type KeyboardEvent, type PointerEvent, useEffect, useRef } from "react";
import { SECOND_PRESS_MS } from "@/hooks/useSecondPressGuard";
import { hearFirst } from "@/utils/dom";

/**
 * Keeps the second half of a double click or double tap from pressing anything else than the
 * first half did. What the first half opens, closes or swaps lies under the pointer when the
 * second one comes, so that one is heard by nothing on the page: no control, no drag, and no
 * dialog or popover that closes when pressed beside. Only the same control hears it, as long
 * as it still means the same, so repeated presses count at once.
 *
 * Enter and Space follow the same rule where the window moves the focus on by itself: a second
 * quick press, or one held down, does not press what the first one led to. After any other key
 * the player has chosen the control.
 *
 * Spread the result on the element around a window. First halves are the presses on what React
 * renders in it, which takes in its dialogs, popovers and menus wherever they stand.
 */
export const useDoublePressFilter = () => {
  /** The last press that was heard, if it was on the window. */
  const firstRef = useRef<Press | null>(null);
  /** The last key press on the window that was heard, until another key. */
  const firstKeyRef = useRef<KeyPress | null>(null);

  useEffect(() => {
    /** The press under way is a second half, so nothing hears any of its events. */
    let isSilenced = false;
    /** The press under way repeats this one. */
    let repeated: Press | null = null;

    const silence = (event: Event) => {
      event.stopPropagation();
      // A link is not followed, and the focus and the selection stay where they are.
      if (event.type === "click" || event.type === "mousedown") event.preventDefault();
    };
    const onPointerDown = (event: globalThis.PointerEvent) => {
      if (!event.isPrimary) return;
      const first = firstRef.current;
      const isSecond = !!first && isMainPress(event) && belongTogether(first, event);
      isSilenced = isSecond && !isSameTarget(first, event.target);
      if (isSilenced) return silence(event);
      repeated = isSecond ? first : null;
      // A menu or modal popover takes the page out of reach. Then a press beside it, which
      // closes it, meets the page's root and nothing of the window.
      const isBesideMenu = event.target === document.documentElement;
      firstRef.current = isBesideMenu ? toPress(event) : null;
    };
    const onPointerUp = (event: globalThis.PointerEvent) => {
      if (isSilenced) return silence(event);
      const first = firstRef.current;
      if (!event.isPrimary || !first) return;
      // One that ends elsewhere was a drag or a swipe.
      if (isNear(first, event)) first.endedAt = event.timeStamp;
      else firstRef.current = null;
    };
    const onPointerCancel = (event: globalThis.PointerEvent) => {
      if (event.isPrimary) firstRef.current = null;
    };
    const onMouse = (event: MouseEvent) => {
      if (isSilenced) silence(event);
    };
    const onClick = (event: MouseEvent) => {
      // The keyboard's click has no pointer behind it.
      if (event.detail === 0) return;
      // An answer can give the control another meaning while it is held down.
      const control = findControl(event.target);
      const hasChanged =
        !!repeated && repeated.control === control && !isSameControl(repeated, control);
      if (isSilenced || hasChanged) silence(event);
    };

    const stops = [
      hearFirst("pointerdown", onPointerDown),
      hearFirst("pointerup", onPointerUp),
      hearFirst("pointercancel", onPointerCancel),
      hearFirst("mousedown", onMouse),
      hearFirst("mouseup", onMouse),
      hearFirst("click", onClick),
    ];
    return () => {
      for (const stop of stops) stop();
    };
  }, []);

  return {
    onPointerDownCapture: ({ nativeEvent }: PointerEvent) => {
      if (nativeEvent.isPrimary && isMainPress(nativeEvent))
        firstRef.current = toPress(nativeEvent);
    },
    onKeyDownCapture: (event: KeyboardEvent) => {
      if (["Shift", "Control", "Alt", "Meta"].includes(event.key)) return;
      if (event.key !== "Enter" && event.key !== " ") {
        firstKeyRef.current = null;
        return;
      }
      const { timeStamp } = event.nativeEvent;
      const first = firstKeyRef.current;
      const control = findControl(event.target);
      const isSecond =
        event.repeat || (!!first && timeStamp - first.endedAt < SECOND_PRESS_MS);
      if (isSecond && !(first && isSameControl(first, control))) event.preventDefault();
      else firstKeyRef.current = { ...toMeaning(control), endedAt: timeStamp };
    },
  };
};

/** A press as it was when it went down, before it changed anything. */
interface KeyPress {
  /** The control it met, if any. */
  control: Element | null;
  meaning: string | null;
  endedAt: number;
}

interface Press extends KeyPress {
  target: EventTarget | null;
  x: number;
  y: number;
}

const toPress = (event: globalThis.PointerEvent): Press => ({
  ...toMeaning(findControl(event.target)),
  target: event.target,
  x: event.clientX,
  y: event.clientY,
  endedAt: event.timeStamp,
});
const toMeaning = (control: Element | null) => ({
  control,
  meaning: control && getMeaning(control),
});

const isMainPress = ({ button, ctrlKey }: MouseEvent) =>
  // Control with it is a right-click on a Mac.
  button === 0 && !ctrlKey;

const belongTogether = (first: Press, event: MouseEvent) =>
  event.timeStamp - first.endedAt < SECOND_PRESS_MS && isNear(first, event);

const isNear = ({ x, y }: Press, { clientX, clientY }: MouseEvent) =>
  Math.hypot(clientX - x, clientY - y) <= SPOT_PX;

const isSameControl = (first: KeyPress, control: Element | null) =>
  first.control === control && first.meaning === (control && getMeaning(control));

/** Whether a press on `target` meets what the first one did. */
const isSameTarget = (first: Press, target: EventTarget | null) => {
  const { control, x, y } = first;
  if (control) return isSameControl(first, findControl(target));
  // One that missed every control and changed nothing is no first half: the next one is the
  // player's better aim.
  return document.elementFromPoint(x, y) === first.target;
};

const findControl = (target: EventTarget | null) =>
  target instanceof Element ? target.closest(CONTROL) : null;

/** What a press on a control does, as far as the control tells it. */
const getMeaning = (control: Element) =>
  [
    control.getAttribute("aria-label") ?? control.textContent,
    control.getAttribute("aria-expanded"),
  ].join();

const CONTROL =
  "a,button,input,select,textarea,label,summary,[role=button],[role=option],[role^=menuitem]";

/** How far a finger strays between the two halves of a double tap. */
const SPOT_PX = 40;
