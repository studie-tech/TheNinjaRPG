import { BLACKSTEEL_CHAPTERS } from "@/drizzle/constants";
import type { UserData, UserQuest } from "@/drizzle/schema";
import { getActiveObjective, isObjectiveComplete } from "@/libs/objectives";
import type { QuestTrackerType } from "@/validators/objectives";

const ACTIVE_DUTY_ID = BLACKSTEEL_CHAPTERS.find(
  (chapter) => chapter.chapter === 14,
)?.questId;

/** Outlaws can take the original medical route while their patrol duty is unfinished. */
export function getActiveDutyMedicalChoice(
  entry?: UserQuest,
  tracker?: QuestTrackerType,
  user?: Pick<UserData, "isOutlaw" | "missionsC">,
) {
  if (
    !user?.isOutlaw ||
    !entry ||
    entry.questId !== ACTIVE_DUTY_ID ||
    entry.completed ||
    entry.endAt ||
    !tracker ||
    tracker.id !== entry.questId ||
    tracker.failed ||
    tracker.party
  )
    return;
  const { quest } = entry;
  if (quest.id !== entry.questId || quest.questType !== "starter" || quest.teamEnabled)
    return;
  const active = getActiveObjective(quest, tracker);
  if (
    active?.id !== "c1" ||
    active.task !== "c_missions_total" ||
    active.nextObjectiveId !== "d2" ||
    user.missionsC >= active.value ||
    isObjectiveComplete(tracker, active).done
  )
    return;
  const { objectives } = quest.content;
  const question = objectives.find((o) => o.id === "d1");
  const answer = tracker.goals.find((g) => g.id === question?.id);
  const medical = objectives.find((o) => o.id === "c1b");
  if (
    question?.task !== "dialog" ||
    !answer?.done ||
    answer.selectedNextObjectiveId !== active.id ||
    medical?.task !== "medical_experience_gained" ||
    medical.nextObjectiveId !== active.nextObjectiveId ||
    isObjectiveComplete(tracker, medical).done ||
    !question.nextObjectiveId.some((reply) => reply.nextObjectiveId === active.id) ||
    !question.nextObjectiveId.some((reply) => reply.nextObjectiveId === medical.id) ||
    !objectives.some((o) => o.id === medical.nextObjectiveId && o.task === "dialog") ||
    tracker.goals.some(
      (g) =>
        (g.id === medical.id &&
          g.selectedNextObjectiveId &&
          g.selectedNextObjectiveId !== medical.nextObjectiveId) ||
        (g.done && (g.id === medical.nextObjectiveId || g.id === "w1")),
    )
  )
    return;
  return { answer, nextObjectiveId: medical.id };
}
