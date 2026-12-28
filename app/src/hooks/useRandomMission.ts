import { api } from "@/app/_trpc/client";
import { useQuestStartCacheUpdate } from "@/hooks/useQuestStartCacheUpdate";
import { showMutationToast } from "@/libs/toast";
import { useUserInfo } from "@/utils/UserContext";

/** The hall and its duty officer draw from the same pool and reconcile the same caches. */
export function useRandomMission() {
  const { prepareQuestStartUpdate, updateQuestStart } = useQuestStartCacheUpdate();
  const { prepareUserUpdate, updateUser } = useUserInfo();
  return api.quests.startRandom.useMutation({
    onMutate: () => ({
      userRevision: prepareUserUpdate(),
      quests: prepareQuestStartUpdate(),
    }),
    onSuccess: async (data, _variables, context) => {
      showMutationToast(data, { hideSuccess: true });
      const profileApplied = await updateUser(data, {
        revision: context?.userRevision,
      });
      await updateQuestStart(data, context.quests, profileApplied);
    },
  });
}
