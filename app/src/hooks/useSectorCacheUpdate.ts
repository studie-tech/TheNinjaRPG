import { useQueryClient } from "@tanstack/react-query";
import { getQueryKey } from "@trpc/react-query";
import { api, type RouterOutputs } from "@/app/_trpc/client";
import { addSectorArrivals, getSectorUserUpdate } from "@/deltas/travel";
import { useQueryCacheUpdate } from "@/hooks/useQueryCacheUpdate";
import type { SectorUser } from "@/libs/sector-map/world-types";

/** Bind caller-only sector reconciliation to the sector selected before an action starts. */
export const useSectorCacheUpdate = (sector: number | undefined) => {
  const utils = api.useUtils();
  const client = useQueryClient();
  const key = getQueryKey(api.travel.getSectorData, { sector }, "query");
  const cache = useQueryCacheUpdate<RouterOutputs["travel"]["getSectorData"]>(key);
  /** Capture the exact sector and revision before movement, arrival or combat settlement. */
  const prepareSectorUpdate = (maxAgeMs?: number) => ({
    query: cache.prepareUpdate(),
    sector,
    maxAgeMs,
  });
  /** Reuse the reconciled profile; uncertain results and world-wide changes retain a sector read. */
  const updateSector = (
    profileApplied: boolean,
    snapshot: ReturnType<typeof prepareSectorUpdate>,
    refetch = true,
  ) => {
    const user = utils.profile.getUser.getData()?.userData;
    if (snapshot.sector === undefined)
      return refetch ? utils.travel.getSectorData.invalidate() : Promise.resolve(false);
    return cache.updateCache(
      profileApplied && user?.sector === snapshot.sector
        ? (current) => {
            // A countdown or a slow settlement can outlast the destination roster.
            // A caller-only patch would reset the freshness of every player.
            if (snapshot.maxAgeMs !== undefined) {
              const state = client.getQueryState(snapshot.query.key);
              if (!state || Date.now() - state.dataUpdatedAt >= snapshot.maxAgeMs)
                return undefined;
            }
            return getSectorUserUpdate(current, user);
          }
        : undefined,
      snapshot.query,
      refetch,
    );
  };
  /** Whether an unfinished snapshot read, which may predate an arrival, is still pending. */
  const isSectorFetching = () => client.isFetching({ queryKey: key, exact: true }) > 0;
  /** Add newcomers read after the captured revision; a snapshot read since then reloads instead. */
  const addArrivals = (
    snapshot: ReturnType<typeof prepareSectorUpdate>,
    arrivals: RouterOutputs["travel"]["getSectorUsers"],
    liveUsers: ReadonlyMap<string, SectorUser>,
  ) =>
    cache.updateCache(
      (current) => addSectorArrivals(current, arrivals, liveUsers),
      snapshot.query,
    );
  return { prepareSectorUpdate, updateSector, isSectorFetching, addArrivals };
};
