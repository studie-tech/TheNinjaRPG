import { useQueryClient } from "@tanstack/react-query";
import { useRef } from "react";
import { api } from "@/app/_trpc/client";
import {
  getServiceReconciliation,
  type ServiceReconciliationAttempt,
} from "@/hooks/craftingServiceReconciliation";
import { createModuleLoader } from "@/utils/async";

const loadCraftingServices = createModuleLoader(
  () => import("@/hooks/useCraftingServices"),
);

/**
 * Refresh open views when a service receipt changes in another tab or player's session.
 * Live updates mount on every page, so the reconciliation work loads with the first event;
 * events that arrive while it loads wait for it and run in arrival order.
 */
export const useCraftingServiceEvents = (refreshUser?: () => Promise<unknown>) => {
  const client = useQueryClient();
  const utils = api.useUtils();
  const mountedGeneration = useRef(getServiceReconciliation(client).generation);
  const attempted = useRef<ServiceReconciliationAttempt>(undefined);
  const refreshServiceViews = async () => {
    let services: Awaited<ReturnType<typeof loadCraftingServices>>;
    try {
      services = await loadCraftingServices();
    } catch {
      // A failed download leaves the receipt to the next event or poll, like a failed read.
      return false;
    }
    return services
      .createServiceReconciler({
        client,
        utils,
        refreshUser,
        mountedGeneration,
        attempted,
      })
      .refreshServiceViews();
  };
  return { refreshServiceViews };
};
