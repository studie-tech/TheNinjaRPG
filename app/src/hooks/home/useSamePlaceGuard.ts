import { useRef } from "react";
import { SECOND_PRESS_MS, useIsSecondPress } from "@/hooks/useSecondPressGuard";

/**
 * Keeps the second half of a double press from reaching what the first half uncovered: a
 * press on nearly the same spot does nothing for a moment when another control is there now
 * than the one the last click met. `step` names what is open, for a control that stays but
 * then means the opposite. Spread the result on an element around everything that can lie
 * under the pointer. A whole press is held back, since things here are also picked up, and
 * take the focus, before the click.
 */
export const useSamePlaceGuard = (step: string) => {
  const isSecondPress = useIsSecondPress(step);
  const last = useRef<Press | null>(null);
  /** Where the pointer went down, to tell a click from the end of a drag. */
  const start = useRef<Point | null>(null);
  const isHeldBack = useRef(false);
  const holdBack = (event: React.MouseEvent) => {
    event.preventDefault();
    event.stopPropagation();
  };
  return {
    onPointerDownCapture: (event: React.PointerEvent) => {
      const { current } = last;
      const { timeStamp } = event.nativeEvent;
      const point = { x: event.clientX, y: event.clientY };
      start.current = point;
      isHeldBack.current =
        event.button === 0 &&
        !!current &&
        isSamePlace(current, point) &&
        ((current.step !== step && isSecondPress(event.nativeEvent)) ||
          (timeStamp - current.timeStamp < SECOND_PRESS_MS &&
            isReplaced(current, event.target)));
      if (isHeldBack.current) holdBack(event);
    },
    onMouseDownCapture: (event: React.MouseEvent) => {
      if (isHeldBack.current) holdBack(event);
    },
    onClickCapture: (event: React.MouseEvent) => {
      // Enter and Space click without a pointer, and so without a place.
      if (event.detail === 0) return;
      if (isHeldBack.current) {
        isHeldBack.current = false;
        holdBack(event);
        return;
      }
      const point = { x: event.clientX, y: event.clientY };
      const control = controlOf(event.target);
      last.current =
        start.current && !isSamePlace(start.current, point)
          ? null
          : {
              ...point,
              step,
              control,
              name: nameOf(control),
              timeStamp: event.nativeEvent.timeStamp,
            };
    },
  };
};

type Point = { x: number; y: number };
/** The last click of a pointer, and what it met. */
type Press = Point & {
  step: string;
  /** Null for the floor and everything else that is no control. */
  control: HTMLElement | null;
  name: string | null;
  timeStamp: number;
};

/** Pixels between two presses of one finger. */
const SAME_PLACE = 24;
const isSamePlace = (a: Point, b: Point) =>
  Math.hypot(a.x - b.x, a.y - b.y) < SAME_PLACE;

/**
 * Whether another control took the place of the one a click met. Going on to a neighbour
 * that was there all along is no second half.
 */
const isReplaced = (press: Press, target: EventTarget) =>
  !isMet(press, target) && !isMet(press, document.elementFromPoint(press.x, press.y));

/** Whether an element belongs to the control a click met, or to what now stands for it. */
const isMet = ({ control, name }: Press, element: EventTarget | null) => {
  const other = controlOf(element);
  if (other === control) return true;
  // Several controls lead to one piece, and a control can be built anew.
  return (
    !!control &&
    !!other &&
    (!!control.dataset.homePiece || !control.isConnected) &&
    nameOf(other) === name
  );
};

const controlOf = (element: EventTarget | null) => {
  const control =
    element instanceof Element ? element.closest<HTMLElement>(CONTROLS) : null;
  // A press on a label is one on its field.
  return control instanceof HTMLLabelElement ? (control.control ?? control) : control;
};
const CONTROLS = "a,button,input,select,textarea,label,[role^=menuitem]";

const nameOf = (control: HTMLElement | null) =>
  control &&
  (control.dataset.homePiece ??
    control.dataset.homeControl ??
    control.getAttribute("aria-label") ??
    control.textContent);
