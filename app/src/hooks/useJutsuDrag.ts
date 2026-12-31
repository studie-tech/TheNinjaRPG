"use client";

import type { RefObject } from "react";
import { useEffect, useEffectEvent, useRef, useSyncExternalStore } from "react";
import { haptics } from "@/libs/native";
import type { JutsuLoadoutChange } from "@/validators/jutsu";

/**
 * The drag in the jutsu window as its slots, limits and follower show it. It changes several
 * times during one drag, so it lives beside React's tree: only the parts whose own answer
 * changes render again, never the list.
 */
export const useJutsuDrag = <T extends string | boolean | null>(
  select: (drag: JutsuDrag) => T,
): T =>
  useSyncExternalStore(
    subscribe,
    () => select(current),
    () => select(IDLE),
  );

/**
 * What letting go would change, as a value that stays the same while the target does; null
 * over nothing and where a drop means nothing.
 */
export const useJutsuDropChange = (): JutsuLoadoutChange | null => {
  const jutsuId = useJutsuDrag((drag) => drag.jutsuId);
  const from = useJutsuDrag((drag) => drag.from);
  const place = useJutsuDrag((drag) => drag.place);
  const targetId = useJutsuDrag((drag) => drag.targetId);
  return getDropChange({ jutsuId, from, place, targetId });
};

/**
 * Lets tiles (`data-jutsu-tile`) and slots (`data-jutsu-slot`) inside `rootRef` be dragged
 * with a mouse, a pen or a finger, onto slots, free places (`data-jutsu-free`) and the list
 * (`data-jutsu-list-area`). `cancel` ends a running drag without effect and returns whether
 * there was one.
 */
export const useJutsuDragSource = (
  rootRef: RefObject<HTMLElement | null>,
  options: JutsuDragOptions,
) => {
  const watchRef = useRef<ReturnType<typeof watchDrags> | null>(null);
  const canDrag = useEffectEvent(options.canDrag);
  const bringsSlots = useEffectEvent(options.bringsSlots);
  const onStart = useEffectEvent(options.onStart);
  const onDrop = useEffectEvent(options.onDrop);

  useEffect(() => {
    const root = rootRef.current;
    if (!root) return;
    const watch = watchDrags(root, {
      canDrag: (jutsuId, from) => canDrag(jutsuId, from),
      bringsSlots: () => bringsSlots(),
      onStart: () => onStart(),
      onDrop: (change) => onDrop(change),
    });
    watchRef.current = watch;
    return () => {
      watchRef.current = null;
      watch.stop();
    };
  }, [rootRef]);

  // Whatever rendered may have taken the dragged jutsu away or moved another one under a
  // pointer that stands still.
  useEffect(() => watchRef.current?.refresh());

  return { cancel: () => watchRef.current?.cancel() ?? false };
};

/** Hears where the pointer is, at once and then no more than once per frame. */
export const onJutsuDragMove = (listener: MoveListener) => {
  moveListeners.add(listener);
  listener(point);
  return () => {
    moveListeners.delete(listener);
  };
};

