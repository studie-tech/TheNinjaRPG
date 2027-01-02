import { getQueryKey } from "@trpc/react-query";
import { useEffect } from "react";
import { api, type RouterOutputs } from "@/app/_trpc/client";
import { getFieldTimerUpdate } from "@/deltas/gathering";
import { resetFieldSites } from "@/hooks/useFieldSiteCache";
import { useInventoryCacheUpdate } from "@/hooks/useInventoryCacheUpdate";
import { useQueryCacheUpdate } from "@/hooks/useQueryCacheUpdate";
import {
  refreshQuestProgress,
  refreshQuestView,
} from "@/hooks/useQuestRewardCacheUpdate";
import { showActionReadinessToast } from "@/libs/actionFeedback";
import { canAttemptAwakeAction } from "@/libs/actionReadiness";
import { formatFieldCollection, getGatheringRank } from "@/libs/gathering";
import { showMutationToast } from "@/libs/toast";
import { capitalizeFirstLetter } from "@/utils/string";
import { useUserDataSelector } from "@/utils/UserContext";

type Sites = RouterOutputs["gathering"]["sources"];
export type FieldSite = Sites[number];

const useFieldSiteUpdate = (sector: number) =>
  useQueryCacheUpdate<Sites>(getQueryKey(api.gathering.sources, { sector }, "query"));

/** Expose personal gathering sites and allow a failed map read to be retried. */
export const useFieldSites = (sector: number, enabled: boolean) => {
  // A read that outlives a border crossing can report the abandoned sector as empty.
  const query = api.gathering.sources.useQuery(
    { sector },
    { enabled, trpc: { abortOnUnmount: true } },
  );
  const fieldSites = enabled ? query.data : undefined;
  const retryResources =
    enabled && query.isError && !query.isFetching && !fieldSites?.length
      ? () => void query.refetch()
      : undefined;
  const source = useFieldSiteUpdate(sector);
  const interruptFieldTimer = (
    timerId: string,
    snapshot: ReturnType<typeof source.prepareUpdate>,
  ) =>
    source.updateCache((sites) => {
      const site = sites.find((s) => s.timer);
      // Advance the revision even if the interrupted start is still in flight.
      // Its late response must reconcile even after a walk back to the deposit.
      if (!site) return sites;
      return site.timer?.id === timerId
        ? getFieldTimerUpdate(sites, site, undefined)
        : undefined;
    }, snapshot);
  return {
    fieldSites,
    retryResources,
    prepareFieldUpdate: fieldSites?.length ? source.prepareUpdate : undefined,
    interruptFieldTimer,
  };
};

