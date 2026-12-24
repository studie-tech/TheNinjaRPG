"use client";

import type React from "react";
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { usePinnedBlock } from "@/hooks/usePinnedBlock";
import { getScrollBehavior } from "@/utils/dom";

/**
 * The block the Items page pins to the top on phones: what of it has room, where, and the
 * page's own scrolling around it. How it comes and goes is `usePinnedBlock`'s.
 *
 * Its first row, with the page switch, is there in every mode; in Gear it holds the loadout
 * too and stands over the worn slots and the bag's own tools (bags, search, filter, item
 * types). Row and slots are a copy laid over the page; the tools are the bag's own elements,
 * held by `position: sticky`. Neither takes part in the page's flow, so nothing moves when
 * they pin. `topEdge` and `bottomEdge` are empty sticky elements, so their places say where
 * the layout's own bars end.
 *
 * A sheet can open under row and slots: `dock` brings the page to where they pin, and
 * `undock` scrolls it back, unless the player has scrolled on since or `keepPlace` was
 * called.
 *
 * The slots can be folded away. `refold` does that with the page standing still, so items
 * keep their place and only more or fewer of them show; just where the list starts, its
 * first items stay right below the block.
 *
 * `isEnabled` is the one switch: while it is off nothing is measured, whoever asks, and so
 * nothing pins. It has to be off where sticky cannot hold, see `holdsSticky`.
 */
