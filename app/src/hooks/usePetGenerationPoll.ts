import { useEffect, useRef } from "react";
import { api, type RouterOutputs } from "@/app/_trpc/client";

/** Poll interval while a companion portrait can change on the server. */
const PET_GENERATION_POLL_MS = 3000;

/**
 * Poll the owner's slim artwork progress while a portrait can change, and reload the pet
 * views only when that progress differs from the companions they show.
 */
export const usePetGenerationPoll = (
  isPolling: boolean,
  pets: readonly PetGenerationState[] | undefined,
) => {
  const utils = api.useUtils();
  const { data: status, dataUpdatedAt } = api.pets.getGenerationStatus.useQuery(
    undefined,
    {
      enabled: isPolling,
      staleTime: 0,
      refetchOnMount: "always",
      refetchInterval: isPolling ? PET_GENERATION_POLL_MS : false,
    },
  );
  // Equal snapshots retain their identity. A later completed poll can retry failed view reads.
  const reconciled = useRef(0);
  const isRefreshing = useRef(false);
  useEffect(() => {
    if (
      !isPolling ||
      !status ||
      !pets ||
      isRefreshing.current ||
      reconciled.current === dataUpdatedAt
    )
      return;
    if (!hasPetGenerationChanged(pets, status)) return;
    reconciled.current = dataUpdatedAt;
    isRefreshing.current = true;
    void Promise.all([
      utils.pets.getPet.invalidate(),
      utils.pets.getCollection.invalidate(),
    ]).finally(() => {
      isRefreshing.current = false;
    });
  }, [isPolling, status, dataUpdatedAt, pets, utils]);
};

/** Whether polled artwork progress adds, removes or changes a companion the view shows. */
const hasPetGenerationChanged = (
  pets: readonly PetGenerationState[],
  status: readonly PetGenerationState[],
) =>
  pets.length !== status.length ||
  status.some((polled) => {
    const shown = pets.find(({ id }) => id === polled.id);
    return (
      !shown ||
      shown.rank !== polled.rank ||
      shown.artRank !== polled.artRank ||
      shown.avatar !== polled.avatar ||
      shown.generationStatus !== polled.generationStatus ||
      shown.generationAttempts !== polled.generationAttempts ||
      shown.generationStartedAt?.getTime() !== polled.generationStartedAt?.getTime()
    );
  });

/** Artwork progress of one companion, as polled and as shown. */
type PetGenerationState = RouterOutputs["pets"]["getGenerationStatus"][number];
