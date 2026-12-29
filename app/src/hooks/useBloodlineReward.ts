import { useEffect } from "react";
import { api } from "@/app/_trpc/client";

/** A previous visit's quote can survive a failed refresh or a change on another device. */
export const useBloodlineSwapInfo = () => {
  const swap = api.bloodline.getSwapInfo.useQuery(undefined, {
    refetchOnMount: "always",
  });
  return {
    swapInfo: swap.isFetchedAfterMount && swap.isSuccess ? swap.data : undefined,
    query: swap,
  };
};

/** Refresh an open swap page when a reward adds a bloodline to history. */
export const useBloodlineReward = () => {
  const utils = api.useUtils();
  const { swapInfo } = useBloodlineSwapInfo();
  useEffect(() => {
    // Invalidation alone can reuse a first read that predates the reward.
    const history = utils.bloodline.getUserHistoricBloodlines;
    void history.cancel().then(() => history.invalidate());
  }, [utils]);
  return swapInfo;
};
