import { type Query, type QueryClient, useQueryClient } from "@tanstack/react-query";
import type { UserCache } from "@/deltas/profile";
import { trpcPathFromKey } from "@/libs/queryTelemetry";
import { useUserInfo } from "@/utils/UserContext";

/** Reconcile content filtered by the saved player view, including omitted profile relations. */
export const useStaffPlayerViewCacheUpdate = () => {
  const client = useQueryClient();
  const { updateUser, refreshUser } = useUserInfo();

  /** Apply the saved preference and reload content that cannot be recovered from cached rows. */
  const updatePlayerView = async (playsAsPlayer: boolean) => {
    clearPlayerViewQueries(client);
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
    clearPlayerViewQueries(client);
    void client.refetchQueries({ type: "active", predicate: dependsOnPlayerView });
  });
};

const dependsOnPlayerView = (query: Query) => {
  const path = trpcPathFromKey(query.queryKey);
  return !!path && (path.startsWith("forum.") || playerViewQueries.has(path));
};

const clearPlayerViewQueries = (client: QueryClient) => {
  const cache = client.getQueryCache();
  for (const query of cache.findAll({ predicate: dependsOnPlayerView })) {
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