export const useGearStrip = ({
  isEnabled,
  isGear,
  isSelecting,
  isFolded,
  staysFolded,
  isNeeded,
  isFrozen,
  repeated,
  block: blockRef,
  character: characterRef,
  row: rowRef,
  slots: slotsRef,
  bag: bagRef,
  bagTitle: bagTitleRef,
  tools: toolsRef,
  topEdge: topEdgeRef,
  bottomEdge: bottomEdgeRef,
  sheetFrame,
}: {
  isEnabled: boolean;
  /** Gear is shown; the other modes pin the first row alone. */
  isGear: boolean;
  /** Stacks are being selected, with the select panel at the foot of the bag. */
  isSelecting: boolean;
  /** The slots are folded away now. */
  isFolded: boolean;
  /** The player keeps them folded, also while an open card unfolds them. */
  staysFolded: boolean;
  /** See `usePinnedBlock`. */
  isNeeded: boolean;
  isFrozen: boolean;
  /** The page's own lowest part that row, or slots, repeat. */
  repeated: (withSlots: boolean) => Element | null | undefined;
  block: ElementRef;
  character: ElementRef;
  /** The pinned block's row and slots, which keep their measures while they are hidden. */
  row: ElementRef;
  slots: ElementRef;
  bag: ElementRef;
  /** The bag's title; its tools start right below it. */
  bagTitle: ElementRef;
  tools: ElementRef;
  topEdge: ElementRef;
  bottomEdge: ElementRef;
  /** What the sheets are placed in, where a layout keeps them off the whole window. */
  sheetFrame?: HTMLElement;
}) => {
  const [strip, setStrip] = useState(NO_STRIP);
  // The same as last measured, for what reads it outside a render.
  const measured = useRef(NO_STRIP);
  // The sticky offset of the top edge.
  const offset = useRef(0);
  const docked = useRef<{ from: number; to: number } | null>(null);
  const undocking = useRef<ReturnType<typeof setTimeout>>(undefined);
  // What the select panel takes in this selection, from its start: its notes come and go,
  // and must not pin and unpin the gear with them.
  const selectHeight = useRef(0);

  const measure = useCallback(() => {
    if (!isEnabled) return;
    const [top, bottom] = [topEdgeRef.current, bottomEdgeRef.current];
    const [panel, bagBox, title] = [characterRef, bagRef, bagTitleRef].map((ref) =>
      isGear ? ref.current?.getBoundingClientRect() : undefined,
    );
    if (!top || !bottom) return;
    if (isGear && (!panel?.height || !bagBox || !title)) return;
    const rowHeight = rowRef.current?.offsetHeight ?? 0;
    const slotsHeight = slotsRef.current?.offsetHeight ?? 0;
    const toolsHeight = (isGear && toolsRef.current?.offsetHeight) || 0;
    const view = viewHeights(top, bottom);
    if (!isSelecting) selectHeight.current = 0;
    else if (!selectHeight.current) {
      const panel = document.querySelector<HTMLElement>("[data-select-panel]");
      selectHeight.current = (panel?.offsetHeight ?? 0) + SELECT_NOTES * textScale();
    }
    const pins = pinnedParts({
      room: view.small - selectHeight.current,
      rowHeight: rowHeight + BORDER,
      slotsHeight,
      toolsHeight,
      isFolded: isFolded || !isGear,
      textScale: textScale(),
      isUsingTools:
        isSelecting || !!toolsRef.current?.querySelector('input[type="search"]'),
    });
    const pinsTools = isGear && pins.tools;
    const height = pins.row ? rowHeight + BORDER + (pins.slots ? slotsHeight : 0) : 0;
    const next: Strip = {
      top: Math.round(pinnedAt(top) - (sheetFrame?.getBoundingClientRect().top ?? 0)),
      height,
      toolsHeight,
      pinsRow: pins.row,
      pinsSlots: pins.slots,
      pinsTools,
      minBagHeight:
        pins.row && title && bagBox
          ? Math.ceil(
              title.bottom -
                bagBox.top +
                view.large -
                (staysFolded ? rowHeight + BORDER : height),
            )
          : undefined,
      isBagBelow: !!title && title.bottom > bottom.getBoundingClientRect().top + 1,
    };
    measured.current = next;
    offset.current = pixels(getComputedStyle(top).top);
    setStrip((old) =>
      (Object.keys(next) as (keyof Strip)[]).every((key) => old[key] === next[key])
        ? old
        : next,
    );
  }, [
    isEnabled,
    isGear,
    isSelecting,
    isFolded,
    staysFolded,
    characterRef,
    rowRef,
    slotsRef,
    bagRef,
    bagTitleRef,
    toolsRef,
    topEdgeRef,
    bottomEdgeRef,
    sheetFrame,
  ]);

  // For what runs after a render that changed what is measured.
  const latestMeasure = useRef(measure);
  useLayoutEffect(() => {
    latestMeasure.current = measure;
    measure();
  }, [measure]);

  const scroller = useCallback(() => {
    const top = topEdgeRef.current;
    return top && (scrollParent(top) ?? document.scrollingElement);
  }, [topEdgeRef]);

  const { isIn, hold } = usePinnedBlock({
    isEnabled,
    isNeeded,
    isFrozen,
    block: blockRef,
    tools: toolsRef,
    measures: () => {
      const { height, pinsTools, toolsHeight } = measured.current;
      return { height, toolsHeight: pinsTools ? toolsHeight : 0, top: offset.current };
    },
    place: () => {
      const page = scroller();
      const { pinsRow, pinsSlots, toolsHeight } = measured.current;
      const first = repeated(pinsSlots)?.getBoundingClientRect();
      const edge = topEdgeRef.current?.getBoundingClientRect().top;
      if (!page || !pinsRow || !first?.height || edge === undefined) return null;
      const toolsStart = isGear
        ? (bagTitleRef.current?.getBoundingClientRect().bottom ?? null)
        : null;
      const toolsPlace = toolsStart === null ? null : toolsStart + toolsHeight;
      return {
        scroller: page,
        y: page.scrollTop,
        end: page.scrollHeight - page.clientHeight,
        edge,
        first: first.bottom,
        last: toolsPlace ?? first.bottom,
        toolsStart,
        toolsPlace,
      };
    },
  });

  /** How far the page is above the place where the bag's list starts under the block. */
  const listStart = useCallback(() => {
    const top = topEdgeRef.current;
    const title = bagTitleRef.current?.getBoundingClientRect();
    const page = scroller();
    if (!top || !page || !title) return null;
    const pinned = pinnedAt(top) + (isIn() ? measured.current.height : 0);
    return { scroller: page, distance: Math.ceil(title.bottom - pinned) };
  }, [topEdgeRef, bagTitleRef, scroller, isIn]);

  const dock = useCallback(() => {
    const [top, page] = [topEdgeRef.current, scroller()];
    if (!top || !page) return;
    clearTimeout(undocking.current);
    const distance = Math.ceil(top.getBoundingClientRect().top - pinnedAt(top));
    // Within a pixel it already stands there: layouts place it on fractions of one.
    if (distance <= 1) return;
    docked.current = { from: page.scrollTop, to: page.scrollTop + distance };
    scrollPage(page, docked.current.to, false);
  }, [topEdgeRef, scroller]);

  const undock = useCallback(() => {
    // Once the block has gone, which would else slide over what is above the page.
    undocking.current = setTimeout(() => {
      const [place, page] = [docked.current, scroller()];
      docked.current = null;
      if (!place || !page || Math.abs(page.scrollTop - place.to) > 1) return;
      scrollPage(page, place.from, true);
    }, UNDOCK_AFTER);
  }, [scroller]);

  const keepPlace = useCallback(() => {
    docked.current = null;
    hold(null);
  }, [hold]);

  /** Runs a change that folds or unfolds the slots; returns whether they show then. */
  const refold = useCallback(
    (change: () => void) => {
      // Under a docked sheet the page keeps the place it scrolls back from.
      if (docked.current) {
        flushSync(change);
        return measured.current.pinsSlots;
      }
      const before = listStart();
      const showedStart = (before?.distance ?? 0) >= -1;
      if (before) hold(before.scroller.scrollTop);
      // At once, with the new measures, so that the page is already as long as it needs.
      flushSync(change);
      const start = listStart();
      if (!start || !measured.current.pinsRow) return false;
      const { scroller, distance } = start;
      if (distance > 0 || (showedStart && distance < 0)) {
        const to = scroller.scrollTop + distance;
        hold(to);
        scrollPage(scroller, to, false);
      }
      return measured.current.pinsSlots;
    },
    [listStart, hold],
  );

  /**
   * Scrolls up to the list's start where that is under the block. After a change of the
   * tools alone (`isSameList`), which can make the block higher, only if it showed before.
   */
  const restartList = useCallback(
    (isSameList = false) => {
      const before = listStart();
      latestMeasure.current();
      const start = listStart();
      if (!before || !start || start.distance >= 0) return;
      if (isSameList && before.distance < -1) return;
      const to = start.scroller.scrollTop + start.distance;
      hold(to);
      scrollPage(start.scroller, to, false);
    },
    [listStart, hold],
  );

  useEffect(() => {
    if (!isEnabled) return;
    let frame = 0;
    // Scrolling changes nothing here but whether the bag is still below the fold.
    const onScroll = () => {
      const { isBagBelow } = measured.current;
      const title = isGear ? bagTitleRef.current?.getBoundingClientRect() : undefined;
      const foot = bottomEdgeRef.current?.getBoundingClientRect();
      const isBelow = !!title && !!foot && title.bottom > foot.top + 1;
      if (isBelow === isBagBelow) return;
      measured.current = { ...measured.current, isBagBelow: isBelow };
      setStrip(measured.current);
    };
    const schedule = () => {
      if (frame) return;
      frame = requestAnimationFrame(() => {
        frame = 0;
        measure();
      });
    };
    // A layout's dialog that zooms in scales every box until its animation is over.
    const onAnimationEnd = ({ target }: AnimationEvent) => {
      if (target instanceof Node && target.contains(topEdgeRef.current)) schedule();
    };
    // Captured on the document: the page scrolls in the window or in a layout's dialog.
    document.addEventListener("scroll", onScroll, { capture: true, passive: true });
    document.addEventListener("animationend", onAnimationEnd, true);
    window.addEventListener("resize", schedule);
    const observer =
      typeof ResizeObserver === "undefined" ? null : new ResizeObserver(schedule);
    for (const { current } of [characterRef, rowRef, slotsRef, toolsRef])
      if (current) observer?.observe(current);
    return () => {
      cancelAnimationFrame(frame);
      document.removeEventListener("scroll", onScroll, { capture: true });
      document.removeEventListener("animationend", onAnimationEnd, true);
      window.removeEventListener("resize", schedule);
      observer?.disconnect();
    };
  }, [
    isEnabled,
    isGear,
    measure,
    characterRef,
    rowRef,
    slotsRef,
    toolsRef,
    bagTitleRef,
    topEdgeRef,
    bottomEdgeRef,
  ]);

  useEffect(() => {
    if (!isEnabled) return;
    return () => {
      measured.current = NO_STRIP;
      setStrip(NO_STRIP);
    };
  }, [isEnabled]);

  /**
   * Brings the list's start up, unless it is there already; in the next frame, when what
   * has just opened is laid out. It stops below the block's place, also while the block is
   * away: there the page stays however short the list becomes, see `minBagHeight`.
   * `isToEdge` goes on to the top edge. Returns how to call that off.
   */
  const raiseList = useCallback(
    (isToEdge = false) => {
      const frame = requestAnimationFrame(() => {
        latestMeasure.current();
        const start = measured.current.pinsTools ? listStart() : null;
        if (!start) return;
        const place = isToEdge || isIn() ? 0 : measured.current.height;
        const distance = start.distance - place;
        if (distance <= 1) return;
        const to = start.scroller.scrollTop + distance;
        hold(to);
        scrollPage(start.scroller, to, true);
      });
      return () => cancelAnimationFrame(frame);
    },
    [listStart, hold, isIn],
  );

  // The select panel takes the foot of the screen, so the list makes all room for it.
  useEffect(() => {
    if (!isEnabled || !isSelecting) return;
    return raiseList(true);
  }, [isEnabled, isSelecting, raiseList]);

  return {
    ...strip,
    isBlockIn: isIn,
    dock,
    undock,
    keepPlace,
    refold,
    restartList,
    raiseList,
  };
};

