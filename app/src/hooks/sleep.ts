import { api } from "@/app/_trpc/client";
import { useLocalStorage } from "@/hooks/localstorage";
import { showMutationToast } from "@/libs/toast";
import { useUserDataRef, useUserInfo } from "@/utils/UserContext";

/** Keep the optional arena wake prompt with the browser's combat preferences. */
export const useArenaWakeConfirmationSetting = () =>
  useLocalStorage("arenaConfirmWake", false);

/**
 * Toggle sleep from any page using the shared user-cache revision guard.
 * A late response reconciles newer cache state instead of overwriting it.
 */
export const useSleepToggle = () => {
  const { userId, prepareUserUpdate, updateUser, refreshUser } = useUserInfo();
  const currentUser = useUserDataRef();

  const { mutate, isPending: isTogglingSleep } = api.home.toggleSleep.useMutation({
    onMutate: () => ({ revision: prepareUserUpdate(), userId }),
    onSuccess: async (data, _variables, snapshot) => {
      if (data.success && data.newStatus) {
        const applied = await updateUser(
          { status: data.newStatus },
          { revision: snapshot?.revision },
        );
        const reconciledUser = currentUser.current;
        const confirmedByProfile =
          reconciledUser &&
          snapshot &&
          reconciledUser.userId === snapshot.userId &&
          reconciledUser.status === data.newStatus;
        if (applied || confirmedByProfile)
          showMutationToast({
            ...data,
            title: data.newStatus === "ASLEEP" ? "Asleep" : "Awake",
            id: "character-sleep-status",
          });
      } else {
        showMutationToast(data, { hideSuccess: true });
        if (data.statusChanged) await refreshUser();
      }
    },
  });

  return {
    toggleSleep: (expectedStatus: "AWAKE" | "ASLEEP") => mutate({ expectedStatus }),
    isTogglingSleep,
  };
};
