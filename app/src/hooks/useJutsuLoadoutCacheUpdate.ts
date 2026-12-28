import { getQueryKey } from "@trpc/react-query";
import { api, type RouterOutputs } from "@/app/_trpc/client";
import { getToggledAiLoadouts } from "@/deltas/ai";
import { getEquippedJutsuLoadouts, getOrderedJutsuLoadouts } from "@/deltas/loadout";
import { useQueryCacheUpdate } from "@/hooks/useQueryCacheUpdate";

/** Reconcile equipment and ordering against the loadout snapshot captured before a mutation. */
export const useJutsuLoadoutCacheUpdate = () => {
  const cache = useQueryCacheUpdate<RouterOutputs["jutsu"]["getLoadouts"]>(
    getQueryKey(api.jutsu.getLoadouts, undefined, "query"),
  );
  /** Capture the loadout revision before equipment or selection can change. */
  const prepareLoadoutUpdate = cache.prepareUpdate;
  /** Reuse a confirmed equip operation; ambiguous server responses retain the authoritative read. */
  const updateEquippedLoadout = (
    change: RouterOutputs["jutsu"]["toggleEquip"]["data"],
    snapshot: ReturnType<typeof prepareLoadoutUpdate>,
  ) => cache.updateCache((rows) => getEquippedJutsuLoadouts(rows, change), snapshot);
  /** Apply the confirmed order and any destination settings verified by the import. */
  const updateLoadoutOrder = (
    id: string,
    jutsuIds: string[] | undefined,
    snapshot: ReturnType<typeof prepareLoadoutUpdate>,
    destination?: RouterOutputs["jutsu"]["getLoadouts"][number],
  ) =>
    cache.updateCache(
      (rows) => getOrderedJutsuLoadouts(rows, id, jutsuIds, destination),
      snapshot,
    );
  /** Record which AI rules a toggled loadout fights with. */
  const updateToggledAiLoadout = (
    toggled: { jutsuLoadout: string; aiProfileId: string | null },
    snapshot: ReturnType<typeof prepareLoadoutUpdate>,
  ) => cache.updateCache((rows) => getToggledAiLoadouts(rows, toggled), snapshot);
  return {
    prepareLoadoutUpdate,
    updateEquippedLoadout,
    updateLoadoutOrder,
    updateToggledAiLoadout,
  };
};
