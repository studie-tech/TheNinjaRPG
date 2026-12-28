import { useQueryClient } from "@tanstack/react-query";
import { getQueryKey } from "@trpc/react-query";
import { api } from "@/app/_trpc/client";
import { trpcPathFromKey } from "@/libs/queryTelemetry";
import { useUserInfo } from "@/utils/UserContext";

/** Reconcile content filtered by the saved player view, including omitted profile relations. */
export const useStaffPlayerViewCacheUpdate = () => {
  const client = useQueryClient();
  const { updateUser, refreshUser } = useUserInfo();

  /** Apply the saved preference and reload content that cannot be recovered from cached rows. */
  const updatePlayerView = async (playsAsPlayer: boolean) => {
    // Invalidation keeps the previous view's boards, posts and permissions visible
    // on Back until a successful refetch. Active queries still need their observers.
    client.removeQueries({ queryKey: getQueryKey(api.forum), type: "inactive" });
    client.removeQueries({
      queryKey: getQueryKey(api.comments.getForumComments),
      type: "inactive",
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
