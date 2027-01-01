import type { ElementDefinition } from "cytoscape";
import {
  isSharedRunQuestType,
  TD_DAILY_WAVES,
  TERMINAL_DIALOG_PREFIX,
  VILLAGE_MISSION_ONLY_TASKS,
  VILLAGE_MISSION_TASKS,
} from "@/drizzle/constants";
import type { Quest, UserData, UserQuest } from "@/drizzle/schema";
import { CS_DAILY_SECONDS } from "@/libs/chakraStorm/content";
import { masteryRewardLabels } from "@/libs/masteryRewards";
import {
  buildRewardChoiceCards,
  formatRewardChoicePreview,
  getFixedChoiceRewards,
  getRewardPickCount,
  isRewardChoiceQuest,
  rewardFromChoiceCards,
} from "@/libs/rewardChoice";
import { collapseRewards } from "@/libs/rewards";
import { capitalizeFirstLetter } from "@/utils/string";
import { hasEndDatePassed } from "@/utils/time";
import { isFixedBattleRoute, isSurveyRoute } from "@/validators/encounter";
import {
  type AllObjectivesType,
  type AllObjectiveTask,
  allObjectiveTasks,
  type ObjectiveTrackerType,
  type OnboardingStateTask,
  objectiveImageMap,
  type QuestContentType,
  type QuestTrackerType,
  supportsFieldJourney,
} from "@/validators/objectives";
import {
  QuestReward,
  type QuestRewardType,
  rewardPayloads,
} from "@/validators/rewardPackages";
import {
  hasReward,
  ObjectiveReward,
  type ObjectiveRewardType,
} from "@/validators/rewards";

/**
 * Content id a dialog choice reports. A terminal branch has no follow-up objective, so it
 * sends an objective-scoped sentinel for the server to complete the dialog instead of
 * re-opening it.
 */
export const dialogChoiceContentId = (
  nextObjectiveId: string | undefined,
  objectiveId: string,
) => nextObjectiveId ?? `${TERMINAL_DIALOG_PREFIX}${objectiveId}`;

/** Unfiltered objectives include legacy definitions without a classification. */
export const requiredJutsuClassification = (objective: AllObjectivesType) =>
  objective.task === "jutsus_mastered" && objective.offenseClassification !== "None"
    ? objective.offenseClassification
    : undefined;

/** Keep an existing protection objective visible when the quest settings change. */
export const getObjectiveTaskOptions = (
  { questType, teamEnabled }: Pick<Quest, "questType" | "teamEnabled">,
  selectedTask: AllObjectiveTask,
) => {
  const tasks: AllObjectiveTask[] =
    questType === "village_mission"
      ? [...VILLAGE_MISSION_TASKS]
      : allObjectiveTasks
          .filter((task) => {
            if (task === "protect_ally")
              return !teamEnabled && !isSharedRunQuestType(questType);
            return !VILLAGE_MISSION_ONLY_TASKS.some((only) => only === task);
          })
          .sort();
  if (selectedTask === "protect_ally" && !tasks.includes(selectedTask)) {
    tasks.push(selectedTask);
  }
  return tasks;
};

export const getObjectiveImage = (objective: AllObjectivesType) => {
  const badge = objectiveImageMap[objective.task] ?? { image: "", title: "???" };
  if (objective.task === "d_missions_total" && objective.allowOutlawCrimes)
    return { ...badge, title: "D-rank assignments" };
  const classification = requiredJutsuClassification(objective);
  return classification
    ? { ...badge, title: `${badge.title} (${classification})` }
    : badge;
};

/** Where to go, and what to do there, for an objective the quest dialog cannot finish. */
export type ObjectiveActionGuide = { href: string; label: string; hint?: string };

const FARM_HINT = "Farming is open to every ninja, whatever your profession.";

/**
 * Farm objectives only count work done on the player's own farm (Home, then Farm), which the
 * quest scene never shows. Starter lessons such as "Introduction to Farming" depend on this.
 */
