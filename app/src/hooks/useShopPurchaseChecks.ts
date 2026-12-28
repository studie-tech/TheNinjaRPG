import { api } from "@/app/_trpc/client";
import type { Item } from "@/drizzle/schema";
import { getMaxItemShopPurchaseQuantity } from "@/libs/shop";

/** Refresh purchase limits during review and require available outcomes for every bloodline roll. */
export const useShopPurchaseChecks = (item: Item | undefined, enabled = true) => {
  const input = { id: item?.id ?? "" };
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
    allowance,
    stackCapacity,
    maxQuantity,
    hasBloodlineRoll,
    rollOdds,
    canReviewRollOdds,
  };
};
