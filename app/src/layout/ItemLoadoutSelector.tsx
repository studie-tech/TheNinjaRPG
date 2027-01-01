"use client";

import React, { useState } from "react";
import { api } from "@/app/_trpc/client";
import { getEquippedInventory } from "@/deltas/item";
import { useInventoryCacheUpdate } from "@/hooks/useInventoryCacheUpdate";
import { useItemLoadoutCacheUpdate } from "@/hooks/useItemLoadoutCacheUpdate";
import LoadoutSelector, {
  type LoadoutSelectorDisplayProps,
} from "@/layout/LoadoutSelector";
import { PouchChangedModal } from "@/layout/PouchChangedModal";
import { showMutationToast } from "@/libs/toast";
import { fedItemLoadouts } from "@/utils/paypal";
import { useUserDataSelector } from "@/utils/UserContext";

/** Select or rename an item loadout and reconcile its profile, equipment and inventory caches. */
const ItemLoadoutSelector: React.FC<LoadoutSelectorDisplayProps> = (props) => {
  // State
  const utils = api.useUtils();
  const {
    data: availableSlots,
    prepareUserUpdate,
    updateUser,
  } = useUserDataSelector(fedItemLoadouts);

  const { prepareInventoryUpdate, updateInventory } = useInventoryCacheUpdate();

  // What the battle pouch had no room for.
  const [removed, setRemoved] = useState<string[]>([]);
  const [isNoticeOpen, setIsNoticeOpen] = useState(false);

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
      showMutationToast(data, { hideSuccess: !data.message.includes("Warnings:") });
      if (data.success && data.removedFromPouch?.length) {
        setRemoved(data.removedFromPouch);
        setIsNoticeOpen(true);
        void utils.item.getItemLoadouts.invalidate();
      }
      if (data.success) {
        const profileApplied = await updateUser(data, { revision: context.revision });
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
    <>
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
      <PouchChangedModal
        removed={removed}
        isOpen={isNoticeOpen}
        setIsOpen={setIsNoticeOpen}
      />
    </>
  );
};

export default React.memo(ItemLoadoutSelector);