const objectiveActionGuides: Partial<Record<string, ObjectiveActionGuide>> = {
  seeds_planted: {
    href: "/farm",
    label: "Open your farm",
    hint: `Go to Home and press Farm, tap an empty plot and plant a seed. Buy more seeds in the farm Market. ${FARM_HINT}`,
  },
  plants_watered: {
    href: "/farm",
    label: "Open your farm",
    hint: `Go to Home and press Farm, then press Water all or tap a growing plot. ${FARM_HINT}`,
  },
  plants_fertilized: {
    href: "/farm",
    label: "Open your farm",
    hint: `Go to Home and press Farm, then fertilize your crops or tap a growing plot. ${FARM_HINT}`,
  },
  plants_harvested: {
    href: "/farm",
    label: "Open your farm",
    hint: `Go to Home and press Farm, then press Harvest all once crops are ready. ${FARM_HINT}`,
  },
  c_missions_total: {
    href: "/missionhall",
    label: "Open the Mission Hall",
    hint: "Check your daily limit. If a claim is missing, reload once before taking another job.",
  },
  medical_experience_gained: {
    href: "/missionhall",
    label: "Find medical missions",
    hint: "Finish your current job first. Medical has its own daily limit. Cases count even at the medical XP cap.",
  },
  spars_won: {
    href: "/battlearena#Sparring",
    label: "Find sparring partners",
    hint: "At home, search by name or turn off Near my level to find more opponents. Only wins under Normal rules count.",
  },
  arena_kills: {
    href: "/battlearena#Arena",
    label: "Choose an Arena opponent",
    hint: "At home, choose Arena and tap Fight. You can pick a lower level or face the same opponent again.",
  },
  bank_deposit: {
    href: "/bank",
    label: "Go to the bank",
    hint: "Deposit ryo at your village bank. Banked ryo is safe from robbers and earns interest every day.",
  },
  minutes_training: {
    href: "/traininggrounds",
    label: "Open the training grounds",
    hint: "Train under Masteries or Elements. Minutes count when you earn gains. Both can run together.",
  },
  queue_energy: {
    href: "/traininggrounds",
    label: "Open the training grounds",
    hint: "Pick the Queue mode when training a stat. Queued energy keeps training while you are offline.",
  },
  claim_streak: {
    href: "/profile?tab=dashboard",
    label: "Open your dashboard",
    hint: "Claim today's activity streak reward under Right now on your profile dashboard.",
  },
  tower_defense_duty: {
    href: "/towerDefense",
    label: "Go to the Guard Hall",
    hint: `Clear ${TD_DAILY_WAVES} waves in one regular Tower Defense run. From wave 1, reach wave ${TD_DAILY_WAVES + 1}. Duty pays once per UTC day.`,
  },
  chakra_storm_scout: {
    href: "/chakraStorm",
    label: "Go to the Scout Post",
    hint: `Finish one regular run at ${CS_DAILY_SECONDS / 60} minutes or later for the daily payout. If Retry verification appears, use it before starting another run.`,
  },
  send_message: {
    href: "/tavern",
    label: "Open the tavern",
    hint: "Check the channel before you say hello in the Tavern.",
  },
  cook_meal: {
    href: "/home?panel=kitchen",
    label: "Go to your kitchen",
    hint: `In Home → Kitchen, start one batch. A queued meal counts when cooking starts. Meals need crops. Go to Home and press Farm to plant, water and harvest. Try the farm Market for seeds, the Academy’s Introduction to Farming for starter seeds or the Auction House for crops. ${FARM_HINT}`,
  },
  feed_pet: {
    href: "/profile?tab=pet",
    label: "Open your companion",
    hint: "In Profile → Pet, check that your companion’s appearance is ready for its current rank. In Care, pick a finished meal and confirm Feed one meal. Wait for the timer if needed. Visit the Bondkeeper Sanctuary on Wake Island to adopt. Only your first adoption is free.",
  },
  roll_element: {
    href: "/profile?tab=character",
    label: "Check your profile",
  },
  equip_item: {
    href: "/items",
    label: "Open your items",
    hint: "Gear you already wear counts. Check either Hand or an armor slot. Thrown tools and keystones don’t count.",
  },
  get_sensei: {
    href: "/traininggrounds?section=Covert%20%26%20Sensei",
    label: "Find a sensei",
    hint: "Request a Jonin as your sensei at the training grounds. Students with a sensei gain extra training experience.",
  },
  choose_occupation: {
    href: "/occupation",
    label: "Choose a job",
    hint: "In Occupation, tap Select, then Confirm Selection and Choose. Check how long you’ll need to keep the job.",
  },
  join_clan: {
    href: "/clanhall",
    label: "Visit the clan hall",
    hint: "Membership counts. At home, open a clan or faction with a leader. Requests → Send Request sends a real application. In The Cold Trail, Go solo pays the same and keeps pending requests open.",
  },
  job_contract_completed: {
    href: "/occupation",
    label: "Open your job",
    hint: "Collect at a field site, claim a Gathering quest, win a contract’s final hunt or earn crafting experience. Earlier work counts.",
  },
};

type GuidedObjective = Pick<AllObjectivesType, "task"> & {
  allowOutlawCrimes?: boolean;
};

/** A separate lifetime crime record can satisfy an opted-in mission goal while outlawed. */
export const canCountOutlawCrimes = (objective: GuidedObjective, isOutlaw = false) =>
  isOutlaw &&
  objective.task === "d_missions_total" &&
  objective.allowOutlawCrimes === true;

/** The page an objective is progressed on, or null when the objective card needs no pointer. */
export const getObjectiveActionGuide = (
  objective: GuidedObjective,
  isOutlaw = false,
): ObjectiveActionGuide | null => {
  if (isOutlaw && objective.task === "c_missions_total") return null;
  if (canCountOutlawCrimes(objective, isOutlaw))
    return {
      href: "/missionhall",
      label: "Open the Crimes Board",
      hint: "Choose D-rank under Missions and claim each crime. The bar shows the higher of your two totals. Missions and crimes count separately.",
    };
  return objectiveActionGuides[objective.task] ?? null;
};

