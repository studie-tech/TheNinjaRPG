import { useEffect } from "react";
import { api } from "@/app/_trpc/client";

/** Refresh an open swap page for any bloodline reward and quote only fresh swap details. */
export const useBloodlineReward = () => {
  const utils = api.useUtils();
  const swap = api.bloodline.getSwapInfo.useQuery(undefined, {
    refetchOnMount: "always",
  });
  useEffect(() => {
    void utils.bloodline.getUserHistoricBloodlines.invalidate();
  }, [utils]);
  return swap.isFetchedAfterMount && swap.isSuccess ? swap.data : undefined;
};
