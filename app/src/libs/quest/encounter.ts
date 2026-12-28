import { VILLAGE_SYNDICATE_ID } from "@/drizzle/constants";
import type { Quest, UserData } from "@/drizzle/schema";
import { isQuestComplete, isQuestObjectiveAvailable } from "@/libs/objectives";
import { isTutorialActive } from "@/libs/tutorialStatus";
import { postPickupSeconds, type VillageEncounter } from "@/validators/encounter";
import type { QuestTrackerType } from "@/validators/objectives";

/**
 * Shared errands use ordinary travel and claims in hideouts. Syndicate residents
 * can work at local posts when the errand names a Crimes Board contact.
 */
export function getVillageEncounter(
  quest: Pick<Quest, "content" | "requiredVillage">,
  user:
    | Partial<Pick<UserData, "isOutlaw" | "villageId" | "tutorialOn" | "tutorialStep">>
    | null
    | undefined,
) {
  const scene = quest.content.encounter;
  if (!scene || isTutorialActive(user)) return;
  if (
    user?.isOutlaw &&
    !quest.requiredVillage &&
    (user.villageId !== VILLAGE_SYNDICATE_ID || !scene.briefing.boardAnchor)
  )
    return;
  return scene;
}

/** The map, logbook and dialogue share the same run-specific destinations. */
export function encounterJourney(quest: Quest, tracker?: QuestTrackerType) {
  const scene = quest.content.encounter;
  if (!scene || !tracker) return;
  const goal = (id: string) => tracker.goals.find((g) => g.id === id);
  // A saved path can already have earned its reward when staff extend the route.
  const returning = isQuestComplete(quest, tracker);
  const step = returning
    ? scene.steps.find((s) => s.objectiveId === scene.handIn.objectiveId)
    : scene.steps.find(
        (s) =>
          !goal(s.objectiveId)?.done &&
          isQuestObjectiveAvailable(
            quest,
            tracker,
            quest.content.objectives.findIndex((o) => o.id === s.objectiveId),
          ),
      );
  if (!step) return;
  const pickup = postPickupSeconds(
    quest.content.objectives.find((o) => o.id === step.objectiveId),
  );
  return {
    step: pickup ? { ...step, seconds: pickup } : step,
    underway: tracker.goals.some((g) => g.done || g.timestamp),
    returning,
    destination: goal(step.objectiveId),
    label: returning ? scene.handIn.label : step.label,
  };
}

/** Hand-ins belong to the same attempt and village as the work, including after reload. */
export function atHandIn(
  location: { sector: number; longitude: number; latitude: number },
  scene: VillageEncounter,
  tracker?: QuestTrackerType,
) {
  const goal = tracker?.goals.find((g) => g.id === scene.handIn.objectiveId);
  return (
    !!goal &&
    goal.sector === location.sector &&
    goal.longitude === location.longitude &&
    goal.latitude === location.latitude
  );
}

/** A completion must match the server start and arrive within a short grace period. */
export function canFinishInteraction(
  start: string | undefined,
  expected: string,
  now: number,
  seconds: number,
) {
  if (!start || start !== expected) return false;
  const extra = now - Date.parse(start) - seconds * 1000;
  return extra >= 0 && extra <= 15000;
}