/**
 * Checks if an objective is complete based on the provided tracker and objective.
 * @param tracker - The quest tracker object.
 * @param objective - The objective to check.
 * @returns An object containing the value, done status, and canCollect status of the objective.
 */
export const isObjectiveComplete = (
  tracker: QuestTrackerType,
  objective: AllObjectivesType,
) => {
  const status = tracker.goals.find((g) => g.id === objective.id);
  const value = status?.value || 0;
  const done = status?.done || ("value" in objective && value >= objective.value);
  const canCollect = !status?.collected && done;
  return { value, done, canCollect, status };
};

/**
 * Whether a lost start_battle objective can be fought again. A loss that completed the
 * objective (a `completionOutcome` of "Lose"/"Any", or routing to a `failObjectiveId`
 * branch) has already moved the quest on, so there is nothing left to retry.
 */
export const canRetryQuestBattle = (
  goal: Pick<ObjectiveTrackerType, "recentlyDied" | "done"> | undefined,
) => !!goal?.recentlyDied && !goal.done;

/**
 * Outgoing links of an objective, in display order: next (a string, or one per dialog branch),
 * then fail, then reset. Unset and empty ids are left out.
 */
export const objectiveLinks = (objective: AllObjectivesType): ObjectiveLink[] => {
  const { nextObjectiveId, failObjectiveId, resetObjectiveId } = objective as {
    nextObjectiveId?: unknown;
    failObjectiveId?: unknown;
    resetObjectiveId?: unknown;
  };
  const nextIds: unknown[] = Array.isArray(nextObjectiveId)
    ? nextObjectiveId.map((branch) => branch?.nextObjectiveId)
    : [nextObjectiveId];
  return [
    ...nextIds.map((target) => ({ target, kind: "next" as const })),
    { target: failObjectiveId, kind: "fail" as const },
    { target: resetObjectiveId, kind: "reset" as const },
  ].filter(
    (link): link is ObjectiveLink => !!link.target && typeof link.target === "string",
  );
};

type ObjectiveLink = { target: string; kind: "next" | "fail" | "reset" };

/** Whether completing or failing `objective` can lead to `targetId`; a reset is not progress. */
const leadsTo = (objective: AllObjectivesType, targetId: string) =>
  objectiveLinks(objective).some(
    (link) => link.kind !== "reset" && link.target === targetId,
  );

/**
 * Finds the predecessor objective for a given target objective id.
 * @param objectives - The list of all objectives.
 * @param targetId - The id of the objective whose predecessor to find.
 * @returns The predecessor objective, or undefined if none exists.
 */
export const findPredecessor = (
  objectives: AllObjectivesType[],
  targetId: string,
): AllObjectivesType | undefined => objectives.find((obj) => leadsTo(obj, targetId));

/** Order prerequisites before successors, choosing ready objectives in authored order. */
export const orderObjectivesByPrerequisites = (objectives: AllObjectivesType[]) => {
  const remaining = [...objectives];
  const ordered: AllObjectivesType[] = [];
  while (remaining.length > 0) {
    const index = remaining.findIndex(
      (objective) => !findPredecessor(remaining, objective.id),
    );
    // Invalid cyclic content still passes through the runtime availability guards.
    if (index === -1) return [...ordered, ...remaining];
    ordered.push(...remaining.splice(index, 1));
  }
  return ordered;
};

/**
 * A fixed series of fights may advertise its length and shared terms without sending
 * opponents or dialogue in the listing. Branches and checkpoints keep their own rules.
 */
export const getPyramidClimb = (
  quest: Pick<UserQuest["quest"], "content" | "consecutiveObjectives">,
  tracker?: QuestTrackerType,
) => {
  if (!quest.consecutiveObjectives) return;
  const { objectives } = quest.content;
  // Editor storage order need not match the route through the floors.
  if (new Set(objectives.map((o) => o.id)).size !== objectives.length) return;
  const steps = orderObjectivesByPrerequisites(
    objectives.filter((o) => o.task !== "reset_quest"),
  );
  if (steps.at(-1)?.task !== "win_quest") return;
  const fights = steps.filter((o) => o.task === "start_battle");
  if (!fights.length) return;
  for (const [index, step] of steps.slice(0, -1).entries()) {
    const next = steps[index + 1]?.id;
    if (step.task === "dialog") {
      if (
        step.nextObjectiveId.length !== 1 ||
        step.nextObjectiveId[0]?.nextObjectiveId !== next
      )
        return;
    } else if (
      step.task !== "start_battle" ||
      step.completionOutcome !== "Win" ||
      step.nextObjectiveId !== next ||
      (step.failObjectiveId &&
        !objectives.some(
          (o) => o.task === "reset_quest" && o.id === step.failObjectiveId,
        ))
    )
      return;
  }
  const restart = fights.every((fight) =>
    objectives.some(
      (o) =>
        o.task === "reset_quest" &&
        o.id === fight.failObjectiveId &&
        (!o.resetObjectiveId || o.resetObjectiveId === steps[0]?.id),
    ),
  );
  const petXP = fights[0]?.reward_pet_experience;
  // A done goal can lead to either the next floor or a reset. Older trackers
  // without a saved choice only establish the total number of fights.
  let cleared: number | undefined = tracker ? 0 : undefined;
  if (tracker) {
    for (const fight of fights) {
      const goal = tracker.goals.find((g) => g.id === fight.id);
      if (!goal?.done) continue;
      if (!goal.selectedNextObjectiveId) {
        cleared = undefined;
        break;
      }
      if (goal.selectedNextObjectiveId === fight.nextObjectiveId)
        cleared = (cleared ?? 0) + 1;
    }
  }
  return {
    total: fights.length,
    cleared,
    restart,
    petXP:
      petXP &&
      fights.every(
        (fight) =>
          fight.reward_pet_experience === petXP && !fight.reward_packages?.length,
      )
        ? petXP
        : undefined,
  };
};

