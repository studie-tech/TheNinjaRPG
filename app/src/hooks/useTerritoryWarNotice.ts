import { useQueryClient } from "@tanstack/react-query";
import { getQueryKey } from "@trpc/react-query";
import type Pusher from "pusher-js";
import { useEffect, useMemo, useState } from "react";
import { api } from "@/app/_trpc/client";
import { getTerritoryWarNoticePollInterval } from "@/deltas/territoryWar";
import { useRefreshAt } from "@/hooks/useRefreshAt";
import { isRecentlyRead } from "@/utils/queryCache";

/**
 * Share the notice query. Openings and early victories arrive as socket pushes; deadlines,
 * focus, reconnects and a slow fallback poll recover anything a push missed.
 */
export const useTerritoryWarNotice = (
  enabled: boolean,
  timeDiff: number,
  isPageActive: boolean,
  pusher?: Pusher,
) => {
  const client = useQueryClient();
  const notice = api.territoryWar.getNotice.useQuery(undefined, {
    enabled: enabled && isPageActive,
    staleTime: 30_000,
    refetchOnWindowFocus: true,
    refetchOnReconnect: "always",
    // The scheduler can be late or have no eligible sector/guardian. Its opening push
    // reports the event; the slow poll covers a missed push once an opening is due.
    refetchInterval: (query) =>
      getTerritoryWarNoticePollInterval(query.state.data, Date.now() - timeDiff),
    refetchIntervalInBackground: false,
  });
  const { refetch } = notice;
  useEffect(() => {
    if (!enabled || !isPageActive || !pusher) return;
    const channel = pusher.subscribe("territory-war");
    const key = getQueryKey(api.territoryWar.getNotice, undefined, "query");
    const changed = () => void refetch({ cancelRefetch: false });
    // Subscription confirmation follows reconnects, when a push may have been missed.
    const recover = () => {
      if (!isRecentlyRead(client, key)) changed();
    };
    channel.bind("changed", changed);
    channel.bind("pusher:subscription_succeeded", recover);
    return () => {
      channel.unbind("changed", changed);
      channel.unbind("pusher:subscription_succeeded", recover);
      pusher.unsubscribe("territory-war");
    };
  }, [enabled, isPageActive, pusher, client, refetch]);
  const [now, setNow] = useState(() => Date.now());
  const endsAt = notice.data?.event?.endsAt.getTime();
  const nextStartsAt = notice.data?.nextStartsAt?.getTime();
  const deadlines = useMemo(() => [endsAt, nextStartsAt], [endsAt, nextStartsAt]);
  useEffect(() => {
    setNow(Date.now());
  }, [endsAt, nextStartsAt, timeDiff, isPageActive, enabled]);
  useRefreshAt(
    deadlines,
    () => {
      setNow(Date.now());
      void notice.refetch({ cancelRefetch: false });
    },
    timeDiff,
    enabled && isPageActive,
  );
  // Receipt time rejects notices that expired while their request was in flight.
  const event = notice.data?.event;
  return enabled &&
    event &&
    event.endsAt.getTime() > Math.max(now, notice.dataUpdatedAt) - timeDiff
    ? event
    : null;
};

/**
 * The active Territory War according to the notice the game layout already loads and
 * refreshes at each deadline. Only reads the query cache, so it adds no request or polling;
 * a failed refresh cannot keep an ended war on screen.
 */
export const useCachedTerritoryWar = (timeDiff: number) => {
  const notice = api.territoryWar.getNotice.useQuery(undefined, { enabled: false });
  const event = notice.data?.event;
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => setNow(Date.now()), [timeDiff]);
  useRefreshAt([event?.endsAt], () => setNow(Date.now()), timeDiff);
  return event &&
    event.endsAt.getTime() > Math.max(now, notice.dataUpdatedAt) - timeDiff
    ? event
    : null;
};
