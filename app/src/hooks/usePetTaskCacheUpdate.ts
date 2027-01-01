import { api } from "@/app/_trpc/client";
import { resetFieldSites } from "@/hooks/useFieldSiteCache";

/** Reconcile affected views after dispatch, collection or return, including uncertain responses. */
export const usePetTaskCacheUpdate = () => {
  const utils = api.useUtils();
  return () =>
    Promise.all([
      resetFieldSites(utils),
      utils.quests.getPetTask.invalidate(),
      utils.quests.specificQuests.invalidate(),
      utils.quests.getQuestHistory.invalidate(),
      utils.quests.getPendingRewardChoices.invalidate(),
      utils.pets.getPet.invalidate(),
      utils.pets.getCollection.invalidate(),
      utils.item.getUserItems.invalidate(),
    ]);
};
