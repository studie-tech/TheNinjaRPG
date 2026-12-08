"use client";

import { useEffect, useEffectEvent, useState } from "react";
import { safeLocalStorageGetItem, safeLocalStorageSetItem } from "@/utils/storage";

/**
 * When this character's last visit to the Items page on this device ended, in server time,
 * for marking stacks received since. It is read once when the page opens and stays fixed
 * while the player looks, so the marks do not vanish at once. Opening the page, leaving it
 * and hiding or closing the tab store the current server time as the new last visit.
 * Null on the first visit and until the stored time has been read.
 */
export const useItemsLastVisit = (userId: string | undefined, timeDiff: number) => {
  const [visit, setVisit] = useState<{ userId: string; lastVisit: Date | null } | null>(
    null,
  );
  // The measured clock offset can change while the page is open; it must not restart the visit.
  const serverNow = useEffectEvent(() => new Date(Date.now() - timeDiff).toISOString());
  useEffect(() => {
    if (!userId) return;
    const key = `items:seenAt:${userId}`;
    const stored = safeLocalStorageGetItem(key);
    const store = () => safeLocalStorageSetItem(key, serverNow());
    const onHidden = () => {
      if (document.visibilityState === "hidden") store();
    };
    store();
    setVisit({ userId, lastVisit: stored ? new Date(stored) : null });
    // Closing the tab or switching away does not unmount the page.
    window.addEventListener("pagehide", store);
    document.addEventListener("visibilitychange", onHidden);
    return () => {
      window.removeEventListener("pagehide", store);
      document.removeEventListener("visibilitychange", onHidden);
      store();
    };
  }, [userId]);
  // A visit read for another character marks nothing until this one's is read.
  return visit && visit.userId === userId ? visit.lastVisit : null;
};
