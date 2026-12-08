import { useQueryClient } from "@tanstack/react-query";
import { getQueryKey } from "@trpc/react-query";
import { useEffect, useRef } from "react";
import { api, type RouterOutputs } from "@/app/_trpc/client";
import { isAbandonedGeneration } from "@/libs/pets/progression";

/** Poll interval while a companion portrait can change on the server. */
const PET_GENERATION_POLL_MS = 3000;

/**
 * Poll the owner's slim artwork progress while a portrait can change, and reload the pet
 * views when progress differs or an expired lease restores a generation attempt.
 */
export const usePetGenerationPoll = (
  isPolling: boolean,
  pets: readonly PetGenerationState[] | undefined,
  timeDiff = 0,
) => {
  const utils = api.useUtils();
  const queryClient = useQueryClient();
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
  const refreshedLeases = useRef(new Map<string, number>());
  useEffect(() => {
    if (
      !isPolling ||
      !status ||
      !pets ||
      isRefreshing.current ||
      reconciled.current === dataUpdatedAt
    )
      return;
    const now = new Date(Date.now() - timeDiff);
    const expiredLeases = status.filter(
      (pet) =>
        isAbandonedGeneration(pet, now) &&
        refreshedLeases.current.get(pet.id) !== pet.generationStartedAt?.getTime(),
    );
    if (!hasPetGenerationChanged(pets, status) && expiredLeases.length === 0) return;
    reconciled.current = dataUpdatedAt;
    isRefreshing.current = true;
    void Promise.allSettled([
      utils.pets.getPet.invalidate(undefined, undefined, { throwOnError: true }),
      utils.pets.getCollection.invalidate(undefined, undefined, { throwOnError: true }),
    ]).then((results) => {
      // Failed or cancelled reads leave the lease eligible for the next slim poll.
      const views = [api.pets.getPet, api.pets.getCollection].flatMap((view) =>
        queryClient.getQueryCache().findAll({ queryKey: getQueryKey(view) }),
      );
      if (
        results.every((result) => result.status === "fulfilled") &&
        views.every((view) => !view.isActive() || !view.state.isInvalidated)
      ) {
        for (const pet of expiredLeases) {
          if (pet.generationStartedAt)
            refreshedLeases.current.set(pet.id, pet.generationStartedAt.getTime());
        }
      }
      isRefreshing.current = false;
    });
  }, [isPolling, status, dataUpdatedAt, pets, timeDiff, utils, queryClient]);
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