/**
 * Whether sticky elements in the page hold to what scrolls it. A layout's content column is
 * a scroll container of its own unless the rule in globals.css clips it. What a browser made
 * of that rule shows in the column's style, so nothing else has to know what it needs.
 */
export const holdsSticky = (page: HTMLElement) => {
  const column = page.closest("[data-reading-surface]");
  return (
    !column ||
    !["auto", "scroll", "hidden"].includes(getComputedStyle(column).overflowX)
  );
};

/**
 * What the screen has room to pin and still shows a whole row of items: scrolling
 * down takes it out of their way, see `usePinnedBlock`. All of it, if it can; else
 * row and slots, unless the slots are folded or the tools in use (searching, selecting);
 * else row and tools. The row goes last, as the way around the page.
 */
export const pinnedParts = ({
  room,
  rowHeight,
  slotsHeight,
  toolsHeight,
  isFolded,
  isUsingTools,
  textScale = 1,
}: {
  /** The height between the layout's bars, less the select panel. */
  room: number;
  rowHeight: number;
  slotsHeight: number;
  toolsHeight: number;
  isFolded: boolean;
  isUsingTools: boolean;
  /** The player's Text Size setting. */
  textScale?: number;
}) => {
  const itemRow = TILE_REST + TILE_TEXT * textScale;
  const left = room - rowHeight;
  // The slots leave the items a little more, and in use the tools go before them.
  const hasSlots = (height: number) =>
    !isFolded && left - height >= itemRow * (isUsingTools ? 1.5 : 1.2);
  if (hasSlots(slotsHeight + toolsHeight))
    return { row: true, slots: true, tools: true };
  if (!isUsingTools && hasSlots(slotsHeight))
    return { row: true, slots: true, tools: false };
  return { row: left >= itemRow, slots: false, tools: left - toolsHeight >= itemRow };
};

