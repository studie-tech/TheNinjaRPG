"use client";

import { getQueryKey } from "@trpc/react-query";
import React from "react";
import { api, type RouterOutputs } from "@/app/_trpc/client";
import { getRenamedLoadouts } from "@/deltas/loadout";
import { useQueryCacheUpdate } from "@/hooks/useQueryCacheUpdate";
import LoadoutSelector, {
  type LoadoutSelectorDisplayProps,
} from "@/layout/LoadoutSelector";
import { showMutationToast } from "@/libs/toast";
import { fedJutsuLoadouts } from "@/utils/paypal";
import { useUserDataSelector } from "@/utils/UserContext";

const JutsuLoadoutSelector: React.FC<
  LoadoutSelectorDisplayProps & {
    /** Runs once a selection is saved, for views that show what the loadout equips; the
     * selection finishes once a returned promise settles. */
    onSelected?: () => unknown;
    /** Hears when a selection starts and when it has finished, for views that lock meanwhile. */
    onSelecting?: (isSelecting: boolean) => void;
  }
> = ({ onSelected, onSelecting, ...props }) => {
  // State
  const {
    data: availableSlots,
    prepareUserUpdate,
    updateUser,
  } = useUserDataSelector(fedJutsuLoadouts);

  // tRPC utility
  const utils = api.useUtils();

  // How many loadouts?
  const maxLoadouts = availableSlots ?? 0;

  // Get loadouts
  const queryResult = api.jutsu.getLoadouts.useQuery(undefined, {
    enabled: maxLoadouts > 1,
  });
  const loadoutsKey = getQueryKey(api.jutsu.getLoadouts, undefined, "query");
  const loadoutsCache =
    useQueryCacheUpdate<RouterOutputs["jutsu"]["getLoadouts"]>(loadoutsKey);

  // Mutations
  const mutationResult = api.jutsu.selectJutsuLoadout.useMutation({
    onMutate: () => {
      onSelecting?.(true);
      return prepareUserUpdate();
    },
    onSettled: () => onSelecting?.(false),
    onSuccess: async (data, _variables, revision) => {
      showMutationToast(data, { hideSuccess: data.message === "Loadout selected" });
      if (data.success) {
        // Selection recomputes equipment server-side, so the jutsu lists are read again.
        await Promise.all([
          updateUser(data, { revision }),
          utils.jutsu.getUserJutsus.invalidate(),
        ]);
        await onSelected?.();
      }
    },
  });

  const renameResult = api.jutsu.renameLoadout.useMutation({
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

  return (
    <LoadoutSelector
      {...props}
      config={{
        query: queryResult,
        selectMutation: mutationResult,
        renameMutation: renameResult,
        maxLoadoutsFn: fedJutsuLoadouts,
        getSelectedId: (userData) => userData.jutsuLoadout,
      }}
    />
  );
};

export default React.memo(JutsuLoadoutSelector);
