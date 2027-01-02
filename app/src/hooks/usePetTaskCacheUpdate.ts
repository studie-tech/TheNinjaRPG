import { api } from "@/app/_trpc/client";
import { resetFieldSites } from "@/hooks/useFieldSiteCache";
import { refreshQuestView } from "@/hooks/useQuestRewardCacheUpdate";
import type { UserDeltaResponse } from "@/validators/userCache";

/** Reconcile affected views after dispatch, collection or return, including uncertain responses. */
export const usePetTaskCacheUpdate = () => {
  const utils = api.useUtils();
  return (result?: UserDeltaResponse) =>
    Promise.all([
      resetFieldSites(utils),
      utils.quests.getPetTask.invalidate(),
      refreshQuestView(utils.quests.specificQuests),
      refreshQuestView(utils.quests.getQuestHistory),
      // The picker refreshes a confirmed offer when it opens.
      !result?.rewardChoicePending &&
        refreshQuestView(utils.quests.getPendingRewardChoices),
      utils.pets.getPet.invalidate(),
      utils.pets.getCollection.invalidate(),
      utils.item.getUserItems.invalidate(),
    ]);
};
