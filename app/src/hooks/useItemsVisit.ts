"use client";

import { useEffect, useEffectEvent, useState } from "react";
import type { ItemsVisit } from "@/libs/itemsPage";
import { safeLocalStorageGetItem, safeLocalStorageSetItem } from "@/utils/storage";

/**
 * The player's current visit to the Items page, for marking stacks that arrived since the
 * last one. The previous visit's end is read once when the page opens and stays fixed while
 * the player looks, so the marks do not vanish at once. Opening and leaving the page both
 * store the current server time for this character on this device, so stacks made on the
 * page are not new on the next visit. Null until the stored time has been read.
 */
export const useItemsVisit = (userId: string | undefined, timeDiff: number) => {
  const [visit, setVisit] = useState<(ItemsVisit & { userId: string }) | null>(null);
  // The measured clock offset can change while the page is open; it must not restart the visit.
  const serverNow = useEffectEvent(() => new Date(Date.now() - timeDiff));
  useEffect(() => {
    if (!userId) return;
    const key = `items:seenAt:${userId}`;
    const stored = safeLocalStorageGetItem(key);
    const seenAt = stored ? new Date(stored) : null;
    const startedAt = serverNow();
    safeLocalStorageSetItem(key, startedAt.toISOString());
    setVisit({
      userId,
      seenAt: seenAt && !Number.isNaN(seenAt.getTime()) ? seenAt : null,
      startedAt,
    });
    return () => {
      safeLocalStorageSetItem(key, serverNow().toISOString());
    };
  }, [userId]);
  // A visit read for another character marks nothing until this one's is read.
  return visit && visit.userId === userId ? visit : null;
};
