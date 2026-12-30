import { api } from "@/app/_trpc/client";
import { useRequiredUserInfo } from "@/utils/UserContext";

/**
 * Reads again what a change of owned jutsu may have touched, for one that got no answer or
 * met a newer state. The jutsu come first and the rest only once they arrive: each read that
 * fails says so, and one is enough. What is left out then counts as out of date.
 */
export const useJutsuRecovery = () => {
  const utils = api.useUtils();
  const { updateUser } = useRequiredUserInfo();
  return async () => {
    const isReached = await utils.jutsu.getUserJutsus
      .invalidate(undefined, undefined, { throwOnError: true })
      .then(
        () => true,
        () => false,
      );
    const refetch = { refetchType: isReached ? "active" : "none" } as const;
    await Promise.all([
      utils.jutsu.getLoadouts.invalidate(undefined, refetch),
      utils.jutsu.getEvolutions.invalidate(undefined, refetch),
      utils.jutsu.getRecentTransfers.invalidate(undefined, refetch),
      utils.jutsu.getUserReskins.invalidate(undefined, refetch),
      isReached && updateUser(undefined, { revision: undefined }),
    ]);
  };
};
