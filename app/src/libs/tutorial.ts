import {
  BLACKSTEEL_COURIER_AI_ID,
  BLACKSTEEL_PROCTOR_AI_ID,
  MAP_WAKE_ISLAND_SECTOR,
  TUTORIAL_ARENA_DUMMY_ID,
  TUTORIAL_GENIN_EXAM_QUEST_ID,
  TUTORIAL_JUTSU_ID,
  TUTORIAL_STARTER_QUEST_ID,
} from "@/drizzle/constants";
import type { Quest, UserData, UserQuest } from "@/drizzle/schema";
import type { ReturnedUserState } from "@/libs/combat/types";
import {
  canRetryQuestBattle,
  getActiveObjective,
  getQuestClaim,
  hasUnclaimedPredecessorReward,
  isQuestObjectiveAvailable,
} from "@/libs/objectives";
import { WORLD_LANDMARKS } from "@/libs/sector-map/landmarks";
import { isTutorialActive } from "@/libs/tutorialStatus";
import type { QuestTrackerType } from "@/validators/objectives";

/** Vertical room reserved for the tutorial's hand beside a highlighted control, in CSS pixels. */
export const TUTORIAL_MAP_POINTER_CLEARANCE_PX = 64;

/**
 * Game actions a tutorial step can wait for. Pages report the action through
 * `completeTutorialAction`, and the step whose `advanceOn` matches moves on, so
 * no page has to know which step it belongs to.
 */
export const TutorialTriggers = [
  "questDialog",
  "questReward",
  "questObjective",
  "sectorWalk",
  "arenaStart",
  "assignStats",
  "levelUp",
  "trainStats",
  "trainJutsu",
  "buyItem",
  "buyRamen",
  "travelArrive",
  "petAdopt",
  "queueEnergy",
  "claimStreak",
  "combatAction",
] as const;
export type TutorialTrigger = (typeof TutorialTriggers)[number];

/** A travel lesson can locate a dialog that has no authored destination of its own. */
export const tutorialTravelDestination = (
  step?: {
    advanceOn?: TutorialTrigger;
    relatedValue?: number | string;
    objectiveId?: TutorialObjectiveRef;
  } | null,
) =>
  step?.advanceOn === "travelArrive" &&
  typeof step.relatedValue === "number" &&
  step.objectiveId
    ? {
        questId: TUTORIAL_STARTER_QUEST_ID,
        objectiveIds: toObjectiveIds(step.objectiveId),
        sector: step.relatedValue,
      }
    : null;

/** In the live world, teach at the next playable action. Keep the saved indices
 * stable for returning players and for the Management layout's guided tour. */
export const playableLesson = (
  steps: readonly {
    showNextButton?: boolean;
    advanceOn?: TutorialTrigger;
    managementOnly?: boolean;
  }[],
  index: number,
) => {
  while (
    steps[index + 1] &&
    (steps[index]?.managementOnly ||
      (steps[index]?.showNextButton && !steps[index]?.advanceOn))
  )
    index++;
  return index;
};

/** Step that has the player take their first steps on the sector map, over to Lemu. */
export const TUTORIAL_ARRIVAL_STEP_ID = "arrival-welcome";

/** Step that plays the ambush at Horizon on the sector map. */
export const TUTORIAL_AMBUSH_STEP_ID = "arrival-ambush";

/** Step that shows the Energy queue the player just filled. */
export const TUTORIAL_QUEUE_CHECK_STEP_ID = "tools-queue-check";

/** Step where the player picks their village on the full-page chooser. */
export const TUTORIAL_VILLAGE_CHOICE_STEP_ID = "exam-choose";

/**
 * Steps from the proctor's fight to the village choice. The villages to choose from load
 * during them, so the chooser opens with every village in place.
 */
export const TUTORIAL_VILLAGE_CHOICE_LEAD_STEP_IDS: ReadonlySet<string> = new Set([
  "exam-proctor",
  "exam-proctor-retry",
  "exam-tour",
  TUTORIAL_VILLAGE_CHOICE_STEP_ID,
]);

/** Step that asks the player to learn Sonic Slash at the training grounds. */
export const TUTORIAL_JUTSU_PICK_STEP_ID = "tools-train-jutsu";

/** Step that asks the player to buy the starter shuriken. */
export const TUTORIAL_ITEM_BUY_STEP_ID = "tools-buy-shuriken";

/** Step that sends the player across the globe to the pup's sector. */
export const TUTORIAL_CAPTURE_TRAVEL_STEP_ID = "mission-travel-to-pup";

/** After arriving in the ridge sector, the player approaches the marked pup. */
export const TUTORIAL_CAPTURE_STEP_ID = "mission-find-pup";

/** Step that sends the player to Wake Island to return the pup. */
export const TUTORIAL_WAKE_TRAVEL_STEP_ID = "bond-travel-wake";

/** The hex a guided combat turn marks on the battlefield for the player to tap. */
export const TUTORIAL_COMBAT_TILE_ID = "tutorial-combat-tile";

/** The hex on the sector map around the viewer's quest objective marker. */
export const TUTORIAL_OBJECTIVE_MARKER_ID = "tutorial-objective-marker";

/** A mission's map button can guide the player even when its destination is out of view. */
export const missionRouteTargetId = (questId: string) =>
  `tutorial-mission-route-${questId}`;

/**
 * The pup's sector. Mirrors the `defeat_opponents` objective of the live
 * "Getting Started" quest; the sector lives in quest content, so it is not
 * derivable here and must be re-checked if that objective moves.
 */
export const TUTORIAL_CAPTURE_SECTOR = 227;

/** Wake Island, home of the Bondkeeper Sanctuary and the Genin exam. */
export const TUTORIAL_WAKE_SECTOR = MAP_WAKE_ISLAND_SECTOR;

const horizon = WORLD_LANDMARKS.find((landmark) => landmark.name === "Horizon");
if (!horizon) throw new Error("WORLD_LANDMARKS must include Horizon");
/** Horizon's world sector. */
export const TUTORIAL_HOME_SECTOR = horizon.sector;

/**
 * Objectives of the "Getting Started" quest, in the order its chain visits
 * them. Tutorial steps name the objective they work towards, and this order
 * tells which objectives a player has already passed (including ones an older
 * version of the chain let them skip).
 */
