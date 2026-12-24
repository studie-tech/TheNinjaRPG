"use client";

import type React from "react";
import { useCallback, useEffect, useLayoutEffect, useRef } from "react";

/**
 * Moves the Items page's pinned block as a phone's browser moves its bar. Scrolling down,
 * everything leaves with the page. Scrolling up in the list slides the block in; further up,
 * the page's own parts the block repeats push it out ahead of them, as far as the page
 * scrolls, so none shows twice.
 *
 * The block is a copy (`block`) laid over the page and the bag's own tools (`tools`), which
 * stick right below it. One offset from their places moves both: the copy by a transform,
 * the tools by where they stick, so in their own place they simply scroll. The page's layout
 * never changes, and nothing renders while it scrolls.
 *
 * Only scrolling by touch, wheel or key brings the block or sends it away, never the page's
 * own jumps or the browser's bar.
 */
export const usePinnedBlock = ({
  isEnabled,
  isNeeded,
  isFrozen,
  block: blockRef,
  tools: toolsRef,
  measures,
  place: readPlace,
}: {
  isEnabled: boolean;
  /** Something open works with the block: it comes and stays. */
  isNeeded: boolean;
  /** Something open covers the whole page: nothing moves under it. */
  isFrozen: boolean;
  block: React.RefObject<HTMLElement | null>;
  tools: React.RefObject<HTMLElement | null>;
  measures: () => BlockMeasures;
  /** Where the page stands now; null while it is not laid out. */
  place: () => PagePlace | null;
}) => {
  const state = useRef({ ...AT_REST });
  // What the listeners read, which stay the same from one scroll to the next.
  const latest = useRef({ isNeeded, isFrozen, measures, readPlace });

  /** Reads the page once, decides, and writes the two offsets. */
  const update = useCallback(
    (isByHand: boolean, isSettling = false) => {
      const [block, tools] = [blockRef.current, toolsRef.current];
      const { isNeeded, isFrozen, measures, readPlace } = latest.current;
      const { height, toolsHeight, top } = measures();
      const now = state.current;
      if (block && !height) {
        Object.assign(now, AT_REST);
        block.style.visibility = "hidden";
        if (!tools) return;
        tools.style.top = "";
        tools.dataset.pinned = "false";
        return;
      }
      const place = readPlace();
      if (!block || !place) return;
      // Out of sight is also from behind what a layout has over the page.
      const gone = -(height + Math.max(0, top));
      const away = gone - toolsHeight;
      const step = Math.abs(place.y - now.y);
      now.y = place.y;
      const isToolsGone = place.toolsPlace !== null && place.toolsPlace < place.edge;
      const isUsed = () =>
        (now.isIn && isInUse(block)) || (isToolsGone && isInUse(tools));
      const wasIn = now.isIn;
      if (isFrozen) {
        now.isIn = now.isIn || isNeeded;
        now.turn = place.y;
      } else {
        const held = now.held;
        if (held && Math.abs(place.y - Math.min(held.to, place.end)) <= 2)
          held.isThere = true;
        else if (held?.isThere || (isByHand && step > 0)) now.held = null;
        const next = nextIn({
          ...now,
          ...place,
          // Without a step there is nothing to tell apart, and the turn stays.
          isByHand: isByHand || step === 0,
          isUsed,
          away,
          height,
        });
        now.isIn = isNeeded || next.isIn || (isToolsGone && isInUse(tools));
        now.turn = next.turn;
      }
      if (!wasIn && now.isIn) now.limit = 0;
      const isStaying = isNeeded || isFrozen || !!now.held;
      const handedOver = handOver({ ...place, height, gone });
      const isStill = prefersStill();
      // Left half out in the list, the block goes to the nearer end.
      if (isSettling && now.isIn && !isFrozen && now.limit < handedOver) {
        if (now.limit < gone / 2) now.isIn = false;
        else now.limit = 0;
      }
      // Turned around on the way out, it waits where it is.
      now.limit = isStaying ? 0 : Math.min(now.limit, handedOver);
      if (now.isIn && !isStaying && (isStill ? handedOver < 0 : handedOver <= gone))
        now.isIn = false;
      const target = now.isIn ? now.limit : away;
      const time = performance.now();
      const isHandedOver = wasIn && !now.isIn && now.offset <= gone + step + 1;
      if (now.isIn !== wasIn && !isHandedOver)
        now.slide = { from: now.offset, at: time };
      else if (now.isIn && !now.slide && Math.abs(target - now.offset) > step + 1)
        now.slide = { from: now.offset, at: time };
      if (isStill) now.slide = null;
      const done = now.slide ? Math.min(1, (time - now.slide.at) / SLIDE) : 1;
      now.offset = now.slide
        ? target + (now.slide.from - target) * (1 - done) ** 3
        : target;
      if (done === 1) now.slide = null;

      const isShown = now.isIn || !!now.slide;
      const edge = height - 1 + now.offset;
      const isStuck =
        isShown && toolsHeight > 0 && (place.toolsStart ?? 0) < place.edge + edge;
      block.style.visibility = isShown ? "visible" : "hidden";
      block.style.transform = now.offset
        ? `translate3d(0px, ${now.offset}px, 0px)`
        : "";
      block.style.willChange = isShown && now.offset ? "transform" : "";
      block.dataset.joined = String(isStuck);
      if (!tools) return;
      tools.style.top = `${top + edge}px`;
      tools.dataset.pinned = String(isStuck);
    },
    [blockRef, toolsRef],
  );

  const frame = useRef(0);
  /** Updates in the next frame, and on while the block slides. */
  const schedule = useCallback(
    (isByHand = false) => {
      state.current.isByHand = state.current.isByHand || isByHand;
      if (frame.current) return;
      const run = () => {
        frame.current = 0;
        const { isByHand } = state.current;
        state.current.isByHand = false;
        update(isByHand);
        if (state.current.slide) frame.current = requestAnimationFrame(run);
      };
      frame.current = requestAnimationFrame(run);
    },
    [update],
  );

  useLayoutEffect(() => {
    latest.current = { isNeeded, isFrozen, measures, readPlace };
    // A render may have changed what the block measures.
    if (!isEnabled) return;
    update(false);
    if (state.current.slide) schedule();
  });

  useEffect(() => {
    if (!isEnabled) return;
    // When the player last scrolled by hand, and when that last moved the page.
    let input = Number.NEGATIVE_INFINITY;
    let moved = Number.NEGATIVE_INFINITY;
    const onInput = () => {
      input = performance.now();
    };
    let isTouched = false;
    let settling: ReturnType<typeof setTimeout> | undefined;
    const settle = () => {
      clearTimeout(settling);
      if (isTouched) return;
      settling = setTimeout(() => {
        update(false, true);
        if (state.current.slide) schedule();
      }, SETTLE_AFTER);
    };
    const onKey = ({ key }: KeyboardEvent) => {
      if (SCROLL_KEYS.includes(key)) onInput();
    };
    // A finger set down ends the momentum, so what a tap does to the page is its own.
    const onTouch = () => {
      isTouched = true;
      input = moved = Number.NEGATIVE_INFINITY;
    };
    const onRelease = ({ touches }: TouchEvent) => {
      isTouched = touches.length > 0;
      settle();
    };
    const onScroll = () => {
      settle();
      const now = performance.now();
      const isByHand = Math.min(now - input, now - moved) < MOMENTUM_GAP;
      if (isByHand) moved = now;
      schedule(isByHand);
    };
    const onResize = () => schedule();
    const onFocus = ({ target }: FocusEvent) => {
      if (state.current.isIn || !toolsRef.current?.contains(target as Node)) return;
      const place = latest.current.readPlace();
      if (place?.toolsPlace == null || place.toolsPlace >= place.edge) return;
      // The browser scrolls to the tools' own place; they come to the player instead.
      const from = state.current.y;
      requestAnimationFrame(() => {
        if (place.scroller.scrollTop !== from) place.scroller.scrollTop = from;
        schedule();
      });
    };
    const passive = { capture: true, passive: true };
    document.addEventListener("scroll", onScroll, passive);
    document.addEventListener("touchstart", onTouch, passive);
    document.addEventListener("touchmove", onInput, passive);
    document.addEventListener("touchend", onRelease, passive);
    document.addEventListener("touchcancel", onRelease, passive);
    document.addEventListener("wheel", onInput, passive);
    document.addEventListener("keydown", onKey, true);
    document.addEventListener("focusin", onFocus);
    window.addEventListener("resize", onResize);
    const rest = state.current;
    return () => {
      document.removeEventListener("scroll", onScroll, true);
      document.removeEventListener("touchstart", onTouch, true);
      document.removeEventListener("touchmove", onInput, true);
      document.removeEventListener("touchend", onRelease, true);
      document.removeEventListener("touchcancel", onRelease, true);
      document.removeEventListener("wheel", onInput, true);
      document.removeEventListener("keydown", onKey, true);
      document.removeEventListener("focusin", onFocus);
      window.removeEventListener("resize", onResize);
      clearTimeout(settling);
      cancelAnimationFrame(frame.current);
      frame.current = 0;
      Object.assign(rest, AT_REST);
    };
  }, [isEnabled, update, schedule, toolsRef]);

  /** Whether the block shows, or is on its way in. */
  const isIn = useCallback(() => state.current.isIn, []);
  /**
   * The page moves itself to `to` under the block, which stays there over the page's own
   * parts until the page is scrolled on; null lets it go.
   */
  const hold = useCallback((to: number | null) => {
    const now = state.current;
    now.held = to !== null && now.isIn ? { to, isThere: false } : null;
  }, []);
  return { isIn, hold };
};

