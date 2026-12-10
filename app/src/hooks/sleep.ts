import { api } from "@/app/_trpc/client";
import { useLocalStorage } from "@/hooks/localstorage";
import { showMutationToast } from "@/libs/toast";
import { useUserInfo } from "@/utils/UserContext";

/** Keep the optional arena wake prompt with the browser's combat preferences. */
export const useArenaWakeConfirmationSetting = () =>
  useLocalStorage("arenaConfirmWake", false);

/**
 * Toggle sleep from any page using the shared user-cache revision guard.
 * A late response reconciles newer cache state instead of overwriting it.
 */
export const useSleepToggle = () => {
  const { prepareUserUpdate, updateUser } = useUserInfo();

  const { mutate: toggleSleep, isPending: isTogglingSleep } =
    api.home.toggleSleep.useMutation({
      onMutate: prepareUserUpdate,
      onSuccess: async (data, _variables, revision) => {
        if (data.success && data.newStatus) {
          if (await updateUser({ status: data.newStatus }, { revision }))
            showMutationToast({
              ...data,
              title: data.newStatus === "ASLEEP" ? "Asleep" : "Awake",
              id: "character-sleep-status",
            });
        } else {
          showMutationToast(data, { hideSuccess: true });
        }
      },
    });

  return {
    toggleSleep,
    isTogglingSleep,
  };
};
