import { type Query, type QueryClient, useQueryClient } from "@tanstack/react-query";
import { getQueryKey } from "@trpc/react-query";
import { api, type RouterInputs, type RouterOutputs } from "@/app/_trpc/client";
import type { UserCache } from "@/deltas/profile";
import { trpcPathFromKey } from "@/libs/queryTelemetry";
import { isSkillVisible } from "@/libs/skillRequirements";
import {
  canCreateNews,
  canSeeHiddenBountyInfo,
  canSeeRyoTradeIdentities,
  getContentRole,
} from "@/utils/permissions";
import { prepareQueryUpdate } from "@/utils/queryCache";
import { useUserInfo } from "@/utils/UserContext";

/** Reconcile content filtered by the saved player view, including omitted profile relations. */
export const useStaffPlayerViewCacheUpdate = () => {
  const client = useQueryClient();
  const { userId, prepareUserUpdate, updateUser, refreshUser } = useUserInfo();

  /** Apply the saved preference and reload content that cannot be recovered from cached rows. */
  const updatePlayerView = async (playsAsPlayer: boolean) => {
    const predicate = preparePlayerViewRefresh(client, userId);
    const patched = await updateUser({ playsAsPlayer });
    // A local patch cannot restore hidden relations. Reuse an awaited recovery
    // only when the profile has settled successfully.
    const needsProfile = patched || prepareUserUpdate() === undefined;
    await Promise.all([
      needsProfile && refreshUser(),
      client.invalidateQueries({ predicate }),
    ]);
  };

  return { updatePlayerView };
};

/** Observe server profile reads for a view switch made in another tab. */
export const trackPlayerViewReads = (client: QueryClient) => {
  let previousId: string | undefined;
  let previousView: boolean | undefined;
  client.getQueryCache().subscribe((event) => {
    if (
      event.type !== "updated" ||
      event.action.type !== "success" ||
      trpcPathFromKey(event.query.queryKey) !== "profile.getUser"
    )
      return;
    const user = (event.query.state.data as UserCache | null | undefined)?.userData;
    // A board or thread can seed the viewer's forum permissions before the profile loads.
    if (!previousId && user?.userId && !event.action.manual) {
      previousId = user.userId;
      previousView = client.getQueryData<RouterOutputs["forum"]["getContext"]>(
        getQueryKey(api.forum.getContext, undefined, "query"),
      )?.playsAsPlayer;
    }
    const changed =
      user?.userId &&
      previousId === user.userId &&
      previousView !== undefined &&
      previousView !== user.playsAsPlayer;
    previousId = user?.userId;
    previousView = user?.playsAsPlayer;
    // Local patches update the baseline, but the switch awaits its own refresh.
    if (!changed || event.action.manual) return;
    const predicate = preparePlayerViewRefresh(client, user.userId);
    // Clear departing data above. When access changes a screen's filters,
    // let the mounted screen load its incoming key.
    const role = getContentRole(user);
    void client.invalidateQueries({
      predicate: (query) => {
        if (!predicate(query)) return false;
        const path = trpcPathFromKey(query.queryKey);
        if (path === "bounty.board") {
          const status = queryInput<RouterInputs["bounty"]["board"]>(query)?.status;
          return canSeeHiddenBountyInfo(role) || !status || status === "OPEN";
        }
        if (path === "forum.getThreads") {
          const staffView =
            queryInput<RouterInputs["forum"]["getThreads"]>(query)?.staffView;
          return staffView === undefined || staffView === canCreateNews(role);
        }
        if (path === "blackmarket.getRyoOffers") {
          const input = queryInput<RouterInputs["blackmarket"]["getRyoOffers"]>(query);
          return input?.anonymous === undefined || canSeeRyoTradeIdentities(role);
        }
        return true;
      },
    });
  });
};

/** Read the procedure input from a tRPC query key to match view-dependent requests. */
const queryInput = <T>(query: Query) =>
  (query.queryKey[1] as { input?: T } | undefined)?.input;