/**
 * Whether the block is in after a scroll to `y`, and the turning point the next scroll is
 * measured from: the highest place while it is in, the lowest while it is away.
 */
export const nextIn = ({
  isIn,
  turn,
  y: scrolled,
  end,
  edge,
  last,
  away,
  height,
  isByHand,
  isUsed,
}: Pick<PagePlace, "y" | "end" | "edge" | "last"> & {
  isIn: boolean;
  turn: number;
  /** The offset, below zero, at which nothing of the block shows. */
  away: number;
  height: number;
  isByHand: boolean;
  isUsed: () => boolean;
}) => {
  // Pulled past either end, a page springs back without the player turning around.
  const y = Math.max(0, Math.min(scrolled, end));
  // A list hardly longer than the screen keeps the tools it would just scroll away.
  const isGone = last < edge;
  const isShort = isGone && edge - last + end - y < -away;
  if (isShort && end - y <= END) return { isIn: true, turn: y };
  if (!isByHand) return { isIn, turn: y };
  if (isIn) {
    const highest = Math.min(turn, y);
    return y - highest >= HIDE_AFTER && !isShort && !isUsed()
      ? { isIn: false, turn: y }
      : { isIn, turn: highest };
  }
  const lowest = Math.max(turn, y);
  // Nearer to the page's own parts, those come into sight before the block is of use.
  return lowest - y >= SHOW_AFTER && last + height < edge
    ? { isIn: true, turn: y }
    : { isIn, turn: lowest };
};

