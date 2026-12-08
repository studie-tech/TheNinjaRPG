import { useEffect } from "react";
import { api } from "@/app/_trpc/client";
import { SECTOR_POLL_RETRY_MS } from "@/libs/travel";

/**
 * Hold a sector village's structures, read beside the first sector snapshot and again
 * when a snapshot names a different structure revision, recovering failed reads while active.
 * @param sector - The sector whose village structures to read.
 * @param revision - The polled snapshot's structure revision; null when it shows no village.
 * @param isActive - Allow rereads while retaining the initial hidden preparation read.
 */
export const useSectorStructures = (
  sector: number,
  revision: string | null | undefined,
  isActive: boolean,
) => {
  const utils = api.useUtils();
  const { data } = api.travel.getSectorVillage.useQuery(
    { sector },
    {
      enabled: (query) =>
        revision !== null && (isActive || query.state.data === undefined),
      staleTime: Infinity,
      refetchInterval: (query) =>
        isActive && query.state.status === "error" ? SECTOR_POLL_RETRY_MS : false,
      refetchOnWindowFocus: false,
      refetchOnReconnect: false,
    },
  );
  // Undefined until the first read lands; null when it found no village.
  const heldRevision = data === undefined ? undefined : (data?.revision ?? null);
  useEffect(() => {
    if (revision && heldRevision !== undefined && heldRevision !== revision)
      void utils.travel.getSectorVillage.invalidate({ sector });
  }, [revision, heldRevision, sector, utils]);
  return revision ? data?.structures : undefined;
};
