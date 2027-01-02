import { api } from "@/app/_trpc/client";
import { useQuestStartReconciliation } from "@/hooks/useQuestStartCacheUpdate";
import { showMutationToast } from "@/libs/toast";

/** The hall and its duty officer draw from the same pool and reconcile the same caches. */
export function useRandomMission() {
  const { prepareStart, reconcileStart, onSettled } = useQuestStartReconciliation();
  return api.quests.startRandom.useMutation({
    onMutate: prepareStart,
    onSettled,
    onSuccess: (data, _variables, snapshot) => {
      showMutationToast(data, { hideSuccess: true });
      return reconcileStart(data, snapshot);
    },
  });
}