/**
 * Finds the predecessor objective for a given target objective id, and checks if it is completed.
 * @param objectives - The list of all objectives.
 * @param targetId - The id of the objective whose predecessor to find.
 * @param tracker - The quest tracker object.
 * @returns The predecessor objective, or undefined if none exists.
 */
export const findCompletedPredecessor = (
  objectives: AllObjectivesType[],
  targetId: string,
  tracker: QuestTrackerType,
): AllObjectivesType | undefined => {
  return objectives.find((obj) => {
    // An objective cannot be its own predecessor
    if (obj.id === targetId) return false;

    if (!leadsTo(obj, targetId)) return false;

    // Check if predecessor is complete
    const status = tracker.goals.find((goal) => goal.id === obj.id);
    return status?.done;
  });
};

/**
 * Checks if a quest is complete.
 * @param quest - The quest object.
 * @param tracker - The quest tracker object.
 * @returns A boolean indicating whether the quest is complete.
 */
export const isQuestComplete = (
  quest: Pick<Quest, "content" | "consecutiveObjectives">,
  tracker: QuestTrackerType,
) => {
  const objectives = quest.content.objectives;
  if (!quest.consecutiveObjectives) {
    // All objectives must be complete
    return objectives.every(
      (objective) => isObjectiveComplete(tracker, objective).done,
    );
  }

  const { ids, cyclic } = selectedObjectivePath(objectives, tracker);
  if (ids.length === 0 || cyclic) return false;
  return ids.every((id) => {
    const objective = objectives.find((obj) => obj.id === id);
    return !!objective && !!isObjectiveComplete(tracker, objective).done;
  });
};

/**
 * Objective ids along the branch the tracker selected, from the starting objective (the one
 * without a predecessor), stopping at the first unfinished objective. A saved next link
 * selects a branch but does not satisfy the objective that owns it. `cyclic` reports a
 * selection that loops back on itself.
 */
export const selectedObjectivePath = (
  objectives: AllObjectivesType[],
  tracker: QuestTrackerType,
) => {
  const visited = new Set<string>();
  let currentId = objectives.find((obj) => !findPredecessor(objectives, obj.id))?.id;
  while (currentId && !visited.has(currentId)) {
    visited.add(currentId);
    const id = currentId;
    const goal = tracker.goals.find((goal) => goal.id === id);
    if (!goal?.done) break;
    currentId = goal.selectedNextObjectiveId;
    // A saved patrol or survey can lack a next link. Follow only a proven
    // continuation, never infer a choice, an outcome or credit for another stop.
    if (!currentId) {
      const current = objectives.find((o) => o.id === id);
      if (
        current &&
        "nextObjectiveId" in current &&
        typeof current.nextObjectiveId === "string" &&
        ((current.task === "defeat_opponents" && isFixedBattleRoute(objectives)) ||
          isSurveyRoute(objectives))
      )
        currentId = current.nextObjectiveId;
    }
  }
  return { ids: [...visited], cyclic: !!currentId };
};

/**
 * Checks if a quest objective is available.
 * @param quest - The quest object.
 * @param tracker - The quest tracker object.
 * @param objectiveIdx - The index of the objective to check.
 * @returns A boolean indicating whether the objective is available.
 */
export const isQuestObjectiveAvailable = (
  quest: Quest,
  tracker: QuestTrackerType,
  objectiveIdx: number,
) => {
  // If not using consecutive objectives, all are available
  if (!quest.consecutiveObjectives) return true;

  const objectives = quest.content.objectives;
  const currentObjective = objectives[objectiveIdx];
  if (!currentObjective) return false;

  return selectedObjectivePath(objectives, tracker).ids.includes(currentObjective.id);
};

/**
 * Whether the finished objective leading to `objectiveId` still holds a reward the player
 * has not claimed. Any reward check collects it, including a dialog answer, so the
 * conversation waits for the reward just earned. Older unclaimed rewards elsewhere in the
 * quest, such as an opening level check, do not hold it.
 */
export const hasUnclaimedPredecessorReward = (
  quest: Pick<Quest, "content">,
  tracker: QuestTrackerType,
  objectiveId: string,
) => {
  const predecessor = findCompletedPredecessor(
    quest.content.objectives,
    objectiveId,
    tracker,
  );
  if (!predecessor) return false;
  const goal = tracker.goals.find((g) => g.id === predecessor.id);
  return !!goal?.done && !goal.collected && hasReward(predecessor);
};