/**
 * How far the page's own parts have pushed the block up: gone by when the lowest one it
 * repeats comes in under the top edge.
 */
export const handOver = ({
  edge,
  first,
  height,
  gone,
}: Pick<PagePlace, "edge" | "first"> & { height: number; gone: number }) =>
  Math.max(gone, Math.min(0, edge - height - first));

/** Typed in, reached by keyboard, or with a menu of its own open. */
const isInUse = (part: HTMLElement | null) =>
  !!part?.querySelector('input:focus, :focus-visible, [data-state="open"]');

const prefersStill = () =>
  !!window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;

const AT_REST = {
  isIn: false,
  /** Where the page moved itself under the block; see `hold`. */
  held: null as { to: number; isThere: boolean } | null,
  isByHand: false,
  turn: 0,
  y: 0,
  /** From the block's place, up to where nothing of it shows. */
  offset: 0,
  /** The furthest the hand-over has pushed the block since it came in. */
  limit: 0,
  slide: null as { from: number; at: number } | null,
};

const HIDE_AFTER = 24;
const SHOW_AFTER = 10;
const END = 8;

/** How long the block slides, in milliseconds. */
const SLIDE = 180;

/** Scrolling has stopped once nothing moved for this long, in milliseconds. */
const SETTLE_AFTER = 120;

/** Momentum after a swipe scrolls without a longer pause than this, in milliseconds. */
const MOMENTUM_GAP = 300;

const SCROLL_KEYS = ["ArrowDown", "ArrowUp", "PageDown", "PageUp", "End", "Home", " "];

export type BlockMeasures = {
  /** What the copy takes above the tools; zero where there is no room to pin it. */
  height: number;
  /** What the tools take, or zero where they do not stick. */
  toolsHeight: number;
  /** The sticky offset of the block's place. */
  top: number;
};

/** The page in one frame, from the top of the window. */
export type PagePlace = {
  scroller: Element;
  y: number;
  /** The furthest the page scrolls. */
  end: number;
  /** The upper edge the block pins to. */
  edge: number;
  /** The lower edge of the page's lowest part that the copy repeats. */
  first: number;
  /** The lower edge of the last part to scroll away, the tools included. */
  last: number;
  /** The upper and lower edge of the tools' own place. */
  toolsStart: number | null;
  toolsPlace: number | null;
};