/** Follows presses on tiles and slots, and the drags that come out of them. */
const watchDrags = (root: HTMLElement, options: JutsuDragOptions) => {
  let press: Press | null = null;
  let frame = 0;
  let stopSwallowing: (() => void) | undefined;

  /**
   * Slots that come up with the drag do so under a pointer that has chosen none of them, so
   * they count only once it has moved on.
   */
  const readPlace = () => {
    if (press && !press.hasChosen) {
      const { start: first } = press;
      press.hasChosen =
        !!first && Math.hypot(point.x - first.x, point.y - first.y) >= CHOICE_DISTANCE;
      if (!press.hasChosen) return { place: null, targetId: null };
    }
    return findPlace(root, point);
  };
  const showPlace = () => updateDrag(readPlace());

  const onFrame = () => {
    frame = 0;
    for (const listener of moveListeners) listener(point);
    showPlace();
  };

  /** Ends the press, and with it a drag, without any effect. */
  const end = () => {
    if (!press) return;
    clearTimeout(press.holdTimer);
    cancelAnimationFrame(frame);
    frame = 0;
    press.stopListening();
    press = null;
    updateDrag(IDLE);
  };

  const cancel = () => {
    if (!press?.isDragging) {
      end();
      return false;
    }
    const { pointerId } = press;
    end();
    swallowClick(pointerId);
    return true;
  };

  const start = () => {
    if (!press) return;
    clearTimeout(press.holdTimer);
    const { jutsuId, from, isTouch } = press;
    if (!options.canDrag(jutsuId, from)) return end();
    press.isDragging = true;
    press.start = point;
    press.hasChosen = !options.bringsSlots();
    if (isTouch) void haptics.impact("LIGHT");
    updateDrag({ jutsuId, from, isTouch, ...readPlace() });
    options.onStart();
  };

  /**
   * The click that ends a drag must not open the jutsu as well. One follows the pointer's
   * release at once or never, so a later click always counts.
   */
  const swallowClick = (pointerId: number, isReleased = false) => {
    stopSwallowing?.();
    let timer: ReturnType<typeof setTimeout> | undefined;
    const onClick = (event: MouseEvent) => {
      // The keyboard's click has no pointer behind it, so it never ends a drag.
      if (event.detail === 0 && !isReleased) return stop();
      event.preventDefault();
      event.stopPropagation();
      stop();
    };
    const onRelease = (event: PointerEvent) => {
      if (event.pointerId === pointerId) timer = setTimeout(stop, CLICK_AFTER_MS);
    };
    const stop = () => {
      clearTimeout(timer);
      for (const stopListening of stops) stopListening();
      stopSwallowing = undefined;
    };
    const stops = [
      listen("click", onClick),
      listen("pointerdown", stop),
      listen("pointerup", onRelease),
      listen("pointercancel", onRelease),
    ];
    if (isReleased) timer = setTimeout(stop, CLICK_AFTER_MS);
    stopSwallowing = stop;
  };

  const onPointerDown = (event: PointerEvent) => {
    // The main button only, and Control with it is a right-click on a Mac.
    if (press || !event.isPrimary || event.button !== 0 || event.ctrlKey) return;
    const source = findSource(event.target);
    if (!source || !options.canDrag(source.jutsuId, source.from)) return;
    const isTouch = event.pointerType === "touch";
    point = { x: event.clientX, y: event.clientY };
    press = {
      ...source,
      isTouch,
      pointerId: event.pointerId,
      origin: point,
      isDragging: false,
      start: null,
      hasChosen: false,
      holdTimer: isTouch ? setTimeout(start, HOLD_MS) : undefined,
      stopListening: listenWhilePressed(),
    };
  };

  const onPointerMove = (event: PointerEvent) => {
    if (event.pointerId !== press?.pointerId) return;
    // Released where the page could not hear of it.
    if (!press.isTouch && !(event.buttons & 1)) return void cancel();
    point = { x: event.clientX, y: event.clientY };
    if (press.isDragging) {
      if (!frame) frame = requestAnimationFrame(onFrame);
      return;
    }
    const distance = Math.hypot(point.x - press.origin.x, point.y - press.origin.y);
    if (press.isTouch) {
      // The finger scrolls.
      if (distance > HOLD_SLOP) end();
    } else if (distance >= DRAG_DISTANCE) start();
  };

  const onPointerUp = (event: PointerEvent) => {
    if (event.pointerId !== press?.pointerId) return;
    if (!press.isDragging) return end();
    point = { x: event.clientX, y: event.clientY };
    showPlace();
    const change = getDropChange(current);
    end();
    swallowClick(event.pointerId, true);
    if (change) options.onDrop(change);
  };

  const onPointerCancel = (event: PointerEvent) => {
    if (event.pointerId === press?.pointerId) cancel();
  };

  const onHide = () => {
    if (document.hidden) cancel();
  };

  const onContextMenu = (event: MouseEvent) => {
    // A long press asks for the browser's menu as well.
    if (!press?.isTouch && !press?.isDragging) return;
    event.preventDefault();
    event.stopPropagation();
  };

  /** Everything that moves or ends a press, wherever on the page it happens. */
  const listenWhilePressed = () => {
    const stops = [
      listen("pointermove", onPointerMove),
      listen("pointerup", onPointerUp),
      listen("pointercancel", onPointerCancel),
      // Another finger; the pressing one cannot go down twice.
      listen("pointerdown", cancel),
      listen("contextmenu", onContextMenu),
    ];
    window.addEventListener("blur", cancel);
    document.addEventListener("visibilitychange", onHide);
    return () => {
      for (const stop of stops) stop();
      window.removeEventListener("blur", cancel);
      document.removeEventListener("visibilitychange", onHide);
    };
  };

  // Scrolling is refused only once a drag runs. The listener has to be there before the
  // finger comes down, as iOS ignores one added later.
  const onTouchMove = (event: TouchEvent) => {
    if (press?.isDragging && event.cancelable) event.preventDefault();
  };
  /** The browser's own drag of a picture would end the pointer's events. */
  const onDragStart = (event: Event) => {
    if (findSource(event.target)) event.preventDefault();
  };
  root.addEventListener("pointerdown", onPointerDown);
  root.addEventListener("touchmove", onTouchMove, { passive: false });
  root.addEventListener("dragstart", onDragStart);

  return {
    cancel,
    refresh: () => {
      if (!press?.isDragging) return;
      if (options.canDrag(press.jutsuId, press.from)) showPlace();
      else cancel();
    },
    stop: () => {
      end();
      stopSwallowing?.();
      root.removeEventListener("pointerdown", onPointerDown);
      root.removeEventListener("touchmove", onTouchMove);
      root.removeEventListener("dragstart", onDragStart);
    },
  };
};

