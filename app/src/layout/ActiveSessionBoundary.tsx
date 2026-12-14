"use client";

import { useSession } from "@clerk/nextjs";
import { Provider as AtomProvider } from "jotai";
import { useLayoutEffect, useState } from "react";
import { NavigationProvider } from "@/layout/NavigationProvider";
import { activeSessionKey } from "@/libs/activeSession";
import { syncPlayerDraftSession } from "@/libs/playerDrafts";

/**
 * Rebuilds the app when the active Clerk session changes, so nothing tied to the previous
 * account (the QueryClient, atom store, Pusher subscriptions, page state) survives a switch
 * or sign-out. Unlike Clerk's MultisessionAppSupport, the session clerk-js reports once
 * it has loaded does not count as a change from the hydrated tree, and the key is left
 * alone while Clerk is loading, so a switch rebuilds the tree once rather than twice.
 */
export const ActiveSessionBoundary: React.FC<{ children: React.ReactNode }> = ({
  children,
}) => {
  const { isLoaded, session } = useSession();
  // Both are set during render rather than in an effect, so no committed render carries
  // a key that a later one would change.
  const [firstSessionId, setFirstSessionId] = useState<string | null | undefined>(
    undefined,
  );
  const [key, setKey] = useState("initial");
  if (isLoaded) {
    const sessionId = session?.id ?? null;
    const first = firstSessionId === undefined ? sessionId : firstSessionId;
    if (firstSessionId === undefined) setFirstSessionId(first);
    const next = activeSessionKey({ sessionId, firstSessionId: first });
    if (next !== key) setKey(next);
  }
  useLayoutEffect(() => {
    if (isLoaded) syncPlayerDraftSession(session?.id ?? null);
  }, [isLoaded, session?.id]);
  return (
    <AtomProvider key={key}>
      <NavigationProvider>{children}</NavigationProvider>
    </AtomProvider>
  );
};