/** A dynamic sector can be known before its tile. Authored placeholders never count as rolls. */
export const objectiveLocationReady = (
  objective: AllObjectivesType,
  goal?: ObjectiveTrackerType,
) => ({
  sector:
    !("sectorType" in objective) ||
    objective.sectorType === "specific" ||
    goal?.sector !== undefined,
  tile:
    !("locationType" in objective) ||
    objective.locationType === "specific" ||
    (goal?.longitude !== undefined && goal.latitude !== undefined),
});

/** Only a playable step can supply a walking route or its marker. */
export const activeFieldJourney = (
  quest: Quest,
  tracker: QuestTrackerType | undefined,
  objective: AllObjectivesType,
) => {
  if (
    !objective.journey ||
    !supportsFieldJourney(objective) ||
    !tracker ||
    tracker.failed ||
    tracker.fieldWork ||
    quest.hidden ||
    hasEndDatePassed(quest.endsAt) ||
    hasUnclaimedPredecessorReward(quest, tracker, objective.id)
  )
    return;
  return objective.journey;
};

/** An unplaced walking dialog uses Continue at the handoff, even if its tracker still holds the previous tile. */
export const hasDialogHandoff = (objective: AllObjectivesType) =>
  objective.task === "dialog" &&
  !objective.overworldPlacementId &&
  !!objective.journey?.destination;

/** A bound NPC may have a known sector before its live placement supplies the tile.
 * The tracker copies fixed coordinate defaults, but a dynamically rolled zero is real. */
export const fieldJourneySector = (
  objective: AllObjectivesType,
  saved?: ObjectiveTrackerType,
) => {
  const defaultOrigin =
    objective.sector === 0 && objective.longitude === 0 && objective.latitude === 0;
  const copiedOrigin =
    defaultOrigin &&
    objective.overworldPlacementId &&
    (!("sectorType" in objective) || objective.sectorType === "specific") &&
    saved?.sector === 0 &&
    saved.longitude === 0 &&
    saved.latitude === 0;
  return (
    objective.journey?.destination?.sector ??
    objective.journey?.via?.sector ??
    (copiedOrigin ? undefined : saved?.sector) ??
    (defaultOrigin ? undefined : objective.sector)
  );
};

/** Only an unplaced walk follows the player when no sector is known. */
export const fieldDestination = (
  objective: AllObjectivesType,
  tracker: QuestTrackerType | undefined,
  currentSector?: number,
) => {
  const { journey } = objective;
  if (!journey?.destination) return;
  const saved = tracker?.goals.find((g) => g.id === objective.id);
  return {
    ...journey.destination,
    sector: fieldJourneySector(objective, saved) ?? currentSector,
  };
};

/** Each successful roll pays the configured quantity for every item in its group. */
const countRewardUnits = (items: ObjectiveRewardType["reward_items"]) => {
  let guaranteed = 0;
  let possible = 0;
  for (const { ids, quantity, number } of items) {
    const units = (ids?.length ?? 0) * Math.max(1, Math.floor(quantity ?? 1));
    if ((number ?? 100) >= 100) guaranteed += units;
    else if (number > 0) possible += units;
  }
  return { guaranteed, possible };
};

/** Pet XP depends on the active companion's readiness when the player claims. */
const rewardClaimParts = (
  reward: Partial<
    Pick<
      ObjectiveRewardType,
      | "reward_rank"
      | "reward_exp"
      | "reward_money"
      | "reward_pet_experience"
      | "reward_items"
    >
  >,
  options?: { countItemUnits: boolean },
) => {
  const guaranteed = options?.countItemUnits
    ? countRewardUnits(reward.reward_items ?? []).guaranteed
    : 0;
  return [
    reward.reward_rank && reward.reward_rank !== "NONE"
      ? `${capitalizeFirstLetter(reward.reward_rank.toLowerCase())} rank`
      : "",
    reward.reward_exp ? `${reward.reward_exp.toLocaleString()} XP` : "",
    reward.reward_money ? `${reward.reward_money.toLocaleString()} ryo` : "",
    guaranteed > 1 ? `${guaranteed.toLocaleString()} items` : "",
    reward.reward_pet_experience
      ? `${reward.reward_pet_experience.toLocaleString()} pet XP if your active companion is ready for battle`
      : "",
  ].filter(Boolean);
};

const claimLabel = (parts: string[]) =>
  parts.length ? `Claim ${parts.join(" + ")}` : "Claim reward";

/** Name every guaranteed reward on the claim control. */
export const getRewardClaimLabel = (...args: Parameters<typeof rewardClaimParts>) =>
  claimLabel(rewardClaimParts(...args));

/**
 * The reward of one objective, or of the whole quest for the objective that wins it:
 * whether it waits to be claimed, and what the claim says.
 */
