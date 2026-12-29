import { useIsMutating } from "@tanstack/react-query";
import { getMutationKey } from "@trpc/react-query";
import { api, type RouterInputs } from "@/app/_trpc/client";
import type { Item } from "@/drizzle/schema";
import { getMaxItemShopPurchaseQuantity } from "@/libs/shop";

/** Check pending purchases, current limits and available bloodline outcomes before buying. */
export const useShopPurchaseChecks = (item: Item | undefined, enabled = true) => {
  const input = { id: item?.id ?? "" };
  // The same listing can reopen in a new sheet or layout before the first purchase settles.
  const isPurchasing =
    useIsMutating({
      mutationKey: getMutationKey(api.item.buy),
      predicate: ({ state }) =>
        (state.variables as RouterInputs["item"]["buy"]).itemId === input.id,
    }) > 0;
  const allowance = api.item.getPurchaseAllowance.useQuery(input, {
    enabled: enabled && !!item,
    staleTime: 0,
    refetchInterval: 30_000,
  });
  const stackCapacity = item?.canStack
    ? getMaxItemShopPurchaseQuantity(item.stackSize)
    : 1;
  const maxQuantity = Math.min(
    stackCapacity,
    allowance.data?.remaining ?? Number.POSITIVE_INFINITY,
  );

  const hasBloodlineRoll = item?.effects.some(
    (effect) => effect.type === "rollbloodline",
  );
  const rollOdds = api.item.getBloodlineRollOdds.useQuery(input, {
    enabled: enabled && !!hasBloodlineRoll,
    staleTime: 0,
  });
  const canReviewRollOdds =
    !hasBloodlineRoll ||
    (!rollOdds.isFetching &&
      !rollOdds.isError &&
      !!rollOdds.data?.length &&
      rollOdds.data.every((roll) => roll.outcomes.length > 0));

  return {
    isPurchasing,
    allowance,
    stackCapacity,
    maxQuantity,
    hasBloodlineRoll,
    rollOdds,
    canReviewRollOdds,
  };
};
