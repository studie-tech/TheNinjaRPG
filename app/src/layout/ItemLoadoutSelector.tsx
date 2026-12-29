"use client";

import React from "react";
import { api } from "@/app/_trpc/client";
import { getEquippedInventory } from "@/deltas/item";
import {
  useGearObjectiveRefresh,
  useInventoryCacheUpdate,
} from "@/hooks/useInventoryCacheUpdate";
import { useItemLoadoutCacheUpdate } from "@/hooks/useItemLoadoutCacheUpdate";
import LoadoutSelector, {
  type LoadoutSelectorDisplayProps,
} from "@/layout/LoadoutSelector";
import { showMutationToast } from "@/libs/toast";
import { fedItemLoadouts } from "@/utils/paypal";
import { useUserDataSelector } from "@/utils/UserContext";

/** Select or rename an item loadout and reconcile its profile, equipment and inventory caches. */
const ItemLoadoutSelector: React.FC<LoadoutSelectorDisplayProps> = (props) => {
  // State
  const {
    data: availableSlots,
    prepareUserUpdate,
    updateUser,
  } = useUserDataSelector(fedItemLoadouts);

  const { prepareInventoryUpdate, updateInventory } = useInventoryCacheUpdate();
  const refreshGear = useGearObjectiveRefresh();

  // How many loadouts?
  const maxLoadouts = availableSlots ?? 0;

  // Get loadouts
  const queryResult = api.item.getItemLoadouts.useQuery(undefined, {
    enabled: maxLoadouts > 1,
  });
  const { prepareLoadoutUpdate, updateRenamedLoadout } = useItemLoadoutCacheUpdate();

  // Mutations
  const mutationResult = api.item.selectItemLoadout.useMutation({
    onMutate: () => ({
      revision: prepareUserUpdate(),
      inventory: prepareInventoryUpdate(),
    }),
    onSuccess: async (data, _variables, context) => {
      showMutationToast(data, { hideSuccess: data.message === "Loadout selected" });
      if (data.success) {
        const profileApplied = await updateUser(data, { revision: context.revision });
        if (profileApplied) void refreshGear(data.equipmentChanges);
        await updateInventory(
          profileApplied
            ? (rows) => getEquippedInventory(rows, data.equipmentChanges)
            : undefined,
          context.inventory,
        );
      }
    },
  });

  const renameResult = api.item.renameLoadout.useMutation({
    onMutate: prepareLoadoutUpdate,
    onSuccess: async (data, input, snapshot) => {
      showMutationToast(data, { hideSuccess: true });
      if (data.success) await updateRenamedLoadout(input, snapshot);
    },
  });

  return (
    <LoadoutSelector
      {...props}
      config={{
        query: queryResult,
        selectMutation: mutationResult,
        renameMutation: renameResult,
        maxLoadoutsFn: fedItemLoadouts,
        getSelectedId: (userData) => userData.itemLoadout,
      }}
    />
  );
};

export default React.memo(ItemLoadoutSelector);