export const getQuestClaim = (
  quest: Pick<Quest, "content" | "consecutiveObjectives">,
  tracker: QuestTrackerType,
  objectiveId: string | undefined,
) => {
  const objective = quest.content.objectives.find((entry) => entry.id === objectiveId);
  if (!objective) return undefined;
  const goal = tracker.goals.find((entry) => entry.id === objective.id);
  // Winning collects itself; what is left to claim is the finished quest.
  const isQuestWin = objective.task === "win_quest";
  const parts = rewardClaimParts(
    isQuestWin ? collapseRewards(rewardPayloads(quest.content.reward)) : objective,
  );
  return {
    isReady: isQuestWin
      ? isQuestComplete(quest, tracker)
      : !!goal?.done && !goal.collected,
    text: objective.description,
    // A won quest pays out from its Quests entry's claim, named the same here.
    label: claimLabel(parts),
    parts,
  };
};

/**
 * Returns the active objective for a quest.
 * @param quest - The quest object.
 * @param tracker - The quest tracker object.
 * @returns The active objective.
 */
export const getActiveObjective = (quest: Quest, tracker: QuestTrackerType) => {
  if (!quest.consecutiveObjectives) return null;
  const objectives = quest.content.objectives;
  const { ids } = selectedObjectivePath(objectives, tracker);
  return objectives.find((o) => {
    const trackerObjective = tracker.goals.find((g) => g.id === o.id);
    return ids.includes(o.id) && !trackerObjective?.done;
  });
};

/** Equipment slots that hold armor or a weapon, as opposed to tools and keystones. */
const GEAR_SLOTS: readonly string[] = [
  "HEAD",
  "CHEST",
  "LEGS",
  "FEET",
  "HAND_1",
  "HAND_2",
  "WAIST",
];

/** Recognize the same equipped slots in a profile, a purchase and an inventory change. */
export const hasObjectiveGear = (items?: readonly { equipped: string }[] | null) =>
  items?.some((entry) => GEAR_SLOTS.includes(entry.equipped)) ?? false;

/** Only reachable, unfinished steps need to reconcile a confirmed state change. */
export const hasOpenStateObjective = (
  user: Pick<UserData, "questData"> & { userQuests: UserQuest[] },
  task: OnboardingStateTask,
) =>
  user.userQuests?.some(({ questId, quest, completed, endAt }) => {
    if (completed || endAt || !quest.content.objectives.some((o) => o.task === task))
      return false;
    const tracker = user.questData?.find((entry) => entry.id === questId);
    if (!tracker || tracker.failed) return false;
    return quest.content.objectives.some(
      (objective, index) =>
        objective.task === task &&
        !tracker.goals.find((goal) => goal.id === objective.id)?.done &&
        isQuestObjectiveAvailable(quest, tracker, index),
    );
  }) ?? false;

/** Objectives that resolve by themselves, so their text is never put in front of the player. */
const UNSEEN_DIALOGUE_TASKS = ["win_quest", "fail_quest", "reset_quest", "new_quest"];

export type QuestDialogueEntry = {
  objectiveId: string;
  text: string;
  /** The choice the player made, when it can be told apart from the other choices. */
  answer?: string;
};

/**
 * Quest text the player has already been given, oldest first. Consecutive quests give it along
 * the selected branch, up to the active objective; the rest of the branch and the branches not
 * taken stay unread. A conversation held at an overworld NPC counts once it has been answered
 * there, and other quests only count their answered conversations.
 */
export const getSeenQuestDialogue = (
  quest: Pick<Quest, "content" | "consecutiveObjectives">,
  tracker: QuestTrackerType,
): QuestDialogueEntry[] => {
  const { objectives } = quest.content;
  const reached = quest.consecutiveObjectives
    ? selectedObjectivePath(objectives, tracker).ids.flatMap(
        (id) => objectives.find((objective) => objective.id === id) ?? [],
      )
    : objectives.filter((objective) => objective.task === "dialog");
  return reached.flatMap((objective) => {
    const text = objective.description;
    if (!text || UNSEEN_DIALOGUE_TASKS.includes(objective.task)) return [];
    const goal = tracker.goals.find((g) => g.id === objective.id);
    const isHeldAtNpc = objective.task === "dialog" && !!objective.overworldPlacementId;
    if (!goal?.done && (!quest.consecutiveObjectives || isHeldAtNpc)) return [];
    const answers =
      objective.task === "dialog" && goal?.done
        ? objective.nextObjectiveId.filter(
            (branch) => branch.nextObjectiveId === goal.selectedNextObjectiveId,
          )
        : [];
    return [
      {
        objectiveId: objective.id,
        text,
        answer: answers.length === 1 ? answers[0]?.text : undefined,
      },
    ];
  });
};

/** The confirmed victory displayed above a completed quest's claim, if its final order is a fight. */
export function getTerminalVictory(
  quest: Pick<Quest, "content" | "consecutiveObjectives">,
  tracker: QuestTrackerType,
  id = getSeenQuestDialogue(quest, tracker).at(-1)?.objectiveId,
) {
  if (!id || tracker.failed || !quest.consecutiveObjectives) return;
  const { objectives } = quest.content;
  const battle = objectives.find((o) => o.id === id);
  if (battle?.task !== "defeat_opponents" || battle.completionOutcome !== "Win") return;
  const goal = tracker.goals.find((g) => g.id === id);
  if (!goal?.done || goal.recentlyDied) return;
  const next = battle.nextObjectiveId;
  if (!next)
    return !goal.selectedNextObjectiveId && !battle.failObjectiveId
      ? battle
      : undefined;
  if (goal.selectedNextObjectiveId !== next || battle.failObjectiveId === next) return;
  if (objectives.find((o) => o.id === next)?.task === "win_quest") return battle;
}

