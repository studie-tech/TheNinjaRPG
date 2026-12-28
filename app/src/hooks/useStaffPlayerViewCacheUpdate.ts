import { useQueryClient } from "@tanstack/react-query";
import { trpcPathFromKey } from "@/libs/queryTelemetry";
import { useUserInfo } from "@/utils/UserContext";

/** Reconcile content filtered by the saved player view, including omitted profile relations. */
export const useStaffPlayerViewCacheUpdate = () => {
  const client = useQueryClient();
  const { updateUser, refreshUser } = useUserInfo();

  /** Apply the saved preference and reload content that cannot be recovered from cached rows. */
  const updatePlayerView = async (playsAsPlayer: boolean) => {
    // Back can show the previous view's rows and permissions until a refetch succeeds.
    // Keep active queries attached to their observers for the refresh below.
    client.removeQueries({
      type: "inactive",
      predicate: (query) => {
        const path = trpcPathFromKey(query.queryKey);
        return !!path && (path.startsWith("forum.") || playerViewQueries.has(path));
      },
    });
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

/** Reads whose results depend on the viewer's role but whose keys can outlive a view switch. */
const playerViewQueries = new Set([
  "anbu.get",
  "anbu.getAll",
  "anbu.getRequests",
  "auction.getAuctionListing",
  "auction.getAuctionListings",
  "blackmarket.getRyoOffers",
  "bounty.board",
  "comments.getForumComments",
  "comments.getReportComments",
  "linkPromotion.getLinkPromotions",
  "logs.getContentChanges",
  "profile.getPublicUser",
  "reports.getBan",
  "shrine.getBoostTemplate",
  "villageMission.get",
  "war.getElderVotes",
]);