/**
 * One row of tiles on a phone 390px wide, where three share it: a name of two lines with
 * its note, and the art with all gaps.
 */
const TILE_TEXT = 44;
const TILE_REST = 102;

/** A little longer than the block slides, in milliseconds. */
const UNDOCK_AFTER = 200;

/** The line below row and slots. */
const BORDER = 1;

/** Room for the notes the select panel shows once stacks are ticked. */
const SELECT_NOTES = 36;

const NO_STRIP: Strip = {
  top: 0,
  height: 0,
  toolsHeight: 0,
  pinsRow: false,
  pinsSlots: false,
  pinsTools: false,
  minBagHeight: undefined,
  isBagBelow: false,
};

/**
 * The height between the two sticky edges in whatever scrolls the page, with the browser's
 * own bars shown (`small`) and slid away (`large`). Both stay the same while those move.
 */
const viewHeights = (top: HTMLElement, bottom: HTMLElement) => {
  const offsets =
    pixels(getComputedStyle(top).top) + pixels(getComputedStyle(bottom).bottom);
  const scroller = scrollParent(top);
  if (scroller) {
    const { paddingTop, paddingBottom } = getComputedStyle(scroller);
    // Sticky offsets count from inside the scroller's padding.
    const height =
      scroller.clientHeight - pixels(paddingTop) - pixels(paddingBottom) - offsets;
    return { small: height, large: height };
  }
  const heightOf = (view: "small" | "large") =>
    top.querySelector<HTMLElement>(`[data-view="${view}"]`)?.offsetHeight ||
    window.innerHeight;
  return { small: heightOf("small") - offsets, large: heightOf("large") - offsets };
};