/**
 * Builds Cytoscape edge definitions for a list of quest objectives.
 *
 * If `consecutiveObjectives` is false, an empty array is returned. Otherwise the function
 * will look at the `nextObjectiveId` field of every objective and create an edge for each
 * valid connection (i.e. where the referenced objective exists in the provided array).
 *
 * Special handling is applied for the `dialog` objective type where `nextObjectiveId` is an
 * array of objects of shape `{ text: string; nextObjectiveId?: string }`. Each entry that
 * contains a `nextObjectiveId` will generate its own edge.
 *
 * @param objectives       All objectives in the quest.
 * @param consecutive      Whether the quest enforces consecutive objectives.
 * @returns                Array of Cytoscape `ElementDefinition` objects representing edges.
 */
export const buildObjectiveEdges = (
  objectives: AllObjectivesType[],
  consecutive: boolean,
): ElementDefinition[] => {
  if (!consecutive) return [];

  const validIds = new Set(objectives.map((o) => o.id));
  const edges: ElementDefinition[] = [];
  const seen = new Set<string>(); // Ensure unique edge ids

  for (const obj of objectives) {
    for (const { target, kind } of objectiveLinks(obj)) {
      const edgeId = `${obj.id}${EDGE_ID_SEPARATOR[kind]}${target}`;
      if (!validIds.has(target) || seen.has(edgeId)) continue;
      seen.add(edgeId);
      const data = { id: edgeId, source: obj.id, target };
      edges.push(
        kind === "next"
          ? { data: { ...data, label: "" } }
          : { data, classes: `${kind}-edge` },
      );
    }
  }

  return edges;
};

const EDGE_ID_SEPARATOR: Record<ObjectiveLink["kind"], string> = {
  next: "__to__",
  fail: "__fail_to__",
  reset: "__reset_to__",
};

/**
 * Summarize direct and packaged rewards in the same composition used for payout.
 * @param reward - Quest or objective rewards, including editable snapshots.
 * @param options - Explain conditional grants on previews before the player commits.
 * @returns Display entries for the combined reward payload, or an empty list.
 */
export const getRewardArray = (
  reward?: QuestRewardType,
  options?: { showRequirements: boolean; countItemUnits?: boolean },
) => {
  const rewards: string[] = [];
  if (!reward) return rewards;
  if (reward.reward_level) rewards.push(`level ${reward.reward_level}`);
  if (reward.reward_stats)
    rewards.push(`+${reward.reward_stats} to each combat stat (up to rank caps)`);
  const questReward = collapseRewards(
    rewardPayloads(reward, ObjectiveReward.parse(reward)),
  );
  const addCount = (count: number, name: string) => {
    if (count) rewards.push(`${count} ${name}${count === 1 ? "" : "s"}`);
  };
  if (options?.countItemUnits) {
    const { guaranteed, possible } = countRewardUnits(questReward.reward_items);
    addCount(guaranteed, "item");
    if (possible)
      rewards.push(
        `chance of up to ${possible} ${guaranteed ? "extra " : ""}item${possible === 1 ? "" : "s"}`,
      );
  } else
    addCount(
      questReward.reward_items.filter(({ ids }) => ids.length > 0).length,
      "item",
    );
  addCount(questReward.reward_jutsus.length, "jutsu");
  addCount(questReward.reward_titles.length, "title");
  addCount(questReward.reward_badges.length, "badge");
  if (questReward.reward_rank && questReward.reward_rank !== "NONE") {
    rewards.push(`rank of ${questReward.reward_rank.toLowerCase()}`);
  }
  if (questReward.reward_village_membership !== "NONE") {
    rewards.push(
      `village membership of ${capitalizeFirstLetter(questReward.reward_village_membership)}`,
    );
  }
  addCount(questReward.reward_bloodlines.length, "bloodline");
  addCount(questReward.reward_sage_modes.length, "sage mode");
  if (questReward.reward_money) {
    rewards.push(`${questReward.reward_money} ryo`);
  }
  if (questReward.reward_seichi_silver) {
    rewards.push(`${questReward.reward_seichi_silver} seichi silver`);
  }
  if (questReward.reward_clanpoints) {
    rewards.push(
      `${questReward.reward_clanpoints} clan points${options?.showRequirements ? " (clan members only)" : ""}`,
    );
  }
  if (questReward.reward_anbupoints) {
    rewards.push(
      `${questReward.reward_anbupoints} anbu points${options?.showRequirements ? " (ANBU members only)" : ""}`,
    );
  }
  if (questReward.reward_exp) {
    rewards.push(`${questReward.reward_exp} exp`);
  }
  if (questReward.reward_pet_experience) {
    rewards.push(
      `${questReward.reward_pet_experience} pet experience${options?.showRequirements ? " (battle-ready companions only)" : ""}`,
    );
  }
  if (questReward.reward_tokens) {
    rewards.push(
      `${questReward.reward_tokens} village tokens${options?.showRequirements ? " (village members only)" : ""}`,
    );
  }
  if (questReward.reward_prestige) {
    rewards.push(`${questReward.reward_prestige} prestige`);
  }
  if (questReward.reward_reputation) {
    rewards.push(`${questReward.reward_reputation} reputation points`);
  }
  if (questReward.reward_skillpoints) {
    rewards.push(`${questReward.reward_skillpoints} skill points`);
  }
  if (questReward.reward_medical_experience) {
    rewards.push(`${questReward.reward_medical_experience} medical experience`);
  }
  if (questReward.reward_hunting_experience) {
    rewards.push(`${questReward.reward_hunting_experience} hunting experience`);
  }
  if (questReward.reward_crafting_experience) {
    rewards.push(`${questReward.reward_crafting_experience} crafting experience`);
  }
  if (questReward.reward_gathering_experience) {
    rewards.push(`${questReward.reward_gathering_experience} gathering experience`);
  }
  rewards.push(...masteryRewardLabels(questReward));
  if (questReward.reward_sage_mastery_experience) {
    rewards.push(`${questReward.reward_sage_mastery_experience} sage mode experience`);
  }
  if (questReward.reward_hunter_items) {
    if (questReward.reward_hunter_items_ids.length > 0) {
      rewards.push(`drop specific hunter materials`);
    } else {
      rewards.push(`drop any hunter materials`);
    }
  }
  if (questReward.reward_gathering_items) {
    if (questReward.reward_gathering_items_ids.length > 0) {
      rewards.push(`drop specific gathering materials`);
    } else {
      rewards.push(`drop any gathering materials`);
    }
  }
  if (questReward.reward_war_damage) {
    rewards.push(`${questReward.reward_war_damage} war damage to enemy`);
  }
  if (questReward.reward_war_healing) {
    rewards.push(`${questReward.reward_war_healing} war health restored`);
  }
  return rewards;
};