/** Evict inactive queries, clear sensitive active data and return the predicate for refetching. */
const preparePlayerViewRefresh = (
  client: QueryClient,
  userId: string | null | undefined,
) => {
  const cache = client.getQueryCache();
  const predicate = (query: Query) => {
    const path = trpcPathFromKey(query.queryKey);
    if (!path) return false;
    if (path === "profile.getPublicUser") {
      // The viewer always sees their own PvP record. Their AI rule choices refresh separately.
      const input = queryInput<RouterInputs["profile"]["getPublicUser"]>(query);
      return !userId || input?.userId !== userId;
    }
    if (hiddenCatalogueQueries.has(path))
      return queryInput<{ hidden?: boolean }>(query)?.hidden === true;
    if (path === "skillTree.getAllFolders") {
      const input = queryInput<RouterInputs["skillTree"]["getAllFolders"]>(query);
      return input?.includeHidden === true;
    }
    if (path === "auction.getAuctionListings") {
      const input = queryInput<RouterInputs["auction"]["getAuctionListings"]>(query);
      return !input?.onlyMine && !input?.onlyBidOn;
    }
    if (path === "blackmarket.getRyoOffers") {
      const input = queryInput<RouterInputs["blackmarket"]["getRyoOffers"]>(query);
      return (
        !input?.activeToggle &&
        !input?.anonymous &&
        (input?.audience === "Public" || input?.audience === "Directed")
      );
    }
    if (path === "logs.getContentChanges") {
      const input = queryInput<RouterInputs["logs"]["getContentChanges"]>(query);
      // Release filters apply to global and individual histories. Only clan pages mask authors by view.
      return (
        input?.logtype === "jutsu" ||
        input?.logtype === "item" ||
        input?.logtype === "bloodline" ||
        input?.logtype === "guide" ||
        (input?.logtype === "clan" && !!input.relatedId)
      );
    }
    if (path.startsWith("forum."))
      return path !== "forum.personal" && path !== "forum.uploads";
    return playerViewQueries.has(path);
  };
  for (const query of cache.findAll({ predicate })) {
    if (!query.getObserversCount()) {
      cache.remove(query);
      continue;
    }
    // Keep open editors mounted while their data refreshes if it stays visible.
    const path = trpcPathFromKey(query.queryKey);
    if (path === "anbu.get" || path === "anbu.getAll") {
      const villageId =
        path === "anbu.get"
          ? (query.state.data as RouterOutputs["anbu"]["get"] | undefined)?.villageId
          : queryInput<RouterInputs["anbu"]["getAll"]>(query)?.villageId;
      const key = getQueryKey(api.profile.getUser, undefined, "query");
      if (
        villageId &&
        prepareQueryUpdate<UserCache | null>(client, key, (profile) => {
          const viewer = profile?.userData;
          return viewer?.villageId === villageId && viewer.userId === userId;
        }) !== undefined
      )
        continue;
    }
    if (path === "quests.get" && query.state.data) continue;
    if (path === "skillTree.get") {
      const skill = query.state.data as RouterOutputs["skillTree"]["get"] | undefined;
      if (skill && isSkillVisible(skill, false)) continue;
    }
    // Keep observers attached, but never reset to a server seed from the previous view.
    void query.cancel({ silent: true });
    query.setState({
      data: undefined,
      dataUpdatedAt: 0,
      error: null,
      status: "pending",
      fetchStatus: "idle",
    });
  }
  return predicate;
};

/** Reads whose results depend on the viewer's role but whose keys can outlive a view switch. */
const playerViewQueries = new Set([
  "ai.getAiRelations",
  "ai.getRuleChoices",
  "anbu.get",
  "anbu.getAll",
  "anbu.getRequests",
  "auction.getAuctionListing",
  "bloodline.getAllNames",
  "bloodright.catalog",
  "bloodright.get",
  "bounty.board",
  "comments.getForumComments",
  "comments.getReportComments",
  "coop.quest.overview",
  "data.getSkillTreeBalanceStatistics",
  "data.getSkillTreeEffectsBalanceStatistics",
  "gathering.sources",
  "item.getAllNames",
  "item.getEvolutions",
  "item.getItemRelations",
  "jutsu.getAllNames",
  "jutsu.getEvolutions",
  "jutsu.getJutsuRelations",
  "jutsu.getReskinParents",
  "linkPromotion.getLinkPromotions",
  "quests.allianceBuilding",
  "quests.get",
  "quests.getAll",
  "quests.getAllNames",
  "quests.getPetTask",
  "quests.missionHall",
  "quests.specificQuests",
  "reports.getBan",
  "sageMode.getAll",
  "sageMode.getAllNames",
  "shrine.getBoostTemplate",
  "skillTree.get",
  "skillTree.getAll",
  "skillTree.getAllNames",
  "skillTree.getFolderStats",
  "skillTree.getUserSkills",
  "travel.getSectorData",
  "villageMission.get",
  "war.getElderVotes",
]);

/** Public catalogue pages are identical in both views unless the request asks for hidden rows. */
const hiddenCatalogueQueries = new Set([
  "bloodline.getAll",
  "bloodline.getAllReskins",
  "data.getBloodlineEffectsBalanceStatistics",
  "data.getItemEffectsBalanceStatistics",
  "data.getJutsuEffectsBalanceStatistics",
  "item.getAll",
  "jutsu.getAll",
  "jutsu.getAllReskins",
]);
