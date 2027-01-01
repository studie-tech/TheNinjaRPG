import { useQueryClient } from "@tanstack/react-query";
import { getMutationKey, getQueryKey } from "@trpc/react-query";
import { api, type RouterInputs, type RouterOutputs } from "@/app/_trpc/client";
import { getQuestRewardDashboardUpdate } from "@/deltas/quests";
import { resetFieldSites } from "@/hooks/useFieldSiteCache";
import { useInventoryCacheUpdate } from "@/hooks/useInventoryCacheUpdate";
import { useQueryCacheUpdate } from "@/hooks/useQueryCacheUpdate";
import { isFarmLesson } from "@/validators/encounter";

/** Reconcile quest reward views without suppressing recovery or eligibility-changing reads. */
export const useQuestRewardCacheUpdate = () => {
  const utils = api.useUtils();
  const { invalidateInventory } = useInventoryCacheUpdate();
  const dashboard = useQueryCacheUpdate<RouterOutputs["profile"]["getDashboard"]>(
    getQueryKey(api.profile.getDashboard, undefined, "query"),
  );
  const client = useQueryClient();
  /** The dock and the field can both offer a reply before either one renders its pending state. */
  const isCheckingQuest = (questId: string) =>
    client.isMutating({
      mutationKey: getMutationKey(api.quests.checkRewards),
      predicate: (m) =>
        (m.state.variables as RouterInputs["quests"]["checkRewards"])?.questId ===
        questId,
    }) > 0;
  /** Capture the lesson before completion can remove it from the profile. */
  const prepareQuestRewardUpdate = (questId?: string, spokenObjectiveId?: string) => {
    const quest = questId
      ? utils.profile.getUser
          .getData()
          ?.userData?.userQuests.find((q) => q.questId === questId)?.quest
      : undefined;
    return {
      ...dashboard.prepareUpdate(),
      spoken: spokenObjectiveId
        ? quest?.content.objectives.find(
            (objective) => objective.id === spokenObjectiveId,
          )?.successDescription
        : undefined,
      gathering: quest?.questType === "gathering",
      farm: !!quest && isFarmLesson(quest),
    };
  };
  const recoverQuestSupplies = (
    snapshot: ReturnType<typeof prepareQuestRewardUpdate>,
  ) =>
    Promise.allSettled([
      invalidateInventory(),
      ...(snapshot.farm ? [utils.farming.getFarmState.invalidate()] : []),
      ...(snapshot.gathering ? [resetFieldSites(utils)] : []),
    ]);
  /**
   * A profile refetch can trigger further quest effects; profileApplied must be updateUser's result.
   * Missing projections retain dashboard and quest-list refetches.
   */
  const updateQuestRewards = async (
    result: RouterOutputs["quests"]["checkRewards"],
    snapshot: ReturnType<typeof prepareQuestRewardUpdate>,
    profileApplied: boolean,
  ) => {
    const update =
      result.success && profileApplied ? result.questCacheUpdate : undefined;
    await Promise.all([
      // Finishing an assignment accepted before field work can release a hidden site.
      ...(snapshot?.gathering && (result.resolved || result.failed)
        ? [resetFieldSites(utils)]
        : []),
      ...(snapshot?.farm &&
      (!result.success || !profileApplied || result.rewards?.reward_items.length)
        ? [utils.farming.getFarmState.invalidate()]
        : []),
      // Profile projections can include ordinary item rewards; skip only known item-free claims.
      // A profile recovery can grant collection items, so refresh inventory only after it settles.
      ...(update &&
      result.rewards?.reward_items.length === 0 &&
      !result.rewards.reward_hunter_items &&
      !result.rewards.reward_gathering_items
        ? []
        : [invalidateInventory()]),
      dashboard.updateCache(
        update
          ? (current) => getQuestRewardDashboardUpdate(current, update)
          : undefined,
        snapshot,
      ),
      ...(update?.discoveryUnchanged
        ? []
        : [
            utils.quests.missionHall.invalidate(),
            utils.quests.specificQuests.invalidate(),
            utils.quests.upcomingQuests.invalidate(),
            utils.quests.getQuestHistory.invalidate(),
            utils.quests.allianceBuilding.invalidate(),
          ]),
    ]);
  };
  return {
    prepareQuestRewardUpdate,
    updateQuestRewards,
    isCheckingQuest,
    recoverQuestSupplies,
  };
};
