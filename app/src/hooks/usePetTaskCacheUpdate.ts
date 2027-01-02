import { api } from "@/app/_trpc/client";
import { resetFieldSites } from "@/hooks/useFieldSiteCache";
import { refreshQuestView } from "@/hooks/useQuestRewardCacheUpdate";

/** Reconcile affected views after dispatch, collection or return, including uncertain responses. */
export const usePetTaskCacheUpdate = () => {
  const utils = api.useUtils();
  return () =>
    Promise.all([
      resetFieldSites(utils),
      utils.quests.getPetTask.invalidate(),
      refreshQuestView(utils.quests.specificQuests),
      refreshQuestView(utils.quests.getQuestHistory),
      utils.quests.getPendingRewardChoices.invalidate(),
      utils.pets.getPet.invalidate(),
      utils.pets.getCollection.invalidate(),
      utils.item.getUserItems.invalidate(),
    ]);
};