export const STARTER_QUEST_OBJECTIVES = {
  stand: "eHayd",
  double: "tDubl",
  accept: "tAccp",
  jutsu: "tJtsu",
  arena: "tDumy",
  brief: "tBrf1",
  pup: "_nY7o",
  sanctuary: "tSnct",
  debrief: "tuQde",
  genin: "tGnin",
  win: "fsyYJ",
} as const;
export type StarterQuestObjectiveId =
  (typeof STARTER_QUEST_OBJECTIVES)[keyof typeof STARTER_QUEST_OBJECTIVES];
const STARTER_QUEST_ORDER: readonly string[] = Object.values(STARTER_QUEST_OBJECTIVES);

/** The collar names an island, even when the dialog inherited the ridge's coordinates. */
export const getPupHandover = (quest: Quest, tracker?: QuestTrackerType) => {
  const { sanctuary } = STARTER_QUEST_OBJECTIVES;
  if (
    quest.id !== TUTORIAL_STARTER_QUEST_ID ||
    !tracker ||
    getActiveObjective(quest, tracker)?.id !== sanctuary
  )
    return;
  return {
    questId: quest.id,
    objectiveIds: [sanctuary],
    sector: TUTORIAL_WAKE_SECTOR,
    awaitingClaim: hasUnclaimedPredecessorReward(quest, tracker, sanctuary),
  };
};

/** Only the handover requires Wake. A player already debriefing can answer anywhere. */
export const pupHandoverBlockMessage = (
  quest: Quest,
  tracker: QuestTrackerType | undefined,
  sector: number,
) => {
  const handover = getPupHandover(quest, tracker);
  if (handover?.awaitingClaim) return "Claim your rescue reward first.";
  if (handover && sector !== handover.sector)
    return "Travel to Wake Island to hand over the pup.";
};

type TrialsUser = Pick<
  UserData,
  "userId" | "sector" | "status" | "tutorialOn" | "tutorialStep" | "questData"
> & { userQuests: UserQuest[] };
type Marker = { x: number; y: number };
type TrialsMapScene = {
  key: string;
  id: string;
  ridge?: Marker;
  examMarker?: Marker;
  report?: { id: string; marker: Marker };
};

/** Live starter meetings. While guidance runs only the current lesson can stage one. */
export const getTrialsMapScene = (
  user: TrialsUser,
  sector: number,
  lessonId?: string,
): TrialsMapScene | undefined => {
  if (user.status !== "AWAKE" || user.sector !== sector) return;
  const guided = isTutorialActive(user);
  const exam = getExamScene(user, guided, lessonId);
  if (exam || (sector !== TUTORIAL_HOME_SECTOR && sector !== TUTORIAL_CAPTURE_SECTOR))
    return exam;
  if (
    guided &&
    lessonId !== TUTORIAL_CAPTURE_STEP_ID &&
    lessonId !== TUTORIAL_AMBUSH_STEP_ID
  )
    return;
  const attempt = user.userQuests.find(
    (entry) =>
      entry.questId === TUTORIAL_STARTER_QUEST_ID && !entry.completed && !entry.endAt,
  );
  const tracker = user.questData?.find(
    (entry) => entry.id === TUTORIAL_STARTER_QUEST_ID,
  );
  if (!attempt?.quest || !tracker) return;
  const key = `${user.userId}:${attempt.id}:${tracker.startAt}:${sector}`;
  if (
    !guided &&
    sector === TUTORIAL_CAPTURE_SECTOR &&
    getQuestClaim(attempt.quest, tracker, STARTER_QUEST_OBJECTIVES.pup)?.isReady
  )
    return { key, id: "mission-claim-pup" };
  const objective = getActiveObjective(attempt.quest, tracker);
  const goal = tracker.goals.find((entry) => entry.id === objective?.id);
  if (!objective || !goal || goal.done) return;
  if (sector === TUTORIAL_HOME_SECTOR) {
    if (
      objective.id === STARTER_QUEST_OBJECTIVES.stand &&
      (!guided || lessonId === TUTORIAL_AMBUSH_STEP_ID)
    )
      return { key, id: TUTORIAL_AMBUSH_STEP_ID };
    if (
      !guided &&
      objective.id === STARTER_QUEST_OBJECTIVES.double &&
      canRetryQuestBattle(goal)
    )
      return { key, id: "combat-rematch" };
  }
  if (
    sector === TUTORIAL_CAPTURE_SECTOR &&
    objective.id === STARTER_QUEST_OBJECTIVES.pup &&
    (!guided || lessonId === TUTORIAL_CAPTURE_STEP_ID) &&
    (goal.sector ?? objective.sector) === sector
  ) {
    const x = goal.longitude ?? objective.longitude;
    const y = goal.latitude ?? objective.latitude;
    if (x !== undefined && y !== undefined)
      return { key, id: TUTORIAL_CAPTURE_STEP_ID, ridge: { x, y } };
  }
};

/**
 * Objectives of the "Road to Genin" quest that the exam chapter walks through.
 * The village choice branches five ways, so joining and reporting home are
 * groups: whichever village the player picked, its objective stands for the step.
 */
export const GENIN_QUEST_OBJECTIVES = {
  level: "lG3__",
  exam: "mKVnH",
  tour: "tFTYj",
  proctor: "tProc",
  choose: "mgzw_",
  join: ["x1IVl", "WmDyh", "xAiqy", "8Eksk", "VAYLT"],
  report: ["pBq1F", "k3Joa", "lhFP_", "dHuAY", "IhGF0"],
  win: "_l-eW",
} as const;
const GENIN_QUEST_IDS: ReadonlySet<string> = new Set(
  Object.values(GENIN_QUEST_OBJECTIVES).flat(),
);