/** Follow a single sector's personal work and reconcile harvests and passive settlements. */
export const useGathering = (sector: number, sites: Sites) => {
  const utils = api.useUtils();
  const { prepareInventoryUpdate, updateInventory } = useInventoryCacheUpdate();
  const source = useFieldSiteUpdate(sector);
  const {
    data: near,
    userId,
    timeDiff,
    prepareUserUpdate,
    updateUser,
  } = useUserDataSelector((u) => {
    if (u.sector !== sector || !canAttemptAwakeAction(u)) return;
    const site =
      sites.find((s) => s.x === u.longitude && s.y === u.latitude) ??
      sites.find(
        (s) => Math.abs(s.x - u.longitude) <= 1 && Math.abs(s.y - u.latitude) <= 1,
      );
    return site
      ? { site, at: site.x === u.longitude && site.y === u.latitude }
      : undefined;
  });
  const departed = sites.find(
    (s) => s.timer && (!near?.at || s.questId !== near.site.questId),
  );
  useEffect(() => {
    // Walking atomically cancels the timer, even when no automatic quest check runs.
    if (departed) void utils.gathering.sources.invalidate({ sector });
  }, [departed, sector, utils]);
  const currentGatheringRank = () => {
    const user = utils.profile.getUser.getData()?.userData;
    if (user?.occupation === "GATHERING" && user.userId === userId)
      return getGatheringRank(user.gatheringExperience);
  };
  const work = api.gathering.work.useMutation({
    onMutate: () => ({
      site: source.prepareUpdate(),
      user: prepareUserUpdate(),
      inventory: prepareInventoryUpdate(),
    }),
    onSettled: async (result, error, input, snapshot) => {
      const paid = input.action === "finish";
      if (result?.success && !paid) showActionReadinessToast(result);
      if (result?.success && paid) {
        const collection = formatFieldCollection(result);
        showMutationToast({
          success: true,
          // On phones only the description is visible.
          title: "Collected",
          actionNotice: result.actionNotice,
          message: result.promotedTo
            ? `${collection}. You reached ${capitalizeFirstLetter(result.promotedTo)} in Gathering. Check Profile → Achievements.`
            : `${collection}.`,
          duration: result.promotedTo ? 10000 : undefined,
        });
      }
      // A receipt advances the whole seam, even when its confirmation was lost.
      const mayHaveChanged = result?.success !== false;
      // The shell refreshes every sector when it observes a confirmed rank change.
      const promotion = paid && result?.success ? result.promotedTo : undefined;
      const before = promotion && currentGatheringRank();
      const awaitingPromotion = before && before !== promotion;
      const mayHaveReopenedPrerequisite = result?.success
        ? result.reopenedPrerequisite
        : error && input.action === "start" && input.generation > 0;
      const reconcileSite =
        (paid && mayHaveChanged) || mayHaveReopenedPrerequisite
          ? !awaitingPromotion && resetFieldSites(utils)
          : snapshot &&
            source.updateCache(
              result?.success
                ? (sites) =>
                    getFieldTimerUpdate(
                      sites,
                      { ...input, sector: Number(input.sector) },
                      result.timer,
                    )
                : undefined,
              snapshot.site,
            );
      const reconcileInventory =
        snapshot &&
        (!result || result.itemsChanged || (paid && result.success)) &&
        updateInventory(undefined, snapshot.inventory);
      if (mayHaveChanged) {
        // A completed harvest changes ranks, related balances and achievement progress.
        // Lost responses can have committed those grants as well.
        const reconcileProfile = async () => {
          const revision = snapshot?.user;
          const applied = await updateUser(result, { revision });
          // A recovery patch only projects activity when rewards or progression are unknown.
          if (!applied && result?.success && result.userRecovery)
            await updateUser(undefined, { revision });
          // A failed or stale profile read cannot confirm the receipt's promotion.
          if (awaitingPromotion && currentGatheringRank() !== promotion)
            await resetFieldSites(utils);
          return applied;
        };
        const profile = reconcileProfile();
        const resumedTimerOnly = result?.success && result.resumedTimerOnly;
        const reconcileListings = async () => {
          if (input.action === "cancel") return;
          if (resumedTimerOnly && (await profile)) return;
          await refreshQuestView(utils.quests.specificQuests);
        };
        await Promise.all([
          reconcileSite,
          profile,
          reconcileListings(),
          reconcileInventory,
          paid && refreshQuestProgress(utils),
          // Starting can create or reopen a receipt even if its confirmation was lost.
          input.action === "start" &&
            !resumedTimerOnly &&
            refreshQuestView(utils.quests.getQuestHistory),
        ]);
      } else {
        // Hydration can settle training and crafting before the work is rejected.
        await Promise.all([
          reconcileSite,
          result.requiresUserRefresh &&
            updateUser(undefined, { revision: snapshot?.user }),
          reconcileInventory,
        ]);
      }
    },
  });
  const interact = (site: FieldSite, action: "start" | "finish" | "cancel") => {
    const { questId, x, y, generation, mapId, revision, timer } = site;
    if (!work.isPending)
      work.mutate({
        questId,
        sector,
        x,
        y,
        generation,
        mapId,
        revision,
        timerId: timer?.id,
        action,
      });
  };
  const lastSite = work.variables?.questId;
  const currentSite = near?.site.questId;
  return {
    near,
    timeDiff,
    interact,
    pending: work.isPending,
    issue:
      lastSite === currentSite
        ? (work.error?.message ??
          (work.data?.success === false ? work.data.message : undefined))
        : undefined,
  };
};
