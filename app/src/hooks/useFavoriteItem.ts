import { useMutationState } from "@tanstack/react-query";
import { getMutationKey } from "@trpc/react-query";
import { api, type RouterInputs } from "@/app/_trpc/client";
import { getFavoriteInventory } from "@/deltas/item";
import { useInventoryCacheUpdate } from "@/hooks/useInventoryCacheUpdate";
import { showMutationToast } from "@/libs/toast";

/**
 * Star or unstar a stack. Each view of the stack shows the star at once; a refused or
 * failed save puts the old one back. A saved star is set once more, as a read that began
 * before the save can have brought the old one; stars saving side by side need no read.
 */
export const useFavoriteItem = () => {
  const { patchInventory, cachedItemTypes } = useInventoryCacheUpdate();
  const showStar = (
    userItemId: string,
    isFavorite: boolean,
    views?: { variantsOnly: boolean },
  ) =>
    patchInventory((rows) => getFavoriteInventory(rows, userItemId, isFavorite), views);
  const { mutate } = api.item.setFavorite.useMutation({
    onMutate: async ({ userItemId, isFavorite }) => {
      // getUserItems excludes Kessen cards, so their absence never needs recovery.
      const views = { variantsOnly: cachedItemTypes([userItemId]).includes("CARD") };
      await showStar(userItemId, isFavorite, views);
      return views;
    },
    onSuccess: async (result, { userItemId, isFavorite }, views) => {
      showMutationToast(result, { hideSuccess: true });
      await showStar(userItemId, result.success ? isFavorite : !isFavorite, views);
    },
    // The shared error handler reports a failed request; the star only needs undoing.
    onSettled: (_result, error, { userItemId, isFavorite }, views) => {
      if (error) void showStar(userItemId, !isFavorite, views);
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