/** Only the first fight requires Wake. A loss can send the student home to recover. */
const getExamScene = (
  user: TrialsUser,
  guided: boolean,
  lessonId?: string,
): TrialsMapScene | undefined => {
  if (guided && !lessonId?.startsWith("exam-")) return;
  const attempt = user.userQuests.find(
    (entry) =>
      entry.questId === TUTORIAL_GENIN_EXAM_QUEST_ID &&
      !entry.completed &&
      !entry.endAt,
  );
  if (!attempt?.quest) return;
  const tracker = user.questData?.find((entry) => entry.id === attempt.questId);
  if (!tracker || tracker.failed) return;
  const { quest } = attempt;
  const ids = GENIN_QUEST_OBJECTIVES;
  const key = [user.userId, attempt.id, tracker.startAt, user.sector, guided].join(":");
  const scene = (id: string, extra?: Partial<TrialsMapScene>) =>
    !guided || lessonId === id ? { key, id, ...extra } : undefined;
  const active = getActiveObjective(quest, tracker);
  const goal = tracker.goals.find((entry) => entry.id === active?.id);
  if (active && goal && !goal.done) {
    if (
      active.id === ids.exam &&
      active.task === "move_to_location" &&
      user.sector === TUTORIAL_WAKE_SECTOR
    ) {
      const x = goal.longitude ?? active.longitude;
      const y = goal.latitude ?? active.latitude;
      if (
        (goal.sector ?? active.sector) === user.sector &&
        x !== undefined &&
        y !== undefined
      )
        return scene("exam-walk", { examMarker: { x, y } });
    }
    if (active.id === ids.proctor && canRetryQuestBattle(goal))
      return scene("exam-proctor-retry");
    if (active.task === "dialog" && !active.overworldPlacementId) {
      if (active.id === ids.tour) return scene("exam-tour");
      if (active.id === ids.choose) return scene(TUTORIAL_VILLAGE_CHOICE_STEP_ID);
      if (ids.join.some((id) => id === active.id)) return scene("exam-joined");
    }
  }

  // Arrival completes both the selected report and the win. Other branches may
  // have coordinates too, so require a reached edge into the terminal objective.
  const ready = !active && getQuestClaim(quest, tracker, ids.win)?.isReady;
  if (!ready && !ids.report.some((id) => id === active?.id)) return;
  const report = ready
    ? quest.content.objectives.find(
        (objective, index) =>
          ids.report.some((id) => id === objective.id) &&
          tracker.goals.some(
            (entry) =>
              entry.id === objective.id &&
              entry.done &&
              entry.selectedNextObjectiveId === ids.win,
          ) &&
          isQuestObjectiveAvailable(quest, tracker, index),
      )
    : active;
  if (report?.task !== "move_to_location") return;
  const destination = tracker.goals.find((entry) => entry.id === report.id);
  if (!destination || (destination.sector ?? report.sector) !== user.sector) return;
  const x = destination.longitude ?? report.longitude;
  const y = destination.latitude ?? report.latitude;
  if (x === undefined || y === undefined) return;
  return scene(ready ? "exam-claim" : "exam-report", {
    key: `${key}:${report.id}`,
    report: { id: report.id, marker: { x, y } },
  });
};

/** A step's objective: one id, or a group where any one of them counts. */
export type TutorialObjectiveRef = string | readonly string[];
/** The objective ids a step refers to, whether one id or a group. */
export const toObjectiveIds = (ref: TutorialObjectiveRef): readonly string[] =>
  typeof ref === "string" ? [ref] : ref;

/**
 * Objectives a lesson's conversation on the sector map presents: its speaker's bubble
 * stands for them, so the map draws no marker of its own for them.
 */
export const getMapConversationObjectiveIds = (
  step:
    | { mapScene?: { offers: string }; objectiveId?: TutorialObjectiveRef }
    | undefined,
): readonly string[] =>
  step?.mapScene?.offers === "answer" && step.objectiveId
    ? toObjectiveIds(step.objectiveId)
    : [];

/**
 * Page of a practice step the player carries out wherever they choose: the lesson shows on
 * every page and neither leads to nor holds the player on one.
 */
export const TUTORIAL_ANY_PAGE = "*";

