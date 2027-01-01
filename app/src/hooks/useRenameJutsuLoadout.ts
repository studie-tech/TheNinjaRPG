import { getQueryKey } from "@trpc/react-query";
import { api, type RouterOutputs } from "@/app/_trpc/client";
import { getRenamedLoadouts } from "@/deltas/loadout";
import { useQueryCacheUpdate } from "@/hooks/useQueryCacheUpdate";
import { showMutationToast } from "@/libs/toast";

/** Renames a jutsu loadout, in the cached list as well; only a refusal is reported. */
export const useRenameJutsuLoadout = () => {
  const loadoutsCache = useQueryCacheUpdate<RouterOutputs["jutsu"]["getLoadouts"]>(
    getQueryKey(api.jutsu.getLoadouts, undefined, "query"),
  );
  return api.jutsu.renameLoadout.useMutation({
    networkMode: "always",
    onMutate: loadoutsCache.prepareUpdate,
    onSuccess: async (data, input, snapshot) => {
      showMutationToast(data, { hideSuccess: true });
      if (data.success) {
        await loadoutsCache.updateCache(
          (current) => getRenamedLoadouts(current, input),
          snapshot,
        );
      }
    },
  });
};
