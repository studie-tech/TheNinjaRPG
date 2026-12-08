"use client";

import { useEffect, useState } from "react";
import { safeLocalStorageGetItem, safeLocalStorageSetItem } from "@/utils/storage";

/**
 * When this character last saw their inventory on the Items page on this device, in server
 * time, for marking stacks received since. It is read once when the page opens and stays
 * fixed while the player looks, so the marks do not vanish at once. Each inventory read that
 * lands while the page is open and visible is stored as the new last visit: the player has
 * seen every stack received before it.
 * @param readAt - When the displayed inventory was read (`dataUpdatedAt`, client clock)
 * @param timeDiff - Client clock minus server clock
 * @returns The last visit, or null on the first visit and until it has been read
 */
export const useItemsLastVisit = (
  userId: string | undefined,
  readAt: number,
  timeDiff: number,
) => {
  const [visit, setVisit] = useState<{
    userId: string;
    lastVisit: Date | null;
    openedAt: number;
  } | null>(null);
  useEffect(() => {
    if (!userId) return;
    const stored = safeLocalStorageGetItem(lastVisitKey(userId));
    setVisit({
      userId,
      lastVisit: stored ? new Date(stored) : null,
      openedAt: Date.now(),
    });
  }, [userId]);
  const current = visit && visit.userId === userId ? visit : null;
  useEffect(() => {
    // A cached read shown before the page's own read lands was not seen on this visit, and
    // a refetch in a background tab is not seen at all.
    if (!current || readAt < current.openedAt) return;
    if (document.visibilityState !== "visible") return;
    safeLocalStorageSetItem(
      lastVisitKey(current.userId),
      new Date(readAt - timeDiff).toISOString(),
    );
  }, [current, readAt]);
  return current?.lastVisit ?? null;
};

const lastVisitKey = (userId: string) => `items:seenAt:${userId}`;
