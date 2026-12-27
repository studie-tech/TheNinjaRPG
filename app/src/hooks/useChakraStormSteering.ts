"use client";

import {
  type PointerEvent as ReactPointerEvent,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
} from "react";
import { WorldStageEscapeContext } from "@/hooks/useWorldStage";

/** Pointer travel, in CSS pixels, before a drag starts walking. */
export const JOYSTICK_DEADZONE = 10;
/** The drawn joystick's radius, in CSS pixels. */
export const JOYSTICK_RADIUS = 46;

const STEERING_KEYS = new Set([
  "q",
  "e",
  "w",
  "a",
  "s",
  "d",
  "arrowup",
  "arrowdown",
  "arrowleft",
  "arrowright",
]);

/** The nearest of the simulation's sixteen directions, counterclockwise from east (y up). */
export const directionIndex = (x: number, y: number, yaw = 0) =>
  (Math.round((Math.atan2(y, x) + yaw) / (Math.PI / 8)) + 16) % 16;

/** Where the drawn joystick sits in the field, and how far its knob is pushed. */
export type ChakraStormStickView = { x: number; y: number; dx: number; dy: number };

/**
 * How the hero walks in a Chakra Storm run: held WASD or arrow keys, or a drag that acts as
 * a joystick wherever it starts on the field. Q/E and two-finger gestures turn the camera.
 *
 * A draft can interrupt the joystick before its pointer is released. End the drag
 * here so the hero cannot keep walking or block a new gesture after the pick.
 */
