"use client";

import { useEffect, useEffectEvent, useRef, useState } from "react";
import { safeLocalStorageGetItem, safeLocalStorageSetItem } from "@/utils/storage";

/**
 * When this character last saw their inventory on the Items page on this device, in server
 * time, for marking stacks received since. It is read once when the page opens and stays
 * fixed while the player looks, so the marks do not vanish at once. Each inventory fetch
 * that completes while the page is open and visible stores its start as the new last visit,
 * so a delivery during the read or response remains new. Cache patches from actions on the page
 * are not fetches, since deliveries made on the server since the last fetch are not in them.
 * @param userId - The character whose last visit is read and stored
 * @param inventory - The inventory query's fetch state and its data and error times
 *   (`dataUpdatedAt`, `errorUpdatedAt`, client clock)
 * @param timeDiff - Client clock minus server clock
 * @returns The last visit, or null on the first visit and until it has been read
 */
export const useItemsLastVisit = (
  userId: string | undefined,
  inventory: { isFetching: boolean; dataUpdatedAt: number; errorUpdatedAt: number },
  timeDiff: number,
) => {
  const [visit, setVisit] = useState<{
    userId: string;
    lastVisit: Date | null;
    openedAt: number;
  } | null>(null);
  const fetchStartedAt = useRef<number | null>(null);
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
  // Reads the latest clock offset; a new offset is not a new fetch, so it stores nothing.
  const store = useEffectEvent((key: string, startedAt: number) => {
    const { dataUpdatedAt, errorUpdatedAt } = inventory;
    // A failed fetch leaves the data of an earlier read or cache patch in place.
    if (dataUpdatedAt < errorUpdatedAt) return;
    safeLocalStorageSetItem(key, new Date(startedAt - timeDiff).toISOString());
  });
  useEffect(() => {
    if (inventory.isFetching) {
      if (fetchStartedAt.current === null) fetchStartedAt.current = Date.now();
      return;
    }
    const startedAt = fetchStartedAt.current;
    fetchStartedAt.current = null;
    // A fetch that ends without new data (cancelled) leaves the cached read from before the
    // page opened, and a fetch completing in a background tab is not seen.
    if (
      startedAt === null ||
      !current ||
      inventory.dataUpdatedAt < Math.max(current.openedAt, startedAt)
    )
      return;
    if (document.visibilityState !== "visible") return;
    store(lastVisitKey(current.userId), startedAt);
  }, [current, inventory.isFetching]);
  return current?.lastVisit ?? null;
};

const lastVisitKey = (userId: string) => `items:seenAt:${userId}`;
