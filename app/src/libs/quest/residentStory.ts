import type { Quest, QuestHistory } from "@/drizzle/schema";
import { hasLiveMinigameProtection } from "@/libs/minigame";
import {
  getActiveObjective,
  isObjectiveComplete,
  isQuestComplete,
} from "@/libs/objectives";
import { isTutorialActive } from "@/libs/tutorialStatus";
import type { UserWithRelations } from "@/routers/profile";
import { briefingAnchor, usesEncounterPosts } from "@/validators/encounter";
import type { QuestTrackerType } from "@/validators/objectives";

/** A visit is an optional conversation at the player's home post, never a new destination or claim gate. */
export function residentHome(user: NonNullable<UserWithRelations>) {
  if (
    user.village?.id !== user.villageId ||
    user.status !== "AWAKE" ||
    isTutorialActive(user) ||
    hasLiveMinigameProtection(user)
  )
    return;
  return user.village;
}

/** Resolve from the live attempt. A receipt can replay a permanent ending, never a previous daily. */
export function residentStory(
  home: ReturnType<typeof residentHome>,
  quest: Quest,
  history: Pick<QuestHistory, "id" | "startedAt" | "endAt" | "completed">,
  tracker?: QuestTrackerType,
) {
  const visit = quest.content.postDialogue;
  if (
    !visit ||
    quest.hidden ||
    !home ||
    !usesEncounterPosts(quest.requiredVillage, visit, home)
  )
    return;
  const post = briefingAnchor(visit, home.id);
  if (!post) return;
  const claimed = !!history.completed;
  if (
    claimed ? quest.questType === "daily" : history.endAt || !tracker || tracker.failed
  )
    return;
  const finished = claimed || (!!tracker && isQuestComplete(quest, tracker));
  const active = tracker && getActiveObjective(quest, tracker);
  const topics = finished
    ? []
    : visit.topics.filter(({ objectiveId }) => {
        if (quest.consecutiveObjectives) return active?.id === objectiveId;
        const objective = quest.content.objectives.find((o) => o.id === objectiveId);
        return objective && tracker && !isObjectiveComplete(tracker, objective).done;
      });
  const label = finished ? visit.ending.label : topics[0]?.label;
  if (!label) return;
  return {
    post,
    // Auto-claim replaces the temporary achievement history row while the player may be reading.
    selection: {
      questId: quest.id,
      attempt:
        finished && quest.questType !== "daily"
          ? "ending"
          : `${history.id}:${history.startedAt?.getTime()}`,
    },
    name: quest.name,
    label: topics.length > 1 ? quest.name : label,
    dialogue: finished ? visit.ending : visit.briefing,
    topics,
  };
}
