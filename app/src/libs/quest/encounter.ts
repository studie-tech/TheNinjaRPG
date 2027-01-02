import { VILLAGE_SYNDICATE_ID } from "@/drizzle/constants";
import type { Quest, UserData } from "@/drizzle/schema";
import { oddQHexDistance } from "@/libs/hexgrid";
import {
  getActiveObjective,
  hasUnclaimedPredecessorReward,
  isObjectiveComplete,
  isQuestComplete,
  isQuestObjectiveAvailable,
} from "@/libs/objectives";
import { isTutorialActive } from "@/libs/tutorialStatus";
import { postPickupSeconds, type VillageEncounter } from "@/validators/encounter";
import type { AllObjectivesType, QuestTrackerType } from "@/validators/objectives";
import { hasReward } from "@/validators/rewards";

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

/** A field note can advance only the active branch. A supply claim needs a real receipt on that branch. */
export function farmLessonRewardProblem(
  quest: Quest,
  scene: VillageEncounter,
  tracker: QuestTrackerType | undefined,
  location: Parameters<typeof atHandIn>[0],
  nextObjectiveId?: string,
) {
  if (!tracker || tracker.failed) return "Reopen the active lesson.";
  if (isQuestComplete(quest, tracker)) {
    if (nextObjectiveId !== undefined || !atHandIn(location, scene, tracker, true))
      return scene.handIn.label;
    return;
  }
  const active = getActiveObjective(quest, tracker);
  if (nextObjectiveId !== undefined) {
    if (
      active?.task !== "dialog" ||
      active.overworldPlacementId ||
      scene.steps.some((step) => step.objectiveId === active.id) ||
      !nextObjectiveId ||
      !active.nextObjectiveId.some((reply) => reply.nextObjectiveId === nextObjectiveId)
    )
      return "Choose a reply on the current field note.";
    if (hasUnclaimedPredecessorReward(quest, tracker, active.id))
      return "Collect your supplies before continuing.";
  } else if (
    !quest.content.objectives.some(
      (o, index) =>
        hasReward(o) &&
        isObjectiveComplete(tracker, o).canCollect &&
        isQuestObjectiveAvailable(quest, tracker, index),
    )
  )
    return "There are no supplies to collect.";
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
  const objective = quest.content.objectives.find((o) => o.id === step.objectiveId);
  // Returning to a post is a separate leg with its own cast and travel choice.
  const arrival = returning ? scene.handIn : step;
  const pickup = postPickupSeconds(objective);
  const destination = goal(step.objectiveId);
  // A defeated player resumes at the assigned post. Never replay a walk into
  // an ambush or bring a companion out of cover on a combat retry.
  const retry =
    !returning &&
    tracker.hasRetriedEncounter &&
    (objective?.task === "defeat_opponents" ||
      quest.content.objectives.some(
        (o) => o.task === "reset_quest" && o.resetObjectiveId === step.objectiveId,
      ));
  const escort = !returning && !retry ? step.escort : undefined;
  const departure = !returning ? step.walkFrom : undefined;
  const battle = !returning && objective?.task === "defeat_opponents";
  const from =
    departure || battle
      ? tracker.goals.find(
          (g) => g.done && g.selectedNextObjectiveId === step.objectiveId,
        )
      : undefined;
  const origin = from && scene.steps.find((s) => s.objectiveId === from.id);
  const matches =
    !departure ||
    (!!from &&
      origin?.anchor === departure.anchor &&
      (!departure.maxHexes ||
        (from.sector === destination?.sector &&
          from.longitude !== undefined &&
          from.latitude !== undefined &&
          destination?.longitude !== undefined &&
          destination.latitude !== undefined &&
          oddQHexDistance(
            from.longitude,
            from.latitude,
            destination.longitude,
            destination.latitude,
          ) <= departure.maxHexes)));
  const hasFieldBattles = quest.content.objectives.some(
    (o) => o.task === "defeat_opponents" && o.sectorType === "from_list",
  );
  return {
    step: pickup ? { ...step, seconds: pickup } : step,
    // A reset can clear every completed step without reopening the briefing.
    underway:
      tracker.hasRetriedEncounter ||
      tracker.goals.some((g) => g.done || g.timestamp || g.recentlyDied),
    returning,
    destination,
    // The hand-in stays in the commissioning village even if the first fight is away.
    villageSector: hasFieldBattles
      ? goal(scene.handIn.objectiveId)?.sector
      : destination?.sector,
    hasFieldBattles,
    isLesson: objective?.task === "start_battle" && !!objective.combatLesson,
    isFieldBattle:
      objective?.task === "defeat_opponents" && objective.sectorType === "from_list",
    label: arrival.label,
    onFoot:
      !retry &&
      matches &&
      (!!arrival.onFoot ||
        !!escort ||
        !!arrival.supportingCast?.some((actor) => actor.follow)),
    escort,
    // The driver stays with the load when the player draws off an attacker.
    parkedCart:
      battle && !escort && origin?.escort?.role === "cart" ? origin.anchor : undefined,
    supportingCast: arrival.supportingCast,
  };
}

/** Start at the saved route's frontier so later edits cannot undo work already earned. */
export function pendingScenery(
  quest: Quest,
  tracker: QuestTrackerType,
  sector: number,
) {
  const { encounter, objectives } = quest.content;
  if (!encounter?.steps.some((s) => s.pendingProp)) return [];
  return routeScenery(objectives, encounter.steps, getActiveObjective(quest, tracker), {
    tracker,
    sector,
  });
}

/** A visit can see a prop that changes later at the same post. Rehearsals follow the authored path. */
export function routeScenery(
  objectives: AllObjectivesType[],
  steps: VillageEncounter["steps"],
  first: AllObjectivesType | null | undefined,
  run?: { tracker: QuestTrackerType; sector: number },
) {
  let current = first;
  const pending: VillageEncounter["steps"] = [];
  // Stop at an unanswered choice. Bound the walk in case a saved link loops back.
  for (let i = 0; current && i < objectives.length; i++) {
    const id = current.id;
    const goal = run?.tracker.goals.find((g) => g.id === id);
    if (!run || (goal?.sector === run.sector && !goal.done)) {
      const step = steps.find((s) => s.objectiveId === id);
      if (step?.pendingProp) pending.push(step);
    }
    // A passive travel link can survive a change to dialogue. Only a reply selects a branch.
    if (current.task === "dialog" && !goal?.done) break;
    const next =
      goal?.selectedNextObjectiveId ??
      (goal?.done ? undefined : current.nextObjectiveId);
    if (typeof next !== "string") break;
    current = objectives.find((o) => o.id === next);
  }
  return pending;
}

/** A practice battle accepted at a post must stay opt-in if the player switches to ordinary quest UI. */
export function isPostedLesson(quest?: Pick<Quest, "content">) {
  const first = quest?.content.objectives[0];
  return (
    !!quest?.content.encounter && first?.task === "start_battle" && !!first.combatLesson
  );
}

/** Hand-ins belong to the same attempt and village as the work, including after reload. */
export function atHandIn(
  location: { sector: number; longitude: number; latitude: number },
  scene: VillageEncounter,
  tracker?: QuestTrackerType,
  requirePost = false,
) {
  const goal = tracker?.goals.find((g) => g.id === scene.handIn.objectiveId);
  if (
    requirePost &&
    (!goal?.locationChecked ||
      !goal.checkedPost ||
      goal.checkedPost !==
        scene.steps.find((s) => s.objectiveId === scene.handIn.objectiveId)?.anchor)
  )
    return false;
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
