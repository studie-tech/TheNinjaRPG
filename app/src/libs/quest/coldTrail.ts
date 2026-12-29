import { BLACKSTEEL_CHAPTERS } from "@/drizzle/constants";
import type { UserQuest } from "@/drizzle/schema";
import { getActiveObjective, isObjectiveComplete } from "@/libs/objectives";
import type { QuestTrackerType } from "@/validators/objectives";

const COLD_TRAIL_ID = BLACKSTEEL_CHAPTERS.find(
  (chapter) => chapter.chapter === 12,
)?.questId;

/** The original solo reply remains available while the optional application is open. */
export function getColdTrailSoloChoice(entry?: UserQuest, tracker?: QuestTrackerType) {
  if (
    !entry ||
    entry.questId !== COLD_TRAIL_ID ||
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
    active?.id !== "c4" ||
    active.task !== "join_clan" ||
    active.nextObjectiveId !== "d4" ||
    isObjectiveComplete(tracker, active).done
  )
    return;
  const { objectives } = quest.content;
  const question = objectives.find((o) => o.id === "d3");
  const answer = tracker.goals.find((g) => g.id === question?.id);
  if (
    question?.task !== "dialog" ||
    !answer?.done ||
    answer.selectedNextObjectiveId !== active.id ||
    !question.nextObjectiveId.some((reply) => reply.nextObjectiveId === active.id) ||
    !question.nextObjectiveId.some(
      (reply) => reply.nextObjectiveId === active.nextObjectiveId,
    ) ||
    !objectives.some((o) => o.id === active.nextObjectiveId && o.task === "dialog") ||
    tracker.goals.some((g) => g.id === active.nextObjectiveId && g.done)
  )
    return;
  return { answer, nextObjectiveId: active.nextObjectiveId };
}
