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
  const { prepareInventoryUpdate, updateInventory } = useInventoryCacheUpdate();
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
      inventory: prepareInventoryUpdate(),
      spoken: spokenObjectiveId
        ? quest?.content.objectives.find(
            (objective) => objective.id === spokenObjectiveId,
          )?.successDescription
        : undefined,
      gathering: quest?.questType === "gathering",
      farm: !!quest && isFarmLesson(quest),
    };
  };
  /**
   * A profile refetch can trigger further quest effects; profileApplied must be updateUser's result.
   * Missing projections retain dashboard and quest-list refetches.
   */
  const updateQuestRewards = async (
    result: RouterOutputs["quests"]["checkRewards"] | undefined,
    snapshot: ReturnType<typeof prepareQuestRewardUpdate>,
    profileApplied: boolean,
  ) => {
    const update =
      result?.success && profileApplied ? result.questCacheUpdate : undefined;
    const views = [
      // A lost response skips the reward picker even when the server saved an offer.
      ...(!result ? [utils.quests.getPendingRewardChoices] : []),
      ...(snapshot?.farm &&
      (!result?.success || !profileApplied || result.rewards?.reward_items.length)
        ? [utils.farming.getFarmState]
        : []),
      ...(update?.discoveryUnchanged
        ? []
        : [
            utils.quests.missionHall,
            utils.quests.specificQuests,
            utils.quests.upcomingQuests,
            utils.quests.getQuestHistory,
            utils.quests.allianceBuilding,
          ]),
    ];
    await Promise.all([
      // Finishing an assignment accepted before field work can release a hidden site.
      ...(snapshot?.gathering && (!result || result.resolved || result.failed)
        ? [resetFieldSites(utils)]
        : []),
      ...views.map(refreshQuestView),
      // Profile projections can include ordinary item rewards; skip only known item-free claims.
      // A profile recovery can grant collection items, so refresh inventory only after it settles.
      ...(update &&
      result?.rewards?.reward_items.length === 0 &&
      !result.rewards.reward_hunter_items &&
      !result.rewards.reward_gathering_items
        ? []
        : [updateInventory(undefined, snapshot.inventory)]),
      dashboard.updateCache(
        update
          ? (current) => getQuestRewardDashboardUpdate(current, update)
          : undefined,
        snapshot,
      ),
    ]);
  };
  return {
    prepareQuestRewardUpdate,
    updateQuestRewards,
    isCheckingQuest,
  };
};

/** Invalidation alone can reuse a first read opened before the quest change settled. */
export const refreshQuestView = async (query: {
  cancel: () => Promise<void>;
  invalidate: () => Promise<void>;
}) => {
  await query.cancel();
  await query.invalidate();
};

/** Field payouts and NPC interactions can change both the Logbook and dashboard counters. */
export const refreshQuestProgress = (utils: ReturnType<typeof api.useUtils>) =>
  Promise.all([
    refreshQuestView(utils.quests.getQuestHistory),
    refreshQuestView(utils.profile.getDashboard),
  ]);