export const useChakraStormSteering = (props: {
  /** Whether the run is being played, so keys steer and pause it. */
  playing: boolean;
  /** Whether the field accepts movement from the keyboard and joystick. */
  steering: boolean;
  paused: boolean;
  /** A direction index, or -1 to stand still. */
  setMove: (direction: number) => void;
  setPaused: (paused: boolean) => void;
}) => {
  const { playing, steering, paused, setMove, setPaused } = props;
  const setStageEscape = useContext(WorldStageEscapeContext);
  const bearing = useRef(0);
  const input = useRef({ x: 0, y: 0 });
  // Rotate before rounding so a thumbstick can still reach all sixteen headings.
  const steer = useCallback(
    (x: number, y: number) => {
      input.current.x = x;
      input.current.y = y;
      setMove(x === 0 && y === 0 ? -1 : directionIndex(x, y, bearing.current));
    },
    [setMove],
  );
  const alignMovement = useCallback(
    (yaw: number) => {
      if (bearing.current === yaw) return;
      bearing.current = yaw;
      steer(input.current.x, input.current.y);
    },
    [steer],
  );
  const keys = useRef(new Set<string>());
  const stick = useRef<{ id: number; x: number; y: number } | null>(null);
  const [stickView, setStickView] = useState<ChakraStormStickView | null>(null);

  const updateKeyMove = useCallback(() => {
    if (stick.current) return;
    const held = keys.current;
    const x =
      (held.has("d") || held.has("arrowright") ? 1 : 0) -
      (held.has("a") || held.has("arrowleft") ? 1 : 0);
    const y =
      (held.has("w") || held.has("arrowup") ? 1 : 0) -
      (held.has("s") || held.has("arrowdown") ? 1 : 0);
    steer(x, y);
  }, [steer]);

  /** Drop the drag in progress; held keys take over again. */
  const releaseStick = useCallback(() => {
    if (!stick.current) return;
    stick.current = null;
    setStickView(null);
    updateKeyMove();
  }, [updateKeyMove]);

  useEffect(() => {
    if (steering) return;
    // A reference panel or draft owns the arrows until it closes. Drop held
    // movement too, so reading a panel cannot queue a step on return.
    if (keys.current.size) {
      keys.current.clear();
      updateKeyMove();
    }
    releaseStick();
  }, [releaseStick, steering, updateKeyMove]);

  useEffect(() => {
    const held = keys.current;
    if (!playing) {
      held.clear();
      input.current.x = 0;
      input.current.y = 0;
      bearing.current = 0;
      return;
    }
    const onDown = (event: KeyboardEvent) => {
      if (event.defaultPrevented || event.ctrlKey || event.metaKey || event.altKey)
        return;
      const target = event.target as HTMLElement | null;
      if (target && ["INPUT", "TEXTAREA", "SELECT"].includes(target.tagName)) return;
      const key = event.key.toLowerCase();
      if (STEERING_KEYS.has(key)) {
        if (!steering) return;
        event.preventDefault();
        held.add(key);
        updateKeyMove();
      } else if ((key === "p" || key === "escape") && !event.repeat) setPaused(!paused);
    };
    const onUp = (event: KeyboardEvent) => {
      const key = event.key.toLowerCase();
      if (!held.delete(key)) return;
      updateKeyMove();
    };
    // A hidden tab pauses the run, and loses track of keys and touches released meanwhile.
    const onVisibility = () => {
      if (document.visibilityState !== "hidden") return;
      held.clear();
      releaseStick();
      updateKeyMove();
      setPaused(true);
    };
    const onBlur = () => {
      held.clear();
      releaseStick();
      updateKeyMove();
    };
    setStageEscape?.(onDown);
    window.addEventListener("keydown", onDown);
    window.addEventListener("keyup", onUp);
    window.addEventListener("blur", onBlur);
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      setStageEscape?.(null);
      window.removeEventListener("keydown", onDown);
      window.removeEventListener("keyup", onUp);
      window.removeEventListener("blur", onBlur);
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, [
    paused,
    playing,
    releaseStick,
    setPaused,
    setStageEscape,
    steering,
    updateKeyMove,
  ]);

  const onPointerDown = (event: ReactPointerEvent<HTMLElement>) => {
    if (event.pointerType === "mouse" && event.button !== 0) return;
    // OrbitControls captures on the canvas. Keep capture there so it also
    // receives cancellation when the OS interrupts a multi-touch gesture.
    const element =
      event.target instanceof HTMLCanvasElement ? event.target : event.currentTarget;
    if (event.pointerType === "touch" && !event.isPrimary) {
      releaseStick();
      return;
    }
    // Replace a stale drag only once it has lost pointer capture.
    if (stick.current && element.hasPointerCapture?.(stick.current.id)) return;
    // A drag steers; it must not start selecting the page.
    event.preventDefault();
    element.setPointerCapture?.(event.pointerId);
    const rect = element.getBoundingClientRect();
    stick.current = { id: event.pointerId, x: event.clientX, y: event.clientY };
    setStickView({
      x: event.clientX - rect.left,
      y: event.clientY - rect.top,
      dx: 0,
      dy: 0,
    });
  };
  const onPointerMove = (event: ReactPointerEvent<HTMLElement>) => {
    const origin = stick.current;
    if (!origin || origin.id !== event.pointerId) return;
    const dx = event.clientX - origin.x,
      dy = event.clientY - origin.y;
    const length = Math.hypot(dx, dy);
    if (length < JOYSTICK_DEADZONE) steer(0, 0);
    else steer(dx, -dy);
    const reach = Math.min(1, JOYSTICK_RADIUS / Math.max(1, length));
    setStickView((view) => (view ? { ...view, dx: dx * reach, dy: dy * reach } : view));
  };
  const onPointerEnd = (event: ReactPointerEvent<HTMLElement>) => {
    if (stick.current?.id !== event.pointerId) return;
    releaseStick();
  };

  return {
    stickView,
    alignMovement,
    getTurn: useCallback(
      () => Number(keys.current.has("e")) - Number(keys.current.has("q")),
      [],
    ),
    handlers: {
      onPointerDown,
      onPointerMove,
      onPointerUp: onPointerEnd,
      onPointerCancel: onPointerEnd,
      onLostPointerCapture: onPointerEnd,
    },
  };
};
