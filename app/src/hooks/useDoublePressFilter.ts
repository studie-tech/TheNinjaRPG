"use client";

import { type KeyboardEvent, type PointerEvent, useEffect, useRef } from "react";
import { SECOND_PRESS_MS } from "@/hooks/useSecondPressGuard";
import { hearFirst } from "@/utils/dom";

/**
 * Keeps the second half of a double click or double tap from pressing anything else than the
 * first half did. What the first half opens, closes or swaps lies under the pointer when the
 * second one comes, so that one is heard by nothing on the page: no control, no drag, and no
 * dialog or popover that closes when pressed beside. The same control hears it as long as it
 * still means the same, so repeated presses count at once. So does a neighbour while the first
 * control stands in its place and means the same: nothing has come, gone or moved there, so
 * the player went on to the neighbour.
 *
 * Enter and Space follow the same rule where the window moves the focus on by itself: a second
 * quick press, or one held down, does not press what the first one led to. After any other key
 * the player has chosen the control.
 *
 * `useSecondPressGuard` keeps one dialog quiet for a moment after it opened. In a window whose
 * parts open, close and change places all the time each of them would need one, and quick
 * presses that are meant would be lost; so here every press is asked what it meets.
 *
 * Spread the result on the element around a window. First halves are the presses on what React
 * renders in it, which takes in its dialogs, popovers and menus wherever they stand.
 */
export const useDoublePressFilter = () => {
  /** The last press that was heard, if it was on the window. */
  const firstRef = useRef<Press | null>(null);
  /** The last key press on the window that was heard, until another key. */
  const firstKeyRef = useRef<Met | null>(null);

  useEffect(() => {
    /** The press under way is a second half, so nothing hears any of its events. */
    let isSilenced = false;
    /** The press under way, when it follows another one at once and is heard. */
    let followUp: Press | null = null;

    const silence = (event: Event) => {
      event.stopPropagation();
      // A link is not followed, and the focus and the selection stay where they are.
      if (event.type === "click" || event.type === "mousedown") event.preventDefault();
    };
    const onPointerDown = (event: globalThis.PointerEvent) => {
      if (!event.isPrimary) return;
      const first = firstRef.current;
      const isSecond = !!first && isMainPress(event) && belongTogether(first, event);
      isSilenced =
        isSecond &&
        !isUnchanged(first, event.target) &&
        !isUnchanged(first, document.elementFromPoint(first.x, first.y));
      if (isSilenced) return silence(event);
      followUp = isSecond ? toPress(event) : null;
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
      if (isNear(first, event)) first.at = event.timeStamp;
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
      const hasChanged =
        followUp?.met === findMet(event.target) && !isUnchanged(followUp, event.target);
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
      const isSecond =
        event.repeat || (!!first && timeStamp - first.at < SECOND_PRESS_MS);
      if (isSecond && !(first && isUnchanged(first, event.target)))
        event.preventDefault();
      else firstKeyRef.current = { ...toMeaning(event.target), at: timeStamp };
    },
  };
};

/** What a press met, as it was before the press changed anything. */
interface Met {
  /** The control it met, or what it met instead of one. */
  met: Element | null;
  meaning: string | null;
  /** When the pointer was lifted, until then when it came down; a key when it went down. */
  at: number;
}

interface Press extends Met {
  x: number;
  y: number;
}

const toPress = (event: globalThis.PointerEvent): Press => ({
  ...toMeaning(event.target),
  x: event.clientX,
  y: event.clientY,
  at: event.timeStamp,
});
const toMeaning = (target: EventTarget | null) => {
  const met = findMet(target);
  return { met, meaning: met && getMeaning(met) };
};

const isMainPress = ({ button, ctrlKey }: MouseEvent) =>
  // Control with it is a right-click on a Mac.
  button === 0 && !ctrlKey;

const belongTogether = (first: Press, event: MouseEvent) =>
  event.timeStamp - first.at < SECOND_PRESS_MS && isNear(first, event);

const isNear = ({ x, y }: Press, { clientX, clientY }: MouseEvent) =>
  Math.hypot(clientX - x, clientY - y) <= SPOT_PX;

/** Whether `target` is what the press met, and a press on it would still do the same. */
const isUnchanged = (press: Met, target: EventTarget | null) => {
  const { met, meaning } = toMeaning(target);
  return press.met === met && press.meaning === meaning;
};

const findMet = (target: EventTarget | null) =>
  target instanceof Element ? (target.closest(CONTROL) ?? target) : null;

/**
 * What a press does, as far as the page tells it. Whether a choice is marked is no part of
 * it: marking one moves nothing, and pressing it again takes the mark away.
 */
const getMeaning = (met: Element) => {
  const isControl = met.matches(CONTROL);
  // A dialog or menu that closes stays in view for a moment, and so does the shade behind it.
  const layer = isControl ? met.closest("[role=dialog],[role=menu]") : met;
  return [
    isControl && (met.getAttribute("aria-label") ?? met.textContent),
    met.getAttribute("aria-expanded"),
    layer?.getAttribute("data-state"),
  ].join();
};

const CONTROL =
  "a,button,input,select,textarea,label,summary,[role=button],[role=combobox],[role=option],[role^=menuitem]";

/** How far a finger strays between the two halves of a double tap. */
const SPOT_PX = 40;
