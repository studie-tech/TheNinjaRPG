import { api } from "@/app/_trpc/client";
import { hasOpenStateObjective } from "@/libs/objectives";
import { useUserInfo } from "@/utils/UserContext";
import type { OnboardingStateTask } from "@/validators/objectives";

/** A confirmed patch can update a profile field without resolving the quest steps it unlocks. */
export const useStateObjectiveRefresh = (task: OnboardingStateTask) => {
  const utils = api.useUtils();
  const { refreshUser } = useUserInfo();
  return () => {
    const user = utils.profile.getUser.getData()?.userData;
    if (user && hasOpenStateObjective(user, task)) return refreshUser();
  };
};
