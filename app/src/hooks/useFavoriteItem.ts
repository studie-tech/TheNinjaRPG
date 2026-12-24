import { useMutationState } from "@tanstack/react-query";
import { getMutationKey } from "@trpc/react-query";
import { api, type RouterInputs } from "@/app/_trpc/client";
import { getFavoriteInventory } from "@/deltas/item";
import { useInventoryCacheUpdate } from "@/hooks/useInventoryCacheUpdate";
import { showMutationToast } from "@/libs/toast";

/**
 * Star or unstar a stack. Both inventory views show the new star at once; a refused or
 * failed save puts the old one back. A saved star is set once more, as a read that began
 * before the save can have brought the old one; stars saving side by side need no read.
 */
export const useFavoriteItem = () => {
  const { patchInventory } = useInventoryCacheUpdate();
  const showStar = (userItemId: string, isFavorite: boolean) =>
    patchInventory((rows) => getFavoriteInventory(rows, userItemId, isFavorite));
  const { mutate } = api.item.setFavorite.useMutation({
    onMutate: ({ userItemId, isFavorite }) => showStar(userItemId, isFavorite),
    onSuccess: async (result, { userItemId, isFavorite }) => {
      showMutationToast(result, { hideSuccess: true });
      await showStar(userItemId, result.success ? isFavorite : !isFavorite);
    },
    // The shared error handler reports a failed request; the star only needs undoing.
    onSettled: (_result, error, { userItemId, isFavorite }) => {
      if (error) void showStar(userItemId, !isFavorite);
    },
  });
  // Stars save side by side, and each is pending until its own answer.
  const pendingIds = useMutationState({
    filters: {
      status: "pending",
      mutationKey: getMutationKey(api.item.setFavorite),
    },
    select: ({ state }) =>
      (state.variables as RouterInputs["item"]["setFavorite"]).userItemId,
  });
  return {
    /** Does nothing while the stack's star is saving. */
    setFavorite: (userItemId: string, isFavorite: boolean) => {
      if (!pendingIds.includes(userItemId)) mutate({ userItemId, isFavorite });
    },
    /** The stacks whose stars are saving. */
    pendingIds,
  };
};
