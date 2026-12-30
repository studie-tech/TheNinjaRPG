"use client";

import type { RefObject } from "react";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { api } from "@/app/_trpc/client";
import type { Jutsu, UserJutsuWithRelations } from "@/drizzle/schema";
import { isNarrowPage } from "@/layout/items/controls";
import { isTyping } from "@/utils/dom";

/**
 * The jutsu whose details are open, owned or not, held by its id. One that is forgotten or
 * evolved closes with them; one that is learned goes on as owned. The list keeps the tile
 * the player looks at in place when its columns change, and closing gives the focus back to
 * where the jutsu was opened.
 */
export const useOpenedJutsu = ({
  rootRef,
  listRef,
  headingRef,
  userJutsus,
  catalogue,
  onOpen,
}: {
  rootRef: RefObject<HTMLElement | null>;
  listRef: RefObject<HTMLElement | null>;
  headingRef: RefObject<HTMLElement | null>;
  userJutsus: UserJutsuWithRelations[] | undefined;
  /** Jutsu not owned that are loaded already. */
  catalogue: Jutsu[] | undefined;
  /** Another jutsu is about to open. */
  onOpen: () => void;
}) => {
  /** What gets the focus back once the details close. */
  const openerRef = useRef<JutsuOpener | null>(null);
  /** A tile and where it stood, kept while the list changes its columns. */
  const placeRef = useRef<ReturnType<typeof measurePlace>>(null);
  const wasOpenRef = useRef(false);
  const [opened, setOpened] = useState<(JutsuOpener & { isOwned: boolean }) | null>(
    null,
  );
  const openId = opened?.jutsuId ?? null;

  const row = userJutsus?.find((entry) => entry.jutsuId === openId);
  if (opened && row && !opened.isOwned) setOpened({ ...opened, isOwned: true });
  if (opened?.isOwned && userJutsus && !row) setOpened(null);

  const listed = row?.jutsu ?? catalogue?.find((entry) => entry.id === openId);
  // One waiting in the queue can be opened before its catalogue page is there.
  const read = api.jutsu.get.useQuery(
    { id: openId ?? "" },
    { enabled: !!openId && !!userJutsus && !listed },
  );
  // A search can take it out of the catalogue, and what was shown stays until it is read.
  const [last, setLast] = useState<Jutsu>();
  if (listed && listed !== last) setLast(listed);
  const jutsu = [listed, read.data, last].find((entry) => entry && entry.id === openId);
  const hasJutsu = !!jutsu;

  const close = () => {
    placeRef.current = measurePlace(listRef.current, openId);
    openerRef.current = opened;
    setOpened(null);
  };
  const open = (jutsuId: string, from: JutsuOpener["from"]) => {
    if (openId === jutsuId) return close();
    show(jutsuId, from);
  };
  /** Opens it, or leaves it open. */
  const show = (jutsuId: string, from: JutsuOpener["from"]) => {
    if (openId === jutsuId) return;
    onOpen();
    placeRef.current = measurePlace(listRef.current, jutsuId);
    setOpened({ jutsuId, from, isOwned: false });
  };

  // The list changes its columns with the details, so the tile the player looks at would
  // move away without this.
  useLayoutEffect(() => {
    const place = placeRef.current;
    placeRef.current = null;
    if (listRef.current && place) restorePlace(listRef.current, place);
  }, [openId, listRef]);

  useEffect(() => {
    if (!openId || !hasJutsu) return;
    // A mouse goes on in the list beside the details, and typing in its field; the keyboard
    // goes on in the details.
    const isBeside = !isNarrowPage(rootRef.current?.clientWidth ?? 0);
    if (isBeside && (isTyping() || !isKeyboardFocus())) return;
    headingRef.current?.focus({ preventScroll: true });
  }, [openId, hasJutsu, rootRef, headingRef]);

  useEffect(() => {
    const wasOpen = wasOpenRef.current;
    wasOpenRef.current = !!openId;
    const root = rootRef.current;
    if (!root || openId) return;
    const opener = openerRef.current;
    openerRef.current = null;
    // Without an opener something else has the focus, unless it left with the details.
    if (!wasOpen || (!opener && document.activeElement !== document.body)) return;
    const control = opener && findJutsuControl(root, opener);
    (control ?? listRef.current)?.focus({ preventScroll: true });
  }, [openId, rootRef, listRef]);

  return {
    openId,
    /** The owned one; undefined while it is not learned. */
    row,
    /** Undefined while it is read, or when that failed. */
    jutsu,
    /** It could not be read, or there is no such jutsu any more. */
    isFailed: read.isError || read.data === null,
    isRetrying: read.isFetching,
    retry: () => void read.refetch(),
    open,
    show,
    close,
    /** Closes this one, unless another was opened meanwhile. */
    closeOnly: (jutsuId: string) =>
      setOpened((current) => (current?.jutsuId === jutsuId ? null : current)),
    /** Details over the list would hide what a new choice shows. */
    uncoverList: () => {
      if (isNarrowPage(rootRef.current?.clientWidth ?? 0)) setOpened(null);
    },
  };
};

export type OpenedJutsu = ReturnType<typeof useOpenedJutsu>;

/**
 * The control of a jutsu that can take the focus: the one it was opened from, else where it
 * stands now. Details over a narrow window's list hide what is in it.
 */
export const findJutsuControl = (root: HTMLElement, { jutsuId, from }: JutsuOpener) => {
  const places = [from, ...(["tile", "slot", "queue"] as const)];
  return places
    .flatMap((place) => [
      ...root.querySelectorAll<HTMLElement>(`[data-jutsu-${place}]`),
    ])
    .find(
      (control) =>
        places.some(
          (place) => control.getAttribute(`data-jutsu-${place}`) === jutsuId,
        ) && isVisible(control),
    );
};

export const isVisible = (element: HTMLElement) =>
  getComputedStyle(element).visibility !== "hidden";

/** Whether the focus was put where it is with the keyboard. */
const isKeyboardFocus = () => !!document.activeElement?.matches(":focus-visible");

const listTiles = (list: HTMLElement) => [
  ...list.querySelectorAll<HTMLElement>("[data-jutsu-tile]"),
];

/**
 * Where a tile stands in the list's view: that of `jutsuId`, or the first in view when that
 * one is out of sight.
 */
const measurePlace = (list: HTMLElement | null, jutsuId: string | null) => {
  if (!list) return null;
  const { top, bottom } = list.getBoundingClientRect();
  const inView = listTiles(list).filter((tile) => {
    const rect = tile.getBoundingClientRect();
    return rect.bottom > top && rect.top < bottom;
  });
  const tile = inView.find((entry) => entry.dataset.jutsuTile === jutsuId) ?? inView[0];
  const id = tile?.dataset.jutsuTile;
  return id ? { jutsuId: id, offset: tile.getBoundingClientRect().top - top } : null;
};

/** Scrolls a tile back to where it stood, and as far up as it takes to show it whole. */
const restorePlace = (
  list: HTMLElement,
  { jutsuId, offset }: NonNullable<ReturnType<typeof measurePlace>>,
) => {
  const tile = listTiles(list).find((entry) => entry.dataset.jutsuTile === jutsuId);
  if (!tile) return;
  const outer = list.getBoundingClientRect();
  const inner = tile.getBoundingClientRect();
  const highest = Math.max(0, outer.height - inner.height);
  list.scrollTop += inner.top - outer.top - Math.min(offset, highest);
};

/** A jutsu and which of its places it was opened from. */
type JutsuOpener = { jutsuId: string; from: "tile" | "slot" | "queue" };