/** Where the empty top edge sticks, from the top of the window. */
const pinnedAt = (top: HTMLElement) => {
  const offset = pixels(getComputedStyle(top).top);
  const scroller = scrollParent(top);
  if (!scroller) return offset;
  return (
    scroller.getBoundingClientRect().top +
    pixels(getComputedStyle(scroller).paddingTop) +
    offset
  );
};

const scrollPage = (scroller: Element, top: number, isSmooth: boolean) =>
  scroller.scrollTo?.({
    top,
    behavior: isSmooth ? getScrollBehavior() : "instant",
  });

/** The Text Size setting as `useFontScale` puts it on the page. */
const textScale = () =>
  pixels(getComputedStyle(document.documentElement).getPropertyValue("--font-scale")) ||
  1;

const pixels = (length: string) => Number.parseFloat(length) || 0;

/** The element that scrolls the page, or null for the window. */
const scrollParent = (element: HTMLElement) => {
  let parent = element.parentElement;
  while (parent && parent !== document.body) {
    if (["auto", "scroll"].includes(getComputedStyle(parent).overflowY)) return parent;
    parent = parent.parentElement;
  }
  return null;
};

type ElementRef = React.RefObject<HTMLElement | null>;

type Strip = {
  /** Where the block's upper edge pins, from the top of the sheets' frame. */
  top: number;
  /** What the row, with the slots where they show, takes above the tools. */
  height: number;
  toolsHeight: number;
  /** What there is room to pin; see `pinnedParts`. */
  pinsRow: boolean;
  pinsSlots: boolean;
  pinsTools: boolean;
  /**
   * How high the bag's panel is at least, so that the page can always scroll to where the
   * list starts under the block, however few items it holds.
   */
  minBagHeight: number | undefined;
  /** The bag's title is still below the fold. */
  isBagBelow: boolean;
};
