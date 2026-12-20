import { useQueryClient } from "@tanstack/react-query";
import { getQueryKey } from "@trpc/react-query";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { api } from "@/app/_trpc/client";
import {
  type BattleReplayPages,
  isBattleReplayComplete,
  mergeBattleReplayTail,
} from "@/deltas/battleReplay";
import { useQueryCacheUpdate } from "@/hooks/useQueryCacheUpdate";
import { useUserInfo } from "@/utils/UserContext";

/** Follow committed recordings through bounded tail reads on the existing battle socket. */
export const useBattleReplay = (battleId: string) => {
  const client = useQueryClient();
  const utils = api.useUtils();
  const { pusher } = useUserInfo();
  const input = useMemo(() => ({ battleId }), [battleId]);
  const key = useMemo(
    () => getQueryKey(api.combat.getBattleReplay, input, "infinite"),
    [input],
  );
  const { prepareUpdate, updateCache } = useQueryCacheUpdate<BattleReplayPages>(key);
  const query = api.combat.getBattleReplay.useInfiniteQuery(input, {
    getNextPageParam: (page) => page.nextCursor,
    // Recorded prefixes are immutable; reopening follows their tail instead of rereading history.
    staleTime: Infinity,
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
    // The battle log screen explains a private battle's refusal rather than toasting it.
    meta: { explainsPrivateBattle: true },
  });
  const entries = useMemo(
    () => query.data?.pages.flatMap((page) => page.entries) ?? [],
    [query.data],
  );
  const complete = isBattleReplayComplete(query.data);
  const [isSyncing, setIsSyncing] = useState(false);
  const [syncError, setSyncError] = useState<Error>();
  const [isLiveConnected, setIsLiveConnected] = useState(false);
  const lifecycle = useRef({
    battleId,
    active: true,
    pending: true,
    refreshResults: false,
    running: undefined as Promise<void> | undefined,
  });
  const sync = useCallback(
    (refreshResults = true): Promise<void> => {
      const state = lifecycle.current;
      if (state.battleId !== battleId) return Promise.resolve();
      state.pending = true;
      if (refreshResults) state.refreshResults = true;
      if (state.running) return state.running;
      const run = async () => {
        while (state.active && state.pending) {
          const data = client.getQueryData<BattleReplayPages>(key);
          if (isBattleReplayComplete(data)) {
            state.pending = false;
            if (state.refreshResults) {
              state.refreshResults = false;
              await utils.combat.getBattleHistoryEntry.invalidate(input);
            }
            continue;
          }
          // Initial pagination owns its pending reads and retries. The queued signal runs afterward.
          if (!data || data.pages.at(-1)?.nextCursor !== undefined) return;
          const snapshot = prepareUpdate();
          if (snapshot.revision === undefined) return;
          state.pending = false;
          const refreshResults = state.refreshResults;
          state.refreshResults = false;
          setIsSyncing(true);
          // Reread the final version as well: settlement may arrive at an already seen version.
          const tail = data.pages.at(-1)?.entries.at(-1)?.battleVersion;
          const cursor = tail === undefined ? -2 : Math.max(-2, tail - 1);
          // A fighter can settle before the recording is complete; ordinary turns only read the tail.
          const resultRefresh = refreshResults
            ? utils.combat.getBattleHistoryEntry.invalidate(input)
            : undefined;
          try {
            const [page] = await Promise.all([
              utils.combat.getBattleReplay.fetch(
                { battleId, cursor },
                { staleTime: 0, gcTime: 0 },
              ),
              resultRefresh,
            ]);
            if (!state.active) return;
            await updateCache(
              (current) => mergeBattleReplayTail(current, page, cursor),
              snapshot,
            );
            if (!refreshResults) {
              if (isBattleReplayComplete(client.getQueryData(key)))
                await utils.combat.getBattleHistoryEntry.invalidate(input);
            }
            setSyncError(undefined);
          } catch (error) {
            if (state.active) setSyncError(getSyncError(error));
            state.pending = false;
          }
        }
      };
      const running = run().finally(() => {
        state.running = undefined;
        if (state.active) setIsSyncing(false);
      });
      state.running = running;
      return running;
    },
    [battleId, client, input, key, lifecycle, prepareUpdate, updateCache, utils],
  );

  useEffect(() => {
    const state = {
      battleId,
      active: true,
      pending: true,
      refreshResults: false,
      running: undefined as Promise<void> | undefined,
    };
    lifecycle.current = state;
    setIsSyncing(false);
    setSyncError(undefined);
    return () => {
      state.active = false;
    };
  }, [battleId]);
  useEffect(() => {
    if (query.hasNextPage && !query.isFetching && !query.isFetchNextPageError)
      void query.fetchNextPage();
    else if (!query.isFetching && lifecycle.current.pending) void sync(false);
  }, [
    query.hasNextPage,
    query.isFetching,
    query.isFetchNextPageError,
    query.data,
    query.fetchNextPage,
    lifecycle,
    sync,
  ]);
  useEffect(() => {
    if (complete) return;
    let lastRecovery = 0;
    const recover = () => {
      // Repeated focus/online events share a recovery window; battle events remain immediate.
      if (document.hidden || Date.now() - lastRecovery < 30_000) return;
      lastRecovery = Date.now();
      void sync();
    };
    window.addEventListener("focus", recover);
    window.addEventListener("online", recover);
    document.addEventListener("visibilitychange", recover);
    return () => {
      window.removeEventListener("focus", recover);
      window.removeEventListener("online", recover);
      document.removeEventListener("visibilitychange", recover);
    };
  }, [complete, sync]);
  useEffect(() => {
    setIsLiveConnected(false);
    // Fighter outcomes can commit independently after the recording completes.
    if (!pusher) return;
    const existing = pusher.channel(battleId);
    const channel = existing ?? pusher.subscribe(battleId);
    const changed = (payload?: { finished?: boolean }) =>
      void sync(payload?.finished === true);
    const subscribed = () => {
      setIsLiveConnected(true);
      void sync();
    };
    const connectionChanged = ({ current }: { current: string }) => {
      if (current !== "connected") setIsLiveConnected(false);
    };
    channel.bind("event", changed);
    channel.bind("pusher:subscription_succeeded", subscribed);
    pusher.connection.bind("state_change", connectionChanged);
    if (channel.subscribed) subscribed();
    return () => {
      channel.unbind("event", changed);
      channel.unbind("pusher:subscription_succeeded", subscribed);
      pusher.connection.unbind("state_change", connectionChanged);
      if (!existing) pusher.unsubscribe(battleId);
    };
  }, [battleId, pusher, sync]);

  return { query, entries, complete, sync, isSyncing, syncError, isLiveConnected };
};

const getSyncError = (error: unknown) =>
  error instanceof Error ? error : new Error("Replay updates unavailable");
