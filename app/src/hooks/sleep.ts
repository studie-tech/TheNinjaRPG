import { useCallback } from "react";
import { api } from "@/app/_trpc/client";
import { RANKS_RESTRICTED_FROM_PVP } from "@/drizzle/constants";
import { showMutationToast } from "@/libs/toast";
import { useUserDataSelector, useUserInfo } from "@/utils/UserContext";

/**
 * Toggle sleep from any page using the shared user-cache revision guard.
 * A late response reconciles newer cache state instead of overwriting it.
 */
export const useSleepToggle = () => {
  const { prepareUserUpdate, updateUser } = useUserInfo();

  const {
    mutate: toggleSleep,
    mutateAsync: setSleep,
    isPending: isTogglingSleep,
  } = api.home.toggleSleep.useMutation({
    onMutate: prepareUserUpdate,
    onSuccess: async (data, _variables, revision) => {
      if (data.success && data.newStatus) {
        await updateUser({ status: data.newStatus }, { revision });
      } else {
        showMutationToast(data, { hideSuccess: true });
      }
    },
  });

  return {
    toggleSleep,
    setSleep,
    isTogglingSleep,
  };
};

/** Sleep before solo play; authored quest challenges and PvP-immune ranks keep their entry rules. */
export const useMinigameSleep = () => {
  const { data: user } = useUserDataSelector((profile) => ({
    rank: profile.rank,
  }));
  const { setSleep, isTogglingSleep } = useSleepToggle();
  const sleepBeforeMinigame = useCallback(
    async (isQuestChallenge = false) => {
      if (!user || RANKS_RESTRICTED_FROM_PVP.includes(user.rank) || isQuestChallenge)
        return { success: true, message: "" };
      return setSleep({ status: "ASLEEP" }).catch(() => ({
        success: false,
        message: "Could not confirm sleep. Try starting the minigame again.",
      }));
    },
    [setSleep, user],
  );
  return { sleepBeforeMinigame, isSleeping: isTogglingSleep };
};
