import type { Query, QueryClient } from "@tanstack/react-query";
import { getQueryKey } from "@trpc/react-query";
import { api } from "@/app/_trpc/client";
import { trpcPathFromKey } from "@/libs/queryTelemetry";
import { prepareQueryUpdate } from "@/utils/queryCache";
import { periodStart } from "@/utils/time";

/**
 * Record discovery's profile baseline at fetch start for this client's lifetime. A read
 * finishing after a profile change can still contain its earlier eligibility snapshot.
 */
export const trackQuestDiscoveryReads = (client: QueryClient) => {
  if (discoveryReads.has(client)) return;
  const reads = new WeakMap<Query, DiscoveryRead>();
  discoveryReads.set(client, reads);
  client.getQueryCache().subscribe((event) => {
    const path = trpcPathFromKey(event.query.queryKey);
    if (
      event.type !== "updated" ||
      !discoveryProcedures.some((name) => path === `quests.${name}`)
    )
      return;
    if (event.action.type === "fetch")
      reads.set(event.query, {
        profileRevision: prepareQueryUpdate(client, profileKey()),
        periodStartAt: periodStart("daily", new Date()).getTime(),
      });
    else if (
      event.action.type === "error" ||
      (event.action.type === "success" && event.action.manual)
    )
      reads.delete(event.query);
    else if (event.action.type === "success") {
      // Canceled reads can silently restore older rows; only a completed fetch has provenance.
      const read = reads.get(event.query);
      if (read)
        reads.set(event.query, {
          ...read,
          listingRevision: event.query.state.dataUpdateCount,
        });
    }
  });
};

/** Invalidation alone can reuse a first read opened before the quest change settled. */
export const refreshQuestView = async (query: {
  cancel: () => Promise<void>;
  invalidate: () => Promise<void>;
}) => {
  await query.cancel();
  await query.invalidate();
};

/** Field payouts and NPC interactions can change both the Logbook and dashboard counters. */
export const refreshQuestProgress = (utils: ReturnType<typeof api.useUtils>) =>
  Promise.all([
    refreshQuestView(utils.quests.getQuestHistory),
    refreshQuestView(utils.profile.getDashboard),
  ]);

/** Listings filtered by the player's quest availability, across all of their inputs. */
const discoveryProcedures = [
  "missionHall",
  "specificQuests",
  "upcomingQuests",
] as const;

export const discoveryListings = () =>
  discoveryProcedures.map((name) => ({
    key: getQueryKey(api.quests[name], undefined, "query"),
    upcoming: name === "upcomingQuests",
  }));

export const profileKey = () => getQueryKey(api.profile.getUser, undefined, "query");

/** Each client's discovery reads with the profile and period they were fetched against. */
export const discoveryReads = new WeakMap<QueryClient, WeakMap<Query, DiscoveryRead>>();

type DiscoveryRead = {
  profileRevision: number | undefined;
  periodStartAt: number;
  listingRevision?: number;
};
