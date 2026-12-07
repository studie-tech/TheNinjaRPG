import type { QueryClient } from "@tanstack/react-query";

/**
 * The client's shared crafting-service settlement state. Kept apart from the reconciliation
 * work, so live-update handlers can record their mount generation before loading it.
 */
export const getServiceReconciliation = (client: QueryClient) => {
  let reconciliation = serviceReconciliations.get(client);
  if (!reconciliation) {
    reconciliation = { open: new Set(), generation: 0, inFlight: new Map() };
    serviceReconciliations.set(client, reconciliation);
  }
  return reconciliation;
};

// Receipt cache data alone cannot establish that profile settlement succeeded. Keep
// that watermark across observers, scoped to the authenticated client's lifetime.
const serviceReconciliations = new WeakMap<
  QueryClient,
  {
    open: Set<string>;
    generation: number;
    succeeded?: string;
    inFlight: Map<string, Promise<boolean>>;
    work?: {
      signature: string;
      revision: number;
      profile: boolean;
      completed: Set<string>;
    };
  }
>();

/** An observer's last reconciliation attempt, which only a new receipt revision retries. */
export type ServiceReconciliationAttempt = {
  client: QueryClient;
  signature: string;
  revision: number;
};
