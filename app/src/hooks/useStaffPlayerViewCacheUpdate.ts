import { type Query, type QueryClient, useQueryClient } from "@tanstack/react-query";
import { getQueryKey } from "@trpc/react-query";
import { api } from "@/app/_trpc/client";
import type { UserCache } from "@/deltas/profile";
import { trpcPathFromKey } from "@/libs/queryTelemetry";
import { useUserInfo } from "@/utils/UserContext";

/** Reconcile content filtered by the saved player view, including omitted profile relations. */
export const useStaffPlayerViewCacheUpdate = () => {
  const client = useQueryClient();
  const { userId, updateUser, refreshUser } = useUserInfo();

  /** Apply the saved preference and reload content that cannot be recovered from cached rows. */
  const updatePlayerView = async (playsAsPlayer: boolean) => {
    clearPlayerViewQueries(client, userId);
    await updateUser({ playsAsPlayer });
    // Changing the view can hide or restore quest history and concealed locations.
    await Promise.all([
      refreshUser(),
      client.invalidateQueries({
        predicate: (query) => trpcPathFromKey(query.queryKey) !== "profile.getUser",
      }),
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
    const changed =
      user?.userId &&
      previousId === user.userId &&
      previousView !== undefined &&
      previousView !== user.playsAsPlayer;
    previousId = user?.userId;
    previousView = user?.playsAsPlayer;
    // Local patches update the baseline, but the switch awaits its own refresh.
    if (!changed || event.action.manual) return;
    const predicate = clearPlayerViewQueries(client, user.userId);
    void client.refetchQueries({ type: "active", predicate });
  });
};

const clearPlayerViewQueries = (
  client: QueryClient,
  userId: string | null | undefined,
) => {
  const cache = client.getQueryCache();
  // The viewer always sees their own PvP record. Clearing this profile unmounts the AI editor.
  const ownProfile =
    userId &&
    cache.find({
      queryKey: getQueryKey(api.profile.getPublicUser, { userId }, "query"),
    });
  const predicate = (query: Query) => {
    if (query === ownProfile) return false;
    const path = trpcPathFromKey(query.queryKey);
    return !!path && (path.startsWith("forum.") || playerViewQueries.has(path));
  };
  for (const query of cache.findAll({ predicate })) {
    if (!query.getObserversCount()) {
      cache.remove(query);
      continue;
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
  "anbu.get",
  "anbu.getAll",
  "anbu.getRequests",
  "auction.getAuctionListing",
  "auction.getAuctionListings",
  "blackmarket.getRyoOffers",
  "bloodline.getAll",
  "bloodline.getAllNames",
  "bloodright.get",
  "bounty.board",
  "comments.getForumComments",
  "comments.getReportComments",
  "coop.quest.overview",
  "item.getAll",
  "item.getAllNames",
  "item.getEvolutions",
  "jutsu.getAll",
  "jutsu.getAllNames",
  "jutsu.getEvolutions",
  "linkPromotion.getLinkPromotions",
  "logs.getContentChanges",
  "profile.getPublicUser",
  "quests.allianceBuilding",
  "quests.getAll",
  "quests.getAllNames",
  "quests.getPetTask",
  "quests.missionHall",
  "quests.specificQuests",
  "reports.getBan",
  "sageMode.getAll",
  "sageMode.getAllNames",
  "shrine.getBoostTemplate",
  "skillTree.getAll",
  "skillTree.getAllFolders",
  "skillTree.getAllNames",
  "skillTree.getFolderStats",
  "skillTree.getUserSkills",
  "travel.getSectorData",
  "villageMission.get",
  "war.getElderVotes",
]);
