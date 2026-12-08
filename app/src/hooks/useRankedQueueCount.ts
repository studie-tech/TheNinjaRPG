import { useQueryClient } from "@tanstack/react-query";
import { getQueryKey } from "@trpc/react-query";
import type Pusher from "pusher-js";
import { useCallback, useEffect, useMemo } from "react";
import { api, type RouterOutputs } from "@/app/_trpc/client";
import { getRankedQueueCountPush, getRankedQueueStatusUpdate } from "@/deltas/pvprank";
import { useQueryCacheUpdate } from "@/hooks/useQueryCacheUpdate";
import { isRecentlyRead, updateQueryCache } from "@/utils/queryCache";

/** Reconcile the shared count after a confirmed queue change, including an in-flight cold read. */
export const useRankedQueueCountCache = () => {
  const key = useMemo(
    () => getQueryKey(api.pvpRank.getRankedQueueCount, undefined, "query"),
    [],
  );
  const { prepareUpdate, updateCache } =
    useQueryCacheUpdate<RouterOutputs["pvpRank"]["getRankedQueueCount"]>(key);
  const refreshRankedQueueCount = useCallback(
    () => updateCache(undefined, prepareUpdate()),
    [prepareUpdate, updateCache],
  );
  return { refreshRankedQueueCount };
};

/** Apply a match check's confirmed queue membership to the caller's cached queue status. */
export const useRankedQueueStatusUpdate = () => {
  const client = useQueryClient();
  return useCallback(
    (inQueue: boolean) =>
      updateQueryCache<RouterOutputs["pvpRank"]["getRankedPvpQueue"]>(
        client,
        getQueryKey(api.pvpRank.getRankedPvpQueue, undefined, "query"),
        getRankedQueueStatusUpdate(inQueue),
      ),
    [client],
  );
};

/**
 * Observe queue changes on the existing socket, which carries the count read once by the
 * writer; foreground reads recover missed or failed pushes.
 */
export const useRankedQueueCount = (enabled: boolean, pusher: Pusher | undefined) => {
  const { refreshRankedQueueCount } = useRankedQueueCountCache();
  const client = useQueryClient();
  const count = api.pvpRank.getRankedQueueCount.useQuery(undefined, {
    enabled,
    staleTime: 0,
    // Pushes carry absolute counts, never deltas, so concurrent joins, leaves and
    // matches cannot drift. Polling also covers crashes between a committed write
    // and its notification, including cleanup failures.
    refetchInterval: 5 * 60_000,
    refetchIntervalInBackground: false,
    refetchOnWindowFocus: true,
    refetchOnReconnect: true,
  });
  useEffect(() => {
    if (!enabled || !pusher) return;
    const channel = pusher.subscribe("ranked-queue");
    const key = getQueryKey(api.pvpRank.getRankedQueueCount, undefined, "query");
    let lastPushAt = 0;
    let nextRefreshAt = 0;
    let pendingRefresh: ReturnType<typeof setTimeout> | undefined;
    /** Start an authoritative read and its throttle window. */
    const refresh = () => {
      pendingRefresh = undefined;
      nextRefreshAt = Date.now() + 30_000;
      void refreshRankedQueueCount();
    };
    /** Apply a pushed count; a push without one falls back to a throttled read. */
    const changed = (payload?: unknown) => {
      const push = getRankedQueueCountPush(payload, lastPushAt);
      if (push) {
        lastPushAt = push.at;
        void updateQueryCache<number>(client, key, () => push.count);
        return;
      }
      // An older push is superseded; only a push without a count needs a read.
      if (payload && typeof payload === "object" && "count" in payload) return;
      // Keep a fixed trailing deadline so sustained churn cannot postpone the final update.
      if (pendingRefresh !== undefined) return;
      const wait = nextRefreshAt - Date.now();
      if (wait > 0) pendingRefresh = setTimeout(refresh, wait);
      else refresh();
    };
    /** Reconcile a connection gap immediately and replace any pending trailing read. */
    const recover = () => {
      // A running or recent read, such as the one that shows a returning page, covers the gap.
      if (isRecentlyRead(client, key)) return;
      if (pendingRefresh !== undefined) clearTimeout(pendingRefresh);
      refresh();
    };
    channel.bind("updated", changed);
    // Subscription confirmation closes the initial read/subscribe gap and runs
    // again after socket reconnects, when changes may have been missed.
    channel.bind("pusher:subscription_succeeded", recover);
    return () => {
      if (pendingRefresh !== undefined) clearTimeout(pendingRefresh);
      channel.unbind("updated", changed);
      channel.unbind("pusher:subscription_succeeded", recover);
      pusher.unsubscribe("ranked-queue");
    };
  }, [enabled, pusher, client, refreshRankedQueueCount]);
  return count;
};