/** Pathname of a tutorial step, without the hash or query used to pick a tab. */
export const getTutorialStepPath = (page?: string | null) =>
  page?.split(/[#?]/)[0] ?? "";

/**
 * True when the player is on the page the current tutorial step expects.
 * Exact path match only — `/profile/experience` must not match `/profile`.
 */
export const isTutorialPageMatch = (stepPage: string | undefined, pathname: string) => {
  if (stepPage === TUTORIAL_ANY_PAGE) return true;
  const stepPath = getTutorialStepPath(stepPage);
  return stepPath !== "" && stepPath === pathname;
};

/**
 * Where a guided fight leaves the player: the hospital when healing is needed, or the
 * profile when the next lesson waits there so its reward is within reach. Other fights
 * return where they began, from where the next lesson shows the way.
 * Undefined for a player the tutorial no longer guides.
 */
export const getTutorialBattleReturnPage = (
  user: { tutorialOn?: boolean | null; tutorialStep?: number | null; status?: string },
  battleType: string | undefined,
  nextLessonPage?: string,
) => {
  if (!isTutorialActive(user)) return undefined;
  if (user.status === "HOSPITALIZED") return "/hospital";
  if (getTutorialStepPath(nextLessonPage) === "/profile") return "/profile";
  return battleType === "QUEST" ? "/travel" : "/battlearena";
};

/**
 * Page of the lesson that follows a fight: the outcome's step when the saved step still
 * teaches the fight (its progress write can lag the result), else the saved step.
 */
export const getTutorialNextLessonPage = (
  steps: readonly {
    id: string;
    page: string;
    onCombatWin?: string;
    onCombatLoss?: string;
  }[],
  tutorialStep: number | null | undefined,
  outcome: string | undefined,
) => {
  const step = steps[tutorialStep ?? 0];
  if (!step) return undefined;
  const nextId = outcome === "Won" ? step.onCombatWin : step.onCombatLoss;
  return (steps.find((candidate) => candidate.id === nextId) ?? step).page;
};

/** The reward claim a guided fight's result screen offers, which its lesson points at. */
export const TUTORIAL_FIGHT_CLAIM_ID = "tutorial-fight-claim";

/**
 * The reward a won guided fight leaves ready on its result screen: the lesson's, when the
 * fight moved the tutorial on to a lesson that claims a quest reward and whose words after
 * the fight offer that claim there (`afterFight.claimAction`). Undefined once it is
 * claimed, or while the quest does not yet show it ready.
 */
export const getTutorialFightClaim = (
  step:
    | {
        advanceOn?: TutorialTrigger;
        objectiveId?: TutorialObjectiveRef;
        relatedValue?: number | string;
        afterFight?: { claimAction?: string };
      }
    | null
    | undefined,
  user:
    | {
        userQuests?:
          | {
              questId: string;
              endAt?: Date | string | null;
              quest: Pick<Quest, "content" | "consecutiveObjectives">;
            }[]
          | null;
        questData?: QuestTrackerType[] | null;
      }
    | null
    | undefined,
) => {
  if (
    !step?.afterFight?.claimAction ||
    step.advanceOn !== "questReward" ||
    !step.objectiveId ||
    typeof step.relatedValue !== "string"
  )
    return undefined;
  const userQuest = user?.userQuests?.find(
    (entry) => entry.questId === step.relatedValue && !entry.endAt,
  );
  const tracker = user?.questData?.find((entry) => entry.id === step.relatedValue);
  if (!userQuest || !tracker) return undefined;
  const claim = getQuestClaim(
    userQuest.quest,
    tracker,
    toObjectiveIds(step.objectiveId)[0],
  );
  return claim?.isReady
    ? { questId: userQuest.questId, label: claim.label }
    : undefined;
};

type PublicBattle = {
  battleType: string;
  usersState: readonly Pick<ReturnedUserState, "isAi" | "controllerId">[];
};

// Battle results omit the private quest source. Identify the opponent by its public controller.
const wonQuestFight = (battle: PublicBattle, opponent: string, outcome?: string) =>
  outcome === "Won" &&
  battle.battleType === "QUEST" &&
  battle.usersState.some((user) => user.isAi && user.controllerId === opponent);

/** Only defeating the courier leaves the starter reward with Lemu on the ridge. */
export const isTrialsRescue = (battle: PublicBattle, outcome?: string) =>
  wonQuestFight(battle, BLACKSTEEL_COURIER_AI_ID, outcome);

/** The proctor hands the exam slip back on the map when Road to Genin progresses. */
export const isGeninExamVictory = (
  battle: PublicBattle,
  outcome: string | undefined,
  updatedQuestIds: readonly string[],
) =>
  updatedQuestIds.includes(TUTORIAL_GENIN_EXAM_QUEST_ID) &&
  wonQuestFight(battle, BLACKSTEEL_PROCTOR_AI_ID, outcome);

/**
 * Whether a battle is one the tutorial teaches by hand: the arena dummy, the
 * starter quest's fights and the Genin exam's practical test while the tutorial
 * runs. These always start under manual control, whatever the player's stored
 * auto-combat default says, and the player's turns have no time limit.
 */
export const isTutorialGuidedBattle = (
  user: {
    isAi?: boolean | null;
    tutorialOn?: boolean | null;
    tutorialStep?: number | null;
  },
  battle: { opponentIds?: readonly string[]; questId?: string | null },
) =>
  // AI rows keep the tutorial columns' defaults, so only a human is guided.
  !user.isAi &&
  isTutorialActive(user) &&
  (battle.questId === TUTORIAL_STARTER_QUEST_ID ||
    battle.questId === TUTORIAL_GENIN_EXAM_QUEST_ID ||
    !!battle.opponentIds?.includes(TUTORIAL_ARENA_DUMMY_ID) ||
    !!battle.opponentIds?.includes(BLACKSTEEL_PROCTOR_AI_ID));

export const isTutorialJutsuPickStep = (step?: { id?: string } | null) =>
  step?.id === TUTORIAL_JUTSU_PICK_STEP_ID;

/**
 * Whether the first-jutsu lesson holds this jutsu back: it teaches one technique, and
 * another would take the training slot it needs until that training ended.
 */
export const isJutsuAheadOfLesson = (
  step: { id?: string } | null | undefined,
  jutsuId: string | undefined,
) => isTutorialJutsuPickStep(step) && !!jutsuId && jutsuId !== TUTORIAL_JUTSU_ID;

/**
 * Whether a conversation of the trials' quests waits for the lesson that tells it. While the
 * tutorial runs, each is answered at its lesson; answering ahead from the logbook would finish
 * chapters the player never played.
 */
export const isDialogAheadOfLesson = (input: {
  tutorialActive: boolean;
  questId: string;
  objectiveId: string;
  lessonStep?: {
    advanceOn?: TutorialTrigger;
    objectiveId?: TutorialObjectiveRef;
  } | null;
}) =>
  input.tutorialActive &&
  (input.questId === TUTORIAL_STARTER_QUEST_ID ||
    input.questId === TUTORIAL_GENIN_EXAM_QUEST_ID) &&
  !(
    input.lessonStep?.advanceOn === "questDialog" &&
    input.lessonStep.objectiveId !== undefined &&
    toObjectiveIds(input.lessonStep.objectiveId).includes(input.objectiveId)
  );

export const isTutorialItemBuyStep = (step?: { id?: string } | null) =>
  step?.id === TUTORIAL_ITEM_BUY_STEP_ID;

/** Whether the step is part of the opening scene on Horizon's sector map. */
export const isTutorialArrivalStep = (step?: { id?: string } | null) =>
  step?.id === TUTORIAL_ARRIVAL_STEP_ID || step?.id === TUTORIAL_AMBUSH_STEP_ID;

export const isTutorialCaptureStep = (step?: { id?: string } | null) =>
  step?.id === TUTORIAL_CAPTURE_STEP_ID;

/** Take-quest id from a step like `tutorial-take-quest-<questId>`. */
export const getTutorialTakeQuestId = (step?: { elementIds?: string[] } | null) =>
  step?.elementIds
    ?.find((id) => id.startsWith("tutorial-take-quest-"))
    ?.slice("tutorial-take-quest-".length);

/** Quest the academy picker should open for the current tutorial step. */
export const getTutorialHighlightedQuestId = (
  step?: {
    advanceOn?: TutorialTrigger;
    relatedValue?: string | number;
    elementIds?: string[];
  } | null,
) => {
  const fromButton = getTutorialTakeQuestId(step);
  if (fromButton) return fromButton;
  if (step?.advanceOn === "questDialog" || step?.advanceOn === "questReward") {
    return typeof step.relatedValue === "string" ? step.relatedValue : undefined;
  }
  return undefined;
};

const MIN_HIGHLIGHT_PX = 4;

/** True when a DOM rect is large enough to draw a tutorial highlight. */
export const isUsableHighlightRect = (rect: { width: number; height: number }) =>
  rect.width > MIN_HIGHLIGHT_PX && rect.height > MIN_HIGHLIGHT_PX;

/** What a lesson asks while its target is in a collapsed list, by the id of the list's toggle. */
export const COLLAPSED_TARGET_ACTIONS: Partial<Record<string, string>> = {
  "tutorial-open-notifications": "Open Notifications.",
};

/** Pixels of a highlight that must be on screen for the player to see it. */
const HIGHLIGHT_VISIBLE_PX = 24;

/**
 * Which way the player has to scroll to see a highlight (a box in viewport
 * coordinates), or null while enough of it is on screen.
 */
export const getHighlightScrollDirection = (
  box: { top: number; height: number },
  viewportHeight: number,
): "up" | "down" | null => {
  if (box.top + box.height < HIGHLIGHT_VISIBLE_PX) return "up";
  if (box.top > viewportHeight - HIGHLIGHT_VISIBLE_PX) return "down";
  return null;
};

/** Reposition compact controls and maps that fit above the assistant; leave oversized maps scrollable. */
export const canPositionTutorialHighlight = (
  targetHeight: number,
  viewportHeight: number,
  assistantTop?: number,
) =>
  targetHeight < viewportHeight * 0.55 ||
  targetHeight + 80 < (assistantTop ?? viewportHeight);

/**
 * Fired on `window` when something a tutorial step may point at moves without any
 * DOM, scroll or resize change, such as a marker kept on a turning globe.
 */
export const TUTORIAL_LAYOUT_EVENT = "tutorial-layout-change";

/** Tells the tutorial that a target it may point at has moved. */
export const announceTutorialLayout = () =>
  window.dispatchEvent(new Event(TUTORIAL_LAYOUT_EVENT));

export type TutorialScreenBox = {
  top: number;
  left: number;
  width: number;
  height: number;
};

/** Chapter progress shown in the assistant header. */
export const getTutorialChapterProgress = (
  steps: readonly { chapter: string }[],
  stepIndex: number,
) => {
  const chapter = steps[stepIndex]?.chapter;
  if (!chapter) return undefined;
  const chapterSteps = steps
    .map((step, index) => ({ step, index }))
    .filter(({ step }) => step.chapter === chapter);
  const position = chapterSteps.findIndex(({ index }) => index === stepIndex);
  return { chapter, position: position + 1, total: chapterSteps.length };
};

/**
 * What the lessons from this step to the end teach, in the order they finish: what a player
 * who skips the trials here gives up. A topic counts until the step that closes it is behind.
 */
export const getTutorialTopicsAhead = (
  steps: readonly { teaches?: readonly string[] }[],
  stepIndex: number,
) => steps.slice(stepIndex).flatMap((step) => step.teaches ?? []);

type StarterQuestTutorialUser = {
  rank?: string;
  questData?:
    | {
        id: string;
        goals: {
          id: string;
          done?: boolean;
          collected?: boolean;
          selectedNextObjectiveId?: string;
        }[];
      }[]
    | null;
  userQuests?:
    | {
        questId: string;
        completed?: number | null;
        endAt?: Date | string | null;
      }[]
    | null;
};

/**
 * Where a player stands in the starter quest: finished, or the index (in
 * `STARTER_QUEST_ORDER`) of the objective their chain is currently on. The
 * chain is walked through the tracker's own selected edges rather than the
 * quest content, so a player who started under an older chain is placed by
 * the path they actually took. Undefined while the quest data is still loading.
 */
export const getStarterQuestProgress = (user?: StarterQuestTutorialUser | null) => {
  if (!user?.userQuests) return undefined;
  const active = user.userQuests.find(
    (entry) =>
      entry.questId === TUTORIAL_STARTER_QUEST_ID && !entry.endAt && !entry.completed,
  );
  if (!active)
    return { finished: true as const, activeIndex: STARTER_QUEST_ORDER.length };
  const tracker = user.questData?.find(
    (entry) => entry.id === TUTORIAL_STARTER_QUEST_ID,
  );
  if (!tracker) return undefined;
  let currentId: string | undefined = STARTER_QUEST_ORDER[0];
  const visited = new Set<string>();
  while (currentId && !visited.has(currentId)) {
    visited.add(currentId);
    const goal = tracker.goals.find((entry) => entry.id === currentId);
    if (!goal?.done) break;
    currentId =
      goal.selectedNextObjectiveId ??
      STARTER_QUEST_ORDER[STARTER_QUEST_ORDER.indexOf(currentId) + 1];
  }
  const activeIndex = currentId ? STARTER_QUEST_ORDER.indexOf(currentId) : -1;
  return {
    finished: false as const,
    activeIndex: activeIndex === -1 ? STARTER_QUEST_ORDER.length : activeIndex,
    goals: tracker.goals,
  };
};

/**
 * Whether the starter-quest objective a step works towards is behind the
 * player. Reward steps additionally wait for the reward to be claimed, unless
 * the chain has moved on without it (a bypassed objective has nothing to claim).
 */
export const isStarterObjectiveSatisfied = (
  objectiveId: string,
  progress: NonNullable<ReturnType<typeof getStarterQuestProgress>>,
  requireCollected = false,
) => {
  if (progress.finished) return true;
  const goal = progress.goals.find((entry) => entry.id === objectiveId);
  if (goal?.done) return !requireCollected || !!goal.collected;
  const index = STARTER_QUEST_ORDER.indexOf(objectiveId);
  return index !== -1 && progress.activeIndex > index;
};

/**
 * Whether the Road to Genin objective a step works towards is behind the
 * player. The quest grants the Genin rank, so a player who is no longer a
 * student and no longer has it active has finished it.
 */
export const isGeninObjectiveSatisfied = (
  objectiveId: TutorialObjectiveRef,
  user: StarterQuestTutorialUser,
  requireCollected = false,
) => {
  const isActive = user.userQuests?.some(
    (entry) =>
      entry.questId === TUTORIAL_GENIN_EXAM_QUEST_ID &&
      !entry.endAt &&
      !entry.completed,
  );
  if (!isActive) return !!user.rank && user.rank !== "STUDENT";
  const ids = toObjectiveIds(objectiveId);
  // Winning marks itself done; the step is about claiming the quest, which ends it.
  if (ids.includes(GENIN_QUEST_OBJECTIVES.win)) return false;
  const tracker = user.questData?.find(
    (entry) => entry.id === TUTORIAL_GENIN_EXAM_QUEST_ID,
  );
  return !!tracker?.goals.some(
    (goal) =>
      ids.includes(goal.id) && goal.done && (!requireCollected || goal.collected),
  );
};

/** Whether a step's objective, on the starter quest or the Road to Genin, is behind the player. */
const isObjectiveSatisfied = (
  objectiveId: TutorialObjectiveRef,
  user: StarterQuestTutorialUser,
  starter: ReturnType<typeof getStarterQuestProgress>,
  requireCollected = false,
) =>
  toObjectiveIds(objectiveId).some((id) => GENIN_QUEST_IDS.has(id))
    ? isGeninObjectiveSatisfied(objectiveId, user, requireCollected)
    : !!starter &&
      toObjectiveIds(objectiveId).some((id) =>
        isStarterObjectiveSatisfied(id, starter, requireCollected),
      );

/**
 * Sector of the quest objective a step works towards, on the branch the player chose and
 * at the location their tracker instantiated, or null when the quest's active objective
 * is not one the step names.
 */
export const getTutorialObjectiveSector = (
  step:
    | { objectiveId?: TutorialObjectiveRef; relatedValue?: number | string }
    | null
    | undefined,
  user:
    | {
        userQuests?:
          | { questId: string; endAt?: Date | string | null; quest: Quest }[]
          | null;
        questData?: QuestTrackerType[] | null;
      }
    | null
    | undefined,
) => {
  if (!step?.objectiveId || typeof step.relatedValue !== "string" || !user) return null;
  const entry = user.userQuests?.find(
    (e) => e.questId === step.relatedValue && !e.endAt,
  );
  const tracker = user.questData?.find((t) => t.id === step.relatedValue);
  const active =
    entry && tracker ? getActiveObjective(entry.quest, tracker) : undefined;
  if (!active || !tracker || !toObjectiveIds(step.objectiveId).includes(active.id))
    return null;
  const sector =
    tracker.goals.find((g) => g.id === active.id)?.sector ??
    ("sector" in active ? active.sector : undefined);
  return typeof sector === "number" ? sector : null;
};

/**
 * Where a player stands on a lesson that sends them to a sector: on the way there,
 * already standing in it, or neither (still to set off, or a lesson with no sector).
 * A travel step names its sector; any other step goes where its quest objective is.
 */
export const getTutorialTripPhase = (
  step:
    | {
        advanceOn?: TutorialTrigger;
        objectiveId?: TutorialObjectiveRef;
        relatedValue?: number | string;
      }
    | null
    | undefined,
  user:
    | (Parameters<typeof getTutorialObjectiveSector>[1] & {
        status?: string;
        sector?: number;
      })
    | null
    | undefined,
): "travelling" | "arrived" | undefined => {
  if (!step || !user) return undefined;
  const destination =
    step.advanceOn === "travelArrive" && typeof step.relatedValue === "number"
      ? step.relatedValue
      : getTutorialObjectiveSector(step, user);
  if (destination === null) return undefined;
  if (user.status === "TRAVEL") return "travelling";
  return user.sector === destination ? "arrived" : undefined;
};

/**
 * Whether a running tutorial has nothing left to teach: the player graduated
 * while its panel was out of view, so no step ever saw them do it.
 */
export const hasOutgrownTutorial = (
  user?:
    | (StarterQuestTutorialUser & {
        tutorialOn?: boolean | null;
        tutorialStep?: number | null;
      })
    | null,
) =>
  isTutorialActive(user) &&
  !!user?.userQuests &&
  isGeninObjectiveSatisfied(GENIN_QUEST_OBJECTIVES.win, user);

/**
 * Index of the step a player should be moved to because their quest is
 * already past what the current step asks for, or undefined to stay put.
 *
 * Steps that name an `objectiveId` only make sense while that objective is
 * still ahead: a player who already beat the pup (or finished the quest under
 * an older tutorial) would otherwise be pointed at a marker that no longer
 * exists. The skip runs through every consecutive satisfied step, so it lands
 * on the first lesson that still has something to do.
 *
 * A player still on the opening lessons has done none of them, so the lessons
 * in front of an objective that is behind them are skipped as well: someone who
 * played on with the panel hidden is not sent back to accept the trials and
 * fight the dummy again. Everyone else keeps those lessons, since they can teach
 * something the quest doesn't check.
 */
export const getTutorialCatchUpStepIndex = (
  steps: readonly {
    objectiveId?: TutorialObjectiveRef;
    advanceOn?: TutorialTrigger;
  }[],
  stepIndex: number,
  user?: StarterQuestTutorialUser | null,
) => {
  if (!user?.userQuests) return undefined;
  const starter = getStarterQuestProgress(user);
  const isSatisfied = (objectiveId: TutorialObjectiveRef, requireCollected: boolean) =>
    isObjectiveSatisfied(objectiveId, user, starter, requireCollected);
  const isOnOpeningLessons = !steps
    .slice(0, stepIndex)
    .some((step) => step.objectiveId);
  let index = stepIndex;
  while (index < steps.length) {
    const objectiveId = steps[index]?.objectiveId;
    if (!objectiveId) {
      if (!isOnOpeningLessons) break;
      const next = steps.findIndex(
        (step, position) => position > index && step.objectiveId,
      );
      const nextObjectiveId = steps[next]?.objectiveId;
      if (!nextObjectiveId || !isSatisfied(nextObjectiveId, false)) break;
      index = next;
      continue;
    }
    if (!isSatisfied(objectiveId, steps[index]?.advanceOn === "questReward")) break;
    index += 1;
  }
  return index !== stepIndex ? index : undefined;
};

/**
 * Index of the step a game action shows the player has begun, or undefined to stay put. A
 * player still on the steps in front of it that only wait for Next, such as the
 * introductions to a fight they have already started fighting, goes straight to the step
 * whose `startsOn` names the action, so its guidance applies to what they are doing.
 */
export const getTutorialStartedStepIndex = (
  steps: readonly {
    advanceOn?: TutorialTrigger;
    showNextButton?: boolean;
    startsOn?: TutorialTrigger;
  }[],
  stepIndex: number,
  trigger: TutorialTrigger,
) => {
  for (let index = stepIndex; index < steps.length; index += 1) {
    const step = steps[index];
    if (index > stepIndex && step?.startsOn === trigger) return index;
    if (!step?.showNextButton || step.advanceOn) return undefined;
  }
  return undefined;
};

/**
 * Index of the step a player should be sent back to because the starter quest
 * is still waiting on the objective the current step pays out, or undefined to
 * stay put. The quest cannot go on without that objective, so a claim step
 * reached by skipping it has nothing to offer and must not be skipped as well.
 */
export const getTutorialRewindStepIndex = (
  steps: readonly {
    id: string;
    objectiveId?: TutorialObjectiveRef;
    objectiveStepId?: string;
  }[],
  stepIndex: number,
  user?: StarterQuestTutorialUser | null,
) => {
  const { objectiveId, objectiveStepId } = steps[stepIndex] ?? {};
  if (!objectiveId || !objectiveStepId) return undefined;
  const starter = getStarterQuestProgress(user);
  if (!starter || starter.finished) return undefined;
  const activeId = STARTER_QUEST_ORDER[starter.activeIndex];
  if (!activeId || !toObjectiveIds(objectiveId).includes(activeId)) return undefined;
  const index = steps.findIndex((step) => step.id === objectiveStepId);
  return index === -1 ? undefined : index;
};

/**
 * Step a player should be moved to because the fight the current step teaches
 * is no longer running, or undefined to stay put.
 *
 * The combat lessons live on `/combat` and only move on when the battle page
 * sees the result. A player whose fight ended while they were elsewhere (a
 * closed tab, a timed-out turn) is never sent back to `/combat`, since there is
 * no battle to show, and would sit on a lesson no page can display. They go on
 * to the win step when the objective the fight pays out is already done, and
 * back to the lesson that starts the fight otherwise.
 */
export const getTutorialStrandedBattleStepId = (
  steps: readonly {
    id: string;
    page: string;
    objectiveId?: TutorialObjectiveRef;
    onCombatWin?: string;
    onCombatLoss?: string;
  }[],
  stepIndex: number,
  user:
    | (StarterQuestTutorialUser & { status?: string; battleId?: string | null })
    | null
    | undefined,
  pathname: string,
) => {
  const step = steps[stepIndex];
  if (!step?.onCombatLoss || getTutorialStepPath(step.page) !== "/combat") return;
  // The battle page settles its own outcome, including a fight that just ended.
  if (pathname === "/combat") return;
  if (!user?.status || !user.userQuests) return;
  if (user.status === "BATTLE" && user.battleId) return;
  // The hospital lesson takes over until the player is discharged.
  if (user.status === "HOSPITALIZED") return;
  // The fight's own objective, else the one its win step pays out.
  const objectiveId =
    step.objectiveId ??
    steps.find((candidate) => candidate.id === step.onCombatWin)?.objectiveId;
  const won =
    !!objectiveId &&
    isObjectiveSatisfied(objectiveId, user, getStarterQuestProgress(user));
  return won ? step.onCombatWin : step.onCombatLoss;
};

/** One action a player could take this turn, as the combat lesson sees it. */
export type TutorialCombatOption = {
  id: string;
  name: string;
  type: "basic" | "jutsu" | "item";
  range: number;
  /** Enough action points left and not on cooldown. */
  isUsable: boolean;
  /** Still recharging from its last use, whatever the action points. */
  isRecharging?: boolean;
};

/** What the combat lesson asks the player to do next. */
export type TutorialCombatGuidance =
  | { kind: "wait" }
  | {
      kind: "select";
      actionId: string;
      actionName: string;
      reason: "attack" | "move" | "end";
    }
  | {
      kind: "target";
      actionId: string;
      actionName: string;
      reason: "attack" | "move" | "end";
    };

/**
 * Next instruction of the hands-on combat lesson. Attacks are preferred
 * strongest-first when the enemy is in their range (so a player who learned
 * Sonic Slash or bought shuriken is shown when to use them), otherwise the
 * player is walked closer, and when nothing else is affordable they end their
 * turn. Once the right action is selected the instruction moves to the field.
 */
export const getTutorialCombatGuidance = (info: {
  isPlayersTurn: boolean;
  distanceToEnemy: number | null;
  selectedActionId?: string;
  options: readonly TutorialCombatOption[];
}): TutorialCombatGuidance => {
  const { isPlayersTurn, distanceToEnemy, selectedActionId, options } = info;
  if (!isPlayersTurn || distanceToEnemy === null) return { kind: "wait" };
  const byId = (id: string) => options.find((option) => option.id === id);
  const attacks = options
    .filter((option) => option.id !== "move" && option.id !== "wait")
    .filter((option) => option.id !== "meditate")
    .filter((option) => option.isUsable && option.range >= distanceToEnemy)
    .sort((a, b) => typeRank(a.type) - typeRank(b.type));
  const selected = selectedActionId ? byId(selectedActionId) : undefined;
  const choose = (
    option: TutorialCombatOption,
    reason: "attack" | "move" | "end",
  ): TutorialCombatGuidance =>
    reason !== "end" && selected?.id === option.id
      ? { kind: "target", actionId: option.id, actionName: option.name, reason }
      : { kind: "select", actionId: option.id, actionName: option.name, reason };
  // Respect a usable attack the player picked themselves, if it reaches.
  if (selected && attacks.some((option) => option.id === selected.id)) {
    return choose(selected, "attack");
  }
  const attack = attacks[0];
  if (attack) return choose(attack, "attack");
  const move = byId("move");
  if (distanceToEnemy > 1 && move?.isUsable) return choose(move, "move");
  const end = byId("wait");
  if (end) return choose(end, "end");
  return { kind: "wait" };
};

/**
 * Whether the player has done more this round than walk: any action but Move used in it
 * counts. A fight that points out only its first strike instructs until then.
 */
export const hasStruckThisRound = (
  actions: readonly { id: string; lastUsedRound?: number }[],
  round: number,
) => actions.some((action) => action.id !== "move" && action.lastUsedRound === round);

/** How the combat lesson coaches a player who already played one turn under instruction. */
export type TutorialCombatCoaching =
  | { kind: "wait" }
  | {
      kind: "coach";
      situation:
        | "choose"
        | "outOfReach"
        | "unavailable"
        | "target"
        | "move"
        | "end"
        | "endEarly"
        | "spent";
      distanceToEnemy: number;
      actionPoints: number;
      /** The selected action, for the situations about it. */
      actionName?: string;
      actionRange?: number;
      /** Usable attacks that reach the opponent from where the player stands. */
      inReach: string[];
    };

/**
 * The combat lesson after its first, fully instructed turn: the player chooses every
 * action, and the lesson only describes the situation and explains a choice that cannot
 * work (out of range, too few Action Points, still recharging).
 */
export const getTutorialCombatCoaching = (info: {
  isPlayersTurn: boolean;
  distanceToEnemy: number | null;
  actionPoints: number;
  selectedActionId?: string;
  options: readonly TutorialCombatOption[];
}): TutorialCombatCoaching => {
  const { isPlayersTurn, distanceToEnemy, actionPoints, selectedActionId, options } =
    info;
  if (!isPlayersTurn || distanceToEnemy === null) return { kind: "wait" };
  const attacks = options.filter((option) => !NON_ATTACK_IDS.includes(option.id));
  const inReach = attacks
    .filter((option) => option.isUsable && option.range >= distanceToEnemy)
    .sort((a, b) => typeRank(a.type) - typeRank(b.type))
    .map((option) => option.name);
  const base = { kind: "coach" as const, distanceToEnemy, actionPoints, inReach };
  const canStillAct = options.some(
    (option) => option.isUsable && option.id !== "wait" && option.id !== "meditate",
  );
  const selected = options.find((option) => option.id === selectedActionId);
  if (selected) {
    const about = { actionName: selected.name, actionRange: selected.range };
    // End Turn stays selected into the next turn, so it is no sign the player is done.
    if (selected.id === "wait") {
      return { ...base, ...about, situation: canStillAct ? "endEarly" : "end" };
    }
    if (!selected.isUsable) return { ...base, ...about, situation: "unavailable" };
    if (selected.id === "move") return { ...base, ...about, situation: "move" };
    if (selected.range < distanceToEnemy) {
      return { ...base, ...about, situation: "outOfReach" };
    }
    return { ...base, ...about, situation: "target" };
  }
  return { ...base, situation: canStillAct ? "choose" : "spent" };
};

/** A press on one of a guided fight's controls. */
export type TutorialFightPress =
  | { kind: "action"; actionId: string }
  | { kind: "actionPoints" }
  | { kind: "field" };

/** What a guided fight's lesson points at: one action, or a tile on the field. */
export type TutorialFightPointer =
  | { kind: "action"; actionId: string }
  | { kind: "tile" };

/**
 * What Lemu says when the player presses a control of a guided fight that does not do what
 * the lesson asks: a dimmed or unavailable action, the Action Point bar, or the field before
 * the action the lesson points at is selected. It says why; the lesson's call to action
 * beside it says what to do instead. An attack that cannot reach the opponent from where the
 * player stands, pressed or held while the field is tapped, is answered with its reach and
 * the opponent's distance; a lesson that shows the fight before its guided turn (`isIntro`)
 * answers only a field tap with such an attack, and adds that the player has to move closer.
 * Undefined for the control the lesson asks for, for End Turn (which ends the turn, and the
 * lesson moves on with it), for an attack the lesson accepts or an action chosen freely on a
 * coached turn, and for a field tap on the opponent's turn, which inspects a fighter.
 */
export const getTutorialFightNudge = (info: {
  press: TutorialFightPress;
  pointsAt?: TutorialFightPointer;
  isPlayersTurn: boolean;
  distanceToEnemy: number | null;
  options: readonly TutorialCombatOption[];
  /** The action the player holds. */
  selectedActionId?: string;
  isIntro?: boolean;
}): string | undefined => {
  const { press, pointsAt, isPlayersTurn, distanceToEnemy, options } = info;
  const beyondReach = (id: string | undefined) => {
    const option = options.find((each) => each.id === id);
    return option?.isUsable &&
      !NON_ATTACK_IDS.includes(option.id) &&
      option.range > 0 &&
      distanceToEnemy !== null &&
      option.range < distanceToEnemy
      ? `${option.name} reaches ${tilesAway(option.range)}, but your opponent is ${tilesAway(distanceToEnemy)} away.`
      : undefined;
  };
  if (info.isIntro) {
    const reach =
      isPlayersTurn && press.kind === "field"
        ? beyondReach(info.selectedActionId)
        : undefined;
    return reach && `${reach} Move closer first.`;
  }
  if (!isPlayersTurn) {
    return press.kind === "field"
      ? undefined
      : "Your opponent is acting: wait for your turn.";
  }
  if (press.kind === "actionPoints") return "That bar only counts your Action Points.";
  if (press.kind === "field") {
    // A coached turn already explains an attack held out of reach.
    if (!pointsAt) return undefined;
    return (
      beyondReach(info.selectedActionId) ??
      (pointsAt.kind === "action" ? "Not the field yet." : undefined)
    );
  }
  if (pointsAt?.kind === "action" && press.actionId === pointsAt.actionId) return;
  const option = options.find((each) => each.id === press.actionId);
  if (!option) return;
  if (!option.isUsable) {
    return option.isRecharging
      ? `${option.name} is still recharging.`
      : `${option.name} needs more Action Points than you have left.`;
  }
  if (option.id === "wait" || !pointsAt) return;
  // The lesson accepts any usable attack in reach, even when it highlights another one.
  const guidance = getTutorialCombatGuidance({
    isPlayersTurn,
    distanceToEnemy,
    selectedActionId: option.id,
    options,
  });
  if (guidance.kind === "target") return;
  return beyondReach(option.id) ?? `Not ${option.name} yet.`;
};

/** A distance on the battlefield, in words. */
const tilesAway = (count: number) => `${count} ${count === 1 ? "tile" : "tiles"}`;

/** Actions that are not attacks: they reach no opponent. */
const NON_ATTACK_IDS = ["move", "wait", "meditate"];

/** Jutsu first, then thrown tools, then the basic attack. */
const typeRank = (type: TutorialCombatOption["type"]) =>
  type === "jutsu" ? 0 : type === "item" ? 1 : 2;
