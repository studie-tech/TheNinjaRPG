"use client";

import type { RefObject } from "react";
import { useEffect, useRef, useState } from "react";
import { api } from "@/app/_trpc/client";
import type { Jutsu, UserJutsuWithRelations } from "@/drizzle/schema";

/**
 * The jutsu whose details are open, owned or not, held by its id. One that is forgotten or
 * evolved closes with them; one that is learned goes on as owned. The details are a dialog,
 * which has the focus while they are open; closing gives it back to where the jutsu was
 * opened, or to where the one stands that the player went on to.
 */
export const useOpenedJutsu = ({
  rootRef,
  listRef,
  userJutsus,
  catalogue,
  readError,
  onOpen,
  onClose,
}: {
  rootRef: RefObject<HTMLElement | null>;
  listRef: RefObject<HTMLElement | null>;
  userJutsus: UserJutsuWithRelations[] | undefined;
  /** Jutsu not owned that are loaded already. */
  catalogue: Jutsu[] | undefined;
  /** Set when the owned jutsu could not be read, without which none can be shown. */
  readError: { onRetry: () => void; isRetrying: boolean } | null;
  /** Another jutsu is about to open, over the page or in place of the one that was open. */
  onOpen: (before: string | null) => void;
  /** The player closes the details. */
  onClose: () => void;
}) => {
  /** What gets the focus back once the details close. */
  const openerRef = useRef<Opened | null>(null);
  const wasOpenRef = useRef(false);
  const [opened, setOpened] = useState<Opened | null>(null);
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
  // Whether it is owned decides what its details offer.
  const jutsu = userJutsus
    ? [listed, read.data, last].find((entry) => entry && entry.id === openId)
    : undefined;
  const unread = userJutsus ? null : readError;

  const change = (next: Omit<Opened, "isOwned">) => {
    if (openId === next.jutsuId) return;
    onOpen(openId);
    setOpened({ ...next, isOwned: false });
  };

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
    // The list still stands where the first jutsu was opened.
    if (opener?.isStepped) control?.scrollIntoView({ block: "nearest" });
    (control ?? listRef.current)?.focus({ preventScroll: true });
  }, [openId, rootRef, listRef]);

  return {
    openId,
    /** Where it was opened: in the list, the loadout or the queue. */
    from: opened?.from,
    /** The owned one; undefined while it is not learned. */
    row,
    /** Undefined while it is read, or when that failed. */
    jutsu,
    /** It could not be read, or there is no such jutsu any more. */
    isFailed: !!unread || read.isError || read.data === null,
    isRetrying: unread ? unread.isRetrying : read.isFetching,
    retry: unread ? unread.onRetry : () => void read.refetch(),
    /** Opens it, or leaves it open. */
    show: (jutsuId: string, from: JutsuOpener["from"]) => change({ jutsuId, from }),
    /** Goes on to another one of where it was opened. */
    step: (jutsuId: string) =>
      opened && change({ jutsuId, from: opened.from, isStepped: true }),
    close: () => {
      onClose();
      openerRef.current = opened;
      setOpened(null);
    },
    /** Closes this one, unless another was opened meanwhile. */
    closeOnly: (jutsuId: string) =>
      setOpened((current) => (current?.jutsuId === jutsuId ? null : current)),
  };
};

export type OpenedJutsu = ReturnType<typeof useOpenedJutsu>;

/**
 * The control of a jutsu that can take the focus: the one it was opened from, else where it
 * stands now, unless that is hidden.
 */
export const findJutsuControl = (root: HTMLElement, { jutsuId, from }: JutsuOpener) => {
  const places = [from, ...(["tile", "slot", "queue"] as const)];
  const control = places
    .flatMap((place) => [
      ...root.querySelectorAll<HTMLElement>(`[data-jutsu-${place}]`),
    ])
    .find(
      (entry) =>
        places.some((place) => entry.getAttribute(`data-jutsu-${place}`) === jutsuId) &&
        isVisible(entry) &&
        !entry.closest("[inert]"),
    );
  if (control || from !== "slot") return control;
  // In narrow windows the slots stand in a closed sheet, and this line opens it.
  return (
    root.querySelector<HTMLElement>(":not([inert]) > [data-jutsu-loadout-line]") ??
    undefined
  );
};

export const isVisible = (element: HTMLElement) =>
  getComputedStyle(element).visibility !== "hidden";

/** A jutsu and which of its places it was opened from. */
type JutsuOpener = { jutsuId: string; from: "tile" | "slot" | "queue" };

type Opened = JutsuOpener & {
  isOwned: boolean;
  /** The player went on to it from another one. */
  isStepped?: boolean;
};
