"use client";

import {
  onlineManager,
  useIsMutating,
  useMutationState,
  useQueryClient,
} from "@tanstack/react-query";
import { getMutationKey } from "@trpc/react-query";
import { useSyncExternalStore } from "react";
import { api, type RouterInputs, type RouterOutputs } from "@/app/_trpc/client";
import { getHomeStorageMergedInventory } from "@/deltas/item";
import { useInventoryCacheUpdate } from "@/hooks/useInventoryCacheUpdate";
import { useSingleFlight } from "@/hooks/useSingleFlight";
import { showMutationToast } from "@/libs/toast";

type HomeStorageMoveResult = RouterOutputs["home"]["moveUserItems"];
type HomeStorageToggleResult = RouterOutputs["home"]["toggleStoreItem"];

/**
 * Store stacks in home storage or take them out, one or many per request, and reconcile both
 * inventory views. Confirmed stacks switch sides in the cache and join the stacks the server
 * merged them into; a refused move, a move whose stacks changed meanwhile, or a failed
 * request reads the inventory again.
 */
export const useHomeStorageMove = ({
  onMoved,
}: {
  onMoved?: (result: HomeStorageMoveResult) => void;
} = {}) => {
  const { prepareInventoryUpdate, updateInventory, invalidateInventory } =
    useInventoryCacheUpdate();
  const flight = useSingleFlight();

  const { mutate, isPending } = api.home.moveUserItems.useMutation({
    onMutate: prepareInventoryUpdate,
    onSuccess: async (data, input, snapshot) => {
      showMutationToast(data, {
        hideSuccess: data.refused.length === 0 && data.movedUserItemIds !== undefined,
      });
      onMoved?.(data);
      // Refused stacks may have changed elsewhere, even when other stacks moved.
      if (!data.success || data.refused.length > 0) {
        await invalidateInventory();
        return;
      }
      const moved = data.movedUserItemIds;
      await (moved
        ? updateInventory(
            (rows) =>
              getHomeStorageMergedInventory(
                rows,
                moved,
                input.toHome,
                data.inventoryChanges,
              ),
            snapshot,
          )
        : invalidateInventory());
    },
    onError: async (error) => {
      showMutationToast({
        success: false,
        message: error.message,
        variant: "destructive",
      });
      await invalidateInventory();
    },
    onSettled: () => flight.release(),
  });

  return {
    /** Whether the move was sent; one that is still under way comes first. */
    moveItems: (userItemIds: string[], toHome: boolean) => {
      if (!flight.claim()) return false;
      mutate({ userItemIds, toHome });
      return true;
    },
    isMoving: isPending,
  };
};

/**
 * Store one stack at home or take it out, whichever side it is on, and reconcile both
 * inventory views as a bulk move does. A rejection leaves the caches alone so the player can
 * read the feedback and retry; a move that did not finish joining stacks reads them again.
 * A toggle outlives the page that sent it, offline until the connection is back, so the next
 * one waits for it everywhere.
 */
export const useHomeStorageToggle = ({
  onToggled,
}: {
  onToggled?: (result: HomeStorageToggleResult, userItemId: string) => void;
} = {}) => {
  const { prepareInventoryUpdate, updateInventory, invalidateInventory } =
    useInventoryCacheUpdate();
  const queryClient = useQueryClient();
  const toggles = { mutationKey: getMutationKey(api.home.toggleStoreItem) };
  const [togglingId] = useMutationState({
    filters: { ...toggles, status: "pending" },
    select: ({ state }) =>
      (state.variables as RouterInputs["home"]["toggleStoreItem"]).userItemId,
  });

  const { mutate } = api.home.toggleStoreItem.useMutation({
    onMutate: prepareInventoryUpdate,
    onSuccess: async (data, input, snapshot) => {
      showMutationToast(data, { hideSuccess: true });
      onToggled?.(data, input.userItemId);
      if (!data.success) return;
      const { movedUserItemIds: moved, storedAtHome } = data;
      await (moved && storedAtHome !== undefined
        ? updateInventory(
            (rows) =>
              getHomeStorageMergedInventory(
                rows,
                moved,
                storedAtHome,
                data.inventoryChanges,
              ),
            snapshot,
          )
        : invalidateInventory());
    },
    onError: async (error) => {
      showMutationToast({
        success: false,
        message: error.message,
        variant: "destructive",
      });
      await invalidateInventory();
    },
  });

  return {
    /** Does nothing while a toggle is under way, which this one could only turn back. */
    toggleStoreItem: (userItemId: string) => {
      if (!queryClient.isMutating(toggles)) mutate({ userItemId });
    },
    /** The stack under way, whichever page sent it. */
    togglingId,
  };
};

/**
 * Whether a toggle is on its way to the server or its answer still on the way back. Without
 * a connection nothing is on its way, and a waiting toggle must not hold anything up.
 */
export const useIsHomeStorageToggling = () => {
  const isToggling =
    useIsMutating({ mutationKey: getMutationKey(api.home.toggleStoreItem) }) > 0;
  const isOnline = useSyncExternalStore(
    onlineManager.subscribe,
    () => onlineManager.isOnline(),
    () => true,
  );
  return isToggling && isOnline;
};