/** Describe fixed rewards and distinguish alternative cards, keeping bundles together. */
export function getRewardOptions(reward: QuestRewardType, picks?: number) {
  if (!picks)
    return getRewardArray(reward, { showRequirements: true, countItemUnits: true });
  // Each package is one alternative. Keep its contents together until selection.
  const cards = buildRewardChoiceCards({
    ...reward,
    reward_items: reward.reward_items?.filter((item) => (item.number ?? 100) > 0),
  });
  if (!cards.length) return getRewardArray(reward, { showRequirements: true });
  const items = cards.filter((card) => card.field === "reward_items").length;
  const packs = cards.filter((card) => card.field === "reward_package").length;
  const alternatives = rewardFromChoiceCards(
    cards.filter(
      (card) => card.field !== "reward_items" && card.field !== "reward_package",
    ),
  );
  return [
    ...getRewardArray(getFixedChoiceRewards(reward), { showRequirements: true }),
    formatRewardChoicePreview(picks, reward),
    ...getRewardArray(alternatives, { showRequirements: true }).map(
      (label) => `Option · ${label}`,
    ),
    ...(items ? [`${items} item option${items === 1 ? "" : "s"}`] : []),
    ...(packs ? [`${packs} bundle option${packs === 1 ? "" : "s"}`] : []),
  ];
}

/**
 * The reward row shown on a quest card: the completion reward when it grants anything,
 * otherwise the rewards earned along its objectives, or undefined when neither grants any.
 */
export const getQuestRewardSummary = (
  content: Pick<QuestContentType, "rewardMode" | "rewardPickCount"> & {
    reward?: QuestRewardType;
    objectives?: AllObjectivesType[];
  },
): { label: string; rewards: string[] } | undefined => {
  const choice = isRewardChoiceQuest(content);
  const rewards =
    content.reward && choice
      ? getRewardOptions(content.reward, getRewardPickCount(content))
      : getRewardArray(content.reward, { showRequirements: true });
  if (rewards.length > 0) return { label: choice ? "Rewards" : "Reward", rewards };
  const objectiveRewards = (content.objectives ?? []).flatMap((objective) =>
    getRewardArray(objective, { showRequirements: true }),
  );
  if (objectiveRewards.length > 0) {
    return { label: "Objective rewards", rewards: objectiveRewards };
  }
  return undefined;
};

/**
 * Preview direct and packaged rewards while keeping invalid editor drafts recoverable.
 * Fields left out take their defaults.
 * @returns A comma-separated summary, an invalid-draft message, or null for empty rewards.
 */
export const getRewardPreview = (
  reward?: Partial<QuestRewardType> | null,
): string | null => {
  if (!reward) return null;
  const parsed = QuestReward.safeParse(reward);
  if (!parsed.success) return "Correct the invalid reward values before saving";
  const rewardsList = getRewardArray(parsed.data);
  return rewardsList.length > 0 ? rewardsList.join(", ") : null;
};
