import { useStore } from "jotai";
import { useCallback, useContext, useLayoutEffect } from "react";
import {
  pendingResidentVisitAtom,
  type ResidentVisit,
} from "@/libs/quest/missionEncounter";
import {
  ScreenDismissContext,
  type ScreenDismissGuard,
} from "@/screens/ScreenNavigationContext";

/** Keep the reply observer mounted when Escape or the surrounding map can close a conversation. */
export const useConversationDismissal = (pending: boolean, visit?: ResidentVisit) => {
  const dismissGuard = useContext(ScreenDismissContext);
  const store = useStore();
  const dismiss = useCallback<ScreenDismissGuard>(
    (leave) => {
      if (!pending) leave();
    },
    [pending],
  );
  useLayoutEffect(() => {
    if (!pending) return;
    if (dismissGuard) dismissGuard.current = dismiss;
    if (visit) store.set(pendingResidentVisitAtom, visit);
    return () => {
      if (dismissGuard?.current === dismiss) dismissGuard.current = null;
      if (visit && store.get(pendingResidentVisitAtom) === visit)
        store.set(pendingResidentVisitAtom, null);
    };
  }, [dismissGuard, dismiss, pending, visit, store]);
  return dismiss;
};
