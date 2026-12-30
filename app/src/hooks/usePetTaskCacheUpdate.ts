import { api } from "@/app/_trpc/client";

/** Reconcile affected views after dispatch, collection or return, including uncertain responses. */
export const usePetTaskCacheUpdate = () => {
  const utils = api.useUtils();
  return () =>
    Promise.all([
      // Reservation can hide a site or restore one absent from an old sector list.
      // Reset also discards reads that started before the reservation changed.
      utils.gathering.sources.reset(),
      utils.quests.getPetTask.invalidate(),
      utils.quests.specificQuests.invalidate(),
      utils.quests.getQuestHistory.invalidate(),
      utils.quests.getPendingRewardChoices.invalidate(),
      utils.pets.getPet.invalidate(),
      utils.pets.getCollection.invalidate(),
      utils.item.getUserItems.invalidate(),
    ]);
};
