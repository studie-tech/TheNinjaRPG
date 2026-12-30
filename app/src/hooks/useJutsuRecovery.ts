import { api } from "@/app/_trpc/client";
import { refetchAfter } from "@/utils/queryRecovery";
import { useRequiredUserInfo } from "@/utils/UserContext";

/**
 * Reads again what a change of owned jutsu may have touched, for one that got no answer or
 * met a newer state: the jutsu first and the rest once they arrive.
 */
export const useJutsuRecovery = () => {
  const utils = api.useUtils();
  const { updateUser } = useRequiredUserInfo();
  return async () => {
    const { isReached, refetch } = await refetchAfter(
      utils.jutsu.getUserJutsus.invalidate(undefined, undefined, {
        throwOnError: true,
      }),
    );
    await Promise.all([
      utils.jutsu.getLoadouts.invalidate(undefined, refetch),
      utils.jutsu.getEvolutions.invalidate(undefined, refetch),
      utils.jutsu.getRecentTransfers.invalidate(undefined, refetch),
      utils.jutsu.getUserReskins.invalidate(undefined, refetch),
      isReached && updateUser(undefined, { revision: undefined }),
    ]);
  };
};