/** Hears an event of the whole page before anything else does. */
const listen = <K extends keyof WindowEventMap>(
  type: K,
  listener: (event: WindowEventMap[K]) => void,
) => {
  window.addEventListener(type, listener, true);
  return () => window.removeEventListener(type, listener, true);
};

const getDropChange = ({
  jutsuId,
  from,
  place,
  targetId,
}: Pick<
  JutsuDrag,
  "jutsuId" | "from" | "place" | "targetId"
>): JutsuLoadoutChange | null => {
  if (!jutsuId) return null;
  if (place === "slot" && targetId)
    return { type: "place", jutsuId, targetJutsuId: targetId };
  if (place === "free") return { type: "place", jutsuId };
  // A tile let go over the list was only moved a little.
  return place === "list" && from === "slot" ? { type: "remove", jutsuId } : null;
};

const findSource = (target: EventTarget | null) => {
  if (!(target instanceof Element)) return undefined;
  const control = target.closest<HTMLElement>("[data-jutsu-tile],[data-jutsu-slot]");
  if (!control) return undefined;
  const { jutsuTile, jutsuSlot } = control.dataset;
  if (jutsuSlot) return { jutsuId: jutsuSlot, from: "slot" } as const;
  return jutsuTile ? ({ jutsuId: jutsuTile, from: "tile" } as const) : undefined;
};

const findPlace = (
  root: HTMLElement,
  { x, y }: Point,
): Pick<JutsuDrag, "place" | "targetId"> => {
  const element = document.elementFromPoint(x, y);
  const find = (name: string) =>
    root.contains(element)
      ? element?.closest<HTMLElement>(`[data-jutsu-${name}]`)
      : null;
  const targetId = find("slot")?.dataset.jutsuSlot;
  if (targetId) return { place: "slot", targetId };
  const place = find("free") ? "free" : find("list-area") ? "list" : null;
  return { place, targetId: null };
};

/** Changes parts of the drag. */
const updateDrag = (change: Partial<JutsuDrag>) => {
  const keys = Object.keys(change) as (keyof JutsuDrag)[];
  if (keys.every((key) => current[key] === change[key])) return;
  current = { ...current, ...change };
  for (const listener of listeners) listener();
};

/** How far a mouse or pen moves before its press is a drag. */
const DRAG_DISTANCE = 7;
/** How long a finger rests before it drags; moving further than the slop first scrolls. */
const HOLD_MS = 280;
const HOLD_SLOP = 10;
/** How far a drag that brought the slots moves before what lies under it counts. */
const CHOICE_DISTANCE = 24;
/** Browsers send the click of a release well within this time. */
const CLICK_AFTER_MS = 60;

const IDLE: JutsuDrag = {
  jutsuId: null,
  from: null,
  isTouch: false,
  place: null,
  targetId: null,
};

let current = IDLE;
let point: Point = { x: 0, y: 0 };
const moveListeners = new Set<MoveListener>();
const listeners = new Set<() => void>();
const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
};

type Point = { x: number; y: number };
type MoveListener = (point: Point) => void;

type JutsuDragOrigin = "tile" | "slot";

interface JutsuDrag {
  jutsuId: string | null;
  /** Where the drag began: a jutsu dragged out of its slot can be put back in the list. */
  from: JutsuDragOrigin | null;
  isTouch: boolean;
  /** What lies under the pointer. */
  place: "slot" | "free" | "list" | null;
  /** The jutsu in the slot under the pointer. */
  targetId: string | null;
}

interface JutsuDragOptions {
  /** Whether this jutsu can be dragged now; a running drag ends once it cannot. */
  canDrag: (jutsuId: string, from: JutsuDragOrigin) => boolean;
  /** Whether the slots are out of view until a drag starts. */
  bringsSlots: () => boolean;
  onStart: () => void;
  onDrop: (change: JutsuLoadoutChange) => void;
}

interface Press {
  jutsuId: string;
  from: JutsuDragOrigin;
  isTouch: boolean;
  pointerId: number;
  origin: Point;
  isDragging: boolean;
  /** Where the drag began. */
  start: Point | null;
  /** What lies under the pointer is what the player moved it to. */
  hasChosen: boolean;
  holdTimer: ReturnType<typeof setTimeout> | undefined;
  stopListening: () => void;
}
