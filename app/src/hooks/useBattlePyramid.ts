"use client";

import { useState } from "react";
import { api } from "@/app/_trpc/client";
import { useQuestStartCacheUpdate } from "@/hooks/useQuestStartCacheUpdate";
import { hasQuestAttemptsLeft } from "@/libs/quest/availability";
import { questTypeConcurrentBlockMessage } from "@/libs/quest/missionHall";
import { showMutationToast } from "@/libs/toast";
import { useRequiredUserData } from "@/utils/UserContext";

/** The arena and a resident introducing a tower share entry rules and reconciliation. */
export function useBattlePyramid() {
  const { data: userData, prepareUserUpdate, updateUser } = useRequiredUserData();
  const { prepareQuestStartUpdate, updateQuestStart } = useQuestStartCacheUpdate();
  const [startError, setStartError] = useState<{
    questId: string;
    message: string;
  } | null>(null);

  const listing = api.quests.specificQuests.useQuery(
    { level: userData?.level ?? 0, questType: "battlepyramid" },
    // Owned counts gate the button, and inventory changes elsewhere leave this list cached.
    { enabled: !!userData, refetchOnMount: "always" },
  );
  const activeQuest = userData?.userQuests?.find(
    (uq) => !uq.endAt && uq.quest?.questType === "battlepyramid",
  );
  const activeTower = activeQuest
    ? { id: activeQuest.quest.id, name: activeQuest.quest.name }
    : null;
  // The final slot is spent on entry. Keep that climb visible until it ends.
  const towers = listing.data?.filter(
    (tower) => tower.id === activeTower?.id || hasQuestAttemptsLeft(tower),
  );
  const { mutate: startQuest, isPending } = api.quests.startQuest.useMutation({
    onMutate: () => {
      setStartError(null);
      return {
        userRevision: prepareUserUpdate(),
        quests: prepareQuestStartUpdate(),
      };
    },
    onSuccess: async (data, variables, snapshot) => {
      // Failures show above the towers, so only successes get a toast.
      showMutationToast(data.success ? data : { ...data, message: "" }, {
        hideSuccess: true,
      });
      if (!data.success) {
        const tower = towers?.find((q) => q.id === variables.questId);
        setStartError({
          questId: variables.questId,
          message:
            tower &&
            userData &&
            data.message === questTypeConcurrentBlockMessage(tower, userData)
              ? "You can only climb one tower at a time. Finish or abandon your current climb first."
              : data.message,
        });
      }
      const profileApplied = await updateUser(data, {
        revision: snapshot?.userRevision,
      });
      await updateQuestStart(data, snapshot.quests, profileApplied);
    },
  });

  return {
    userData,
    towers,
    activeQuest,
    activeTower,
    startQuest,
    isPending,
    startError,
    setStartError,
    listing,
  };
}
