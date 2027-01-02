import { MapPin } from "lucide-react";
import {
  BASIC_MOVE_AP_COST,
  EXPRESS_TRIALS_SHURIKEN,
  GENIN_EXAM_LEVEL,
  TUTORIAL_GENIN_EXAM_QUEST_ID,
  TUTORIAL_ITEM_ID,
  TUTORIAL_JUTSU_ID,
  TUTORIAL_STARTER_QUEST_ID,
} from "@/drizzle/constants";
import type { GuidedLessonMark } from "@/layout/tutorial/guidedLesson";
import type { StoryRole } from "@/libs/storyScene";
import {
  GENIN_QUEST_OBJECTIVES,
  STARTER_QUEST_OBJECTIVES,
  TUTORIAL_ANY_PAGE,
  TUTORIAL_CAPTURE_SECTOR,
  TUTORIAL_JUTSU_PICK_STEP_ID,
  TUTORIAL_OBJECTIVE_MARKER_ID,
  TUTORIAL_WAKE_SECTOR,
  type TutorialObjectiveRef,
  type TutorialTrigger,
} from "@/libs/tutorial";
import { isTutorialActive } from "@/libs/tutorialStatus";
import { nodeText } from "@/utils/nodeText";

export const TUTORIAL_CHAPTERS = [
  { id: "arrival", title: "A Violet Flash" },
  { id: "academy", title: "Academy Trials" },
  { id: "tools", title: "Tools of the Trade" },
  { id: "mission", title: "The Missing Pup" },
  { id: "bond", title: "Bondkeepers" },
  { id: "genin", title: "Graduation" },
  { id: "exam", title: "The Genin Exam" },
] as const;
export type TutorialChapterId = (typeof TUTORIAL_CHAPTERS)[number]["id"];

export interface TutorialStepConfig {
  id: string;
  chapter: TutorialChapterId;
  title: string;
  /**
   * Topics whose lessons end with this step. The skip warning lists them until the player
   * has passed it.
   */
  teaches?: readonly string[];
  /** What Lemu says: the story beat and why this step matters. */
  description: string | React.ReactNode;
  /** The one thing to do now, shown as the step's call to action. */
  action?: string;
  /** Elements to highlight, most specific first; the first one on screen wins. */
  elementIds?: string[];
  /**
   * The call to action while one of the elements is the highlighted one, for a control
   * pressed on the way to the step's target, such as the tab that holds it.
   */
  elementActions?: Partial<Record<string, string>>;
  /** Only these targets have the context for the full explanation. Other controls use their own prompts. */
  explainAt?: readonly string[];
  /** A control may need more specific words than the lesson description. */
  worldGuidance?: Partial<Record<string, string>>;
  /** The words while one of the elements is the highlighted one, for a control that needs its own. */
  elementDescriptions?: Partial<Record<string, string>>;
  /** Who says the words in the lesson's box, when it is not Lemu. */
  speaker?: string;
  /** Further elements the words refer to, each marked with its name. */
  marks?: GuidedLessonMark[];
  /**
   * While the scene that opens the step still plays on the map: what Lemu says there, and
   * the lesson's call to action, which tells what is coming and what the player will do.
   */
  sceneLead?: { description: string; action: string };
  /** Figures the sector map shows while the player is on the step. */
  mapScene?: TutorialMapScene;
  /** Travel on foot to this lesson's destination in World Centric mode. */
  trail?: string;
  /** Directions spoken during a local walk, before the destination is open. */
  walkLead?: string;
  /** A menu-only lesson with a direct route through the live world. */
  managementOnly?: boolean;
  /** Local service to mark on the live map, with the directory as a fallback. */
  buildingRoute?: string;
  /** Companions walk behind the player until the next lesson takes over. */
  companions?: readonly StoryRole[];
  /** A conversation that takes the place of a hosted page in World Centric. */
  worldVisit?: { page: string; cast: readonly StoryRole[]; says?: string };
  /**
   * The page whose scene takes the step's answer or reward, when its own controls do. The
   * lesson's button waits for a stuck player there, and shows at once on any other page.
   */
  scenePage?: string;
  /** The target stands in a scene, which is scrolled no further than the target needs. */
  isInScene?: boolean;
  /** Element brought into view, unmarked, while no target is on screen. */
  revealId?: string;
  page: string;
  /** Quest whose dialog or reward the step shows, or the sector a travel step targets. */
  relatedValue?: number | string;
  /** Quest objective this step works towards (or a group, any one of which counts); once it is behind the player the step is skipped. */
  objectiveId?: TutorialObjectiveRef;
  /** Objective whose success notice the world encounter already delivers. */
  spokenObjectiveId?: string;
  /** Step that earns the objective; a player here without it is sent back to that step. */
  objectiveStepId?: string;
  /** Shows the related quest's current objective text, for steps whose words come from the quest. */
  quoteObjective?: boolean;
  /**
   * Label of a button that travels and walks to the related quest's current objective,
   * or, on a travel step, travels to the step's sector.
   */
  autoTravelLabel?: string;
  /**
   * The step teaches the game's own control on the page (the globe, the map, the quest
   * log's answers or reward). The lesson's own trip, answer or claim button stays
   * hidden until the player has been stuck on the step for a while.
   */
  teachOnPage?: boolean;
  /**
   * The step's reward is claimed on the Activity dock's Quests tab, which leads with the
   * quest, open, and returns to the lesson once the quest moves on. `prompt` is what the
   * tab says to do there.
   */
  questsTab?: { prompt?: string };
  /** Game action that completes the step. */
  advanceOn?: TutorialTrigger;
  /**
   * Game action that shows the player has begun the step: a player who does it while still
   * on the steps in front of it that only wait for Next is moved here.
   */
  startsOn?: TutorialTrigger;
  /**
   * Lemu's closing words once game data shows `advanceOn` has happened, or that there is
   * nothing left to do; the step then offers its Next button, labelled `nextLabel`,
   * instead of moving on.
   */
  afterAction?: { description: string; nextLabel: string };
  /** Skipped while the player has no unassigned experience to spend. */
  needsUnassignedExperience?: boolean;
  /**
   * The level a levelling step works towards: its words open with the player's level of
   * it and the levels remaining, so a player several levels short sees the whole road.
   */
  levelGoal?: number;
  showNextButton?: boolean;
  nextLabel?: string;
  /** The page the marked control leads to; reaching it, by any way, completes the step. */
  arrivesAt?: string;
  /**
   * What Lemu says on the way to the step's page, while the player is on another one. The
   * way itself is worked out from there (see `getTutorialWay`): the player always makes
   * the move. Left out, the way speaks for itself.
   */
  wayLead?: string;
  /**
   * What Lemu says on the result screen of the fight that moved the tutorial on to this
   * step, where the fight's Continue is the way there: what waits for the player. With
   * `claimAction`, a step that claims a quest reward offers that claim on the result
   * screen itself, and `claimAction` is what Lemu says while it is there to tap.
   */
  afterFight?: {
    description: string;
    action: string;
    claimAction?: string;
    /** A local conversation on returning to the field, before regular guidance resumes. */
    returnScene?: TutorialMapScene;
  };
  /** Set on the way to a step: where the next move leads, for a player who cannot find it. */
  wayHref?: string;
  requiresGameMenu?: boolean;
  /** What the phone prompt to open the game menu says the step needs from it. */
  gameMenuLead?: string;
  /** The page the step's game-menu entry opens; there the step needs no menu. */
  gameMenuEntryPage?: string;
  /**
   * What Lemu says on `gameMenuEntryPage`, where the entry is already open, and the page's
   * own controls to point at there.
   */
  onEntryPage?: { description: string; action: string } & Pick<
    TutorialStepConfig,
    "elementIds" | "elementActions" | "marks"
  >;
  /**
   * What Lemu says once the player stands in the sector a trip-and-walk step sends them
   * to: only the walk is left, under its own shortcut label.
   */
  onArrival?: {
    description?: string | React.ReactNode;
    action: string;
    autoTravelLabel?: string;
  };
  /** What Lemu says instead where the game menu is the sidebar beside the page. */
  sidebarDescription?: string;
  /**
   * The pointers a round practised without them brings back, and the way to the
   * experience while some is left to assign: from the start for a player who skipped the
   * rounds that show them with Express Trials, and for anyone else once they show they are
   * lost, by idling or by opening a page off the round's `pages`.
   */
  fadedPointers?: Pick<
    TutorialStepConfig,
    | "elementIds"
    | "requiresGameMenu"
    | "gameMenuLead"
    | "gameMenuEntryPage"
    | "onEntryPage"
  > & { pages: string[] };
  onCombatWin?: string;
  onCombatLoss?: string;
  /**
   * What Lemu says as a guided fight opens: its first instruction says these words, and the
   * action line names the control, until the player does something.
   */
  fightOpening?: { title: string; lead: string };
  /** A moment shown in a wide dialog over the dock, with one Continue button. */
  screen?: TutorialScreenKind;
}

/**
 * Figures standing by the player on the sector map, the first of them speaking. Their bubble
 * holds the answer or reward the lesson waits for and they can be talked to, or the last
 * figure can be fought.
 */
export type TutorialMapScene = {
  cast: readonly StoryRole[];
  offers: "answer" | "claim" | "fight" | "walk" | "continue";
  reply?: string;
  /**
   * What the speaker says: their own words, or the lesson's or the quest objective's, which
   * the lesson then leaves out.
   */
  says: string | { from: "lesson" | "objective" };
};

/** Wide-dialog moments of the Academy Trials: the promotion and the evening's close. */
export type TutorialScreenKind = "rankUp" | "tomorrow";

/** Shown in place of any step while the player is in the hospital. */
export const TUTORIAL_HOSPITALIZED_STEP: TutorialStepConfig = {
  id: "hospitalized",
  chapter: "academy",
  title: "Patched up",
  description:
    "Every shinobi loses a fight now and then. Wait for the timer to run out and you’ll be discharged for free, or pay a little ryo to heal now.",
  action: "Heal now or wait for discharge.",
  page: "/hospital",
  elementIds: ["tutorial-hospital-buttons"],
};

const assignFromMenu =
  "Open the game menu and choose Assign XP to spend your experience.";
const assignXP = "Open Alerts, then choose Assign XP.";
const wakeIslandLead =
  "His tag says Bondkeeper Sanctuary, <b>Wake Island</b>. Let’s take him home. Your Genin exam is on the island, too.";
const sanctuaryDirections =
  "Look for the <b>Bondkeeper Sanctuary</b>. The elder there will know who this pup belongs to.";
const starterLogbookEntry = `logbook-entry-${TUTORIAL_STARTER_QUEST_ID}`;
// Keep the map in view while its marker is off screen. Only the marker is a tap target.
const sectorTarget = (id: string) => ({
  elementIds: [id],
  revealId: "tutorial-travel-sector",
});
const sectorObjectiveTarget = sectorTarget(TUTORIAL_OBJECTIVE_MARKER_ID);
const mapSceneTarget = sectorTarget("tutorial-map-target");
// A speaker's answers on the map: in the dialog they open, or under their words.
const sceneAnswers = {
  elementIds: ["tutorial-npc-answers", "tutorial-story-answers"],
  isInScene: true,
};
// Who speaks for the Bondkeeper Sanctuary, in the box of its lessons.
const bondkeeperElder = "Bondkeeper elder";
export const BONDKEEPER_SIGNAL = {
  speaker: bondkeeperElder,
  description: "Our hounds yelp twice when they want you to follow.",
};
// The trip's confirmation and arrival timer, ahead of the controls that lead to them.
const globalTravelElements = [
  "tutorial-auto-travel-proceed",
  "tutorial-global-travel-proceed",
  "tutorial-travel-arrival",
];
const openStatsTab = { "tutorial-Stats": "Open the Stats tab." };
const openJutsuTab = { "tutorial-Jutsu": "Open the Jutsu tab." };
// Each specialization's Assign is a target of its own, so choosing another path places the
// lesson's pointer on the Assign that opens with it.
const specializationAssignIds = ["mind", "body", "resolve", "tactics"].map(
  (path) => `tutorial-specialization-assign-${path}`,
);
export const specializationAssignActions = Object.fromEntries(
  specializationAssignIds.map((id) => [
    id,
    "Tap Assign, or tap another path to compare.",
  ]),
);
// Only combat stats count toward a level, even when the grid also offers masteries.
export const assignCombatStatsAction =
  "Tap Mind, Body, Resolve or Tactics, then Assign.";
export const specializationElements = [
  ...specializationAssignIds,
  "tutorial-specialization-options",
];
const assignElements = [...specializationElements, "tutorial-stats-distribution"];
// What to do on the assignment form once a path is chosen, or Advanced is open.
const assignActions = {
  ...specializationAssignActions,
  "tutorial-stats-distribution": "Place all your points, then tap Assign points.",
};
// The other paths stay lit beside the chosen one's Assign, to be compared by a tap.
const assignMarks: GuidedLessonMark[] = [
  { selector: "#tutorial-specialization-options", label: "" },
];
// All XP checkpoints keep their saved positions, including a partial allocation
// resumed on another device. Only the decision about stats needs a pointer.
const assignmentHint = {
  requiresGameMenu: true,
  elementIds: ["tutorial-unassigned-stats"],
  gameMenuLead: assignFromMenu,
  gameMenuEntryPage: "/profile/experience",
  onEntryPage: {
    description: "Pick a path, or use <b>Advanced</b> to assign each point yourself.",
    action: "Assign your points to level up automatically.",
    elementIds: assignElements,
    elementActions: assignActions,
    marks: assignMarks,
  },
};

/** The player's level of a step's `levelGoal`, and the levels remaining. */
export const levelGoalProgress = (level: number, goal: number) => {
  const levelsLeft = goal - level;
  return `<b>Level ${level} of ${goal}</b>: ${levelsLeft} ${levelsLeft === 1 ? "level" : "levels"} to go.`;
};

export const TUTORIAL_STEPS: TutorialStepConfig[] = [
  // Chapter 1: A Violet Flash
  {
    id: "arrival-welcome",
    chapter: "arrival",
    title: "Welcome to Horizon",
    description:
      "Welcome to Horizon! I’m <b>Lemu</b>, your instructor. I’ll show you the way to the Academy. Stay close.",
    action: "Tap the marked ground to walk over to me.",
    ...mapSceneTarget,
    page: "/travel",
    objectiveId: STARTER_QUEST_OBJECTIVES.stand,
    advanceOn: "sectorWalk",
  },
  {
    id: "arrival-ambush",
    chapter: "arrival",
    title: "A violet flash",
    description:
      "The courier left a smoke double to block us. I’ll cover you. Take it down!",
    action: "Tap the smoke double to attack it.",
    // The double on the map is the answer; the dock's own button helps a stuck player.
    teachOnPage: true,
    sceneLead: {
      description: "Watch out! Something’s chasing that pup!",
      action: "Get ready! When the smoke double appears, tap it to attack.",
    },
    ...mapSceneTarget,
    page: "/travel",
    relatedValue: TUTORIAL_STARTER_QUEST_ID,
    objectiveId: STARTER_QUEST_OBJECTIVES.stand,
    advanceOn: "questDialog",
  },
  {
    id: "combat-battlefield",
    chapter: "arrival",
    title: "Hold your ground",
    description:
      "That smoke double can still hurt you. Pick an action below the field, then tap a tile to use it.",
    elementIds: ["tutorial-combat-field"],
    page: "/combat",
    relatedValue: TUTORIAL_STARTER_QUEST_ID,
    objectiveId: STARTER_QUEST_OBJECTIVES.double,
    showNextButton: true,
    onCombatWin: "combat-claim-reward",
    onCombatLoss: "combat-rematch",
  },
  {
    id: "combat-turns",
    chapter: "arrival",
    title: "Action Points",
    description: `You get 100 <b>Action Points</b> each turn. A step costs ${BASIC_MOVE_AP_COST} and a strike costs 20. Take your time. I’ll talk you through it.`,
    elementIds: ["tutorial-combat-action-timer"],
    page: "/combat",
    relatedValue: TUTORIAL_STARTER_QUEST_ID,
    objectiveId: STARTER_QUEST_OBJECTIVES.double,
    showNextButton: true,
    onCombatWin: "combat-claim-reward",
    onCombatLoss: "combat-rematch",
  },
  {
    id: "combat-fight",
    chapter: "arrival",
    title: "Fight!",
    description: "Strike until it breaks apart.",
    elementIds: ["tutorial-combat-field"],
    page: "/combat",
    relatedValue: TUTORIAL_STARTER_QUEST_ID,
    objectiveId: STARTER_QUEST_OBJECTIVES.double,
    // A player who acts while the fight's introductions are still on screen gets its
    // guidance at once.
    startsOn: "combatAction",
    onCombatWin: "combat-claim-reward",
    onCombatLoss: "combat-rematch",
  },
  {
    id: "combat-rematch",
    chapter: "arrival",
    title: "Back on your feet",
    description:
      "The double’s coming back. Stay close to it this time. Keep striking until you run out of Action Points.",
    action: "Tap the smoke double to attack it again.",
    ...mapSceneTarget,
    scenePage: "/travel",
    page: "/travel",
    relatedValue: TUTORIAL_STARTER_QUEST_ID,
    objectiveId: STARTER_QUEST_OBJECTIVES.double,
    onCombatWin: "combat-claim-reward",
    onCombatLoss: "combat-rematch",
  },
  {
    id: "combat-claim-reward",
    spokenObjectiveId: STARTER_QUEST_OBJECTIVES.double,
    chapter: "arrival",
    teaches: ["combat"],
    title: "Only smoke",
    wayLead:
      "You earned a reward for beating the smoke double. Open your profile and look in the logbook.",
    // The win's result screen hands out the reward itself; Continue to the profile stays
    // the way to it should the claim not be ready there yet.
    afterFight: {
      description:
        "You held your ground. I’ll send a scout after the pup. Claim your <b>reward</b> to collect your experience.",
      claimAction: "Tap Claim to collect your reward.",
      returnScene: {
        cast: ["lemu"],
        offers: "claim",
        says: "You broke the smoke double. Go ahead and claim your reward.",
      },
      action: "Continue to your logbook to claim it.",
    },
    // The profile tells the beat again beside the Claim.
    description:
      "You held your ground. The courier got away, but a scout is tracking the pup. Claim your reward in the logbook.",
    action: "Tap Claim to collect your reward.",
    // The Character tab holds the logbook, for a profile that opened on another one, and
    // the logbook's Active tab holds the claim, for a logbook left on another one.
    elementIds: ["tutorial-objective-claim", "tutorial-Character", "tutorial-Active"],
    elementActions: {
      "tutorial-Character": "Open the Character tab.",
      "tutorial-Active": "Open the logbook's Active tab.",
    },
    teachOnPage: true,
    page: "/profile",
    relatedValue: TUTORIAL_STARTER_QUEST_ID,
    objectiveId: STARTER_QUEST_OBJECTIVES.double,
    advanceOn: "questReward",
  },
  // Chapter 2: The Academy Trials
  {
    id: "combat-assign-notice",
    worldGuidance: {
      "tutorial-gameBtn":
        "I’ll show you how to level up. Open Alerts, then choose Assign XP.",
    },
    chapter: "academy",
    title: "Unassigned experience",
    afterFight: {
      description: "Let’s use the experience you earned to improve your stats.",
      action: "Tap Continue.",
      returnScene: {
        cast: ["lemu"],
        offers: "continue",
        says: "You held your ground. I’ll send a scout after the pup. While we wait for news, let’s put that experience to use.",
        reply: "Where do I start?",
      },
    },
    description:
      "You earned experience in that fight. Choose <b>Assign XP</b> to spend it on your stats.",
    action: "Tap Assign XP.",
    elementIds: ["tutorial-unassigned-stats"],
    page: TUTORIAL_ANY_PAGE,
    arrivesAt: "/profile/experience",
    requiresGameMenu: true,
    gameMenuLead: assignFromMenu,
    needsUnassignedExperience: true,
  },
  {
    id: "combat-assign-form",
    worldGuidance: {
      "tutorial-specialization-options":
        "Choose a path that suits you. You can compare them before you tap Assign.",
    },
    chapter: "academy",
    title: "Choose your strengths",
    description:
      "Pick a path to see which stats it raises, or open <b>Advanced</b> to assign each point yourself. <b>Offence</b> makes you hit harder. <b>Defence</b> helps you take a hit.",
    action: assignCombatStatsAction,
    elementIds: assignElements,
    elementActions: assignActions,
    marks: assignMarks,
    page: "/profile/experience",
    advanceOn: "assignStats",
    needsUnassignedExperience: true,
  },
  {
    id: "combat-level-up",
    chapter: "academy",
    title: "Level 2",
    description: assignFromMenu,
    action: "Assign XP to your stats. Levels apply automatically.",
    levelGoal: 2,
    ...assignmentHint,
    page: TUTORIAL_ANY_PAGE,
    advanceOn: "levelUp",
  },
  {
    id: "academy-building",
    chapter: "academy",
    title: "To the academy",
    wayLead:
      "Let’s finish our walk to the <b>Academy</b>. I’ll show you how to train while the scout follows the trail.",
    description: "Open the <b>Academy</b>. I’ll explain your three trials there.",
    action: "Tap Academy.",
    elementIds: ["tutorial-academy"],
    page: "/village",
    objectiveId: STARTER_QUEST_OBJECTIVES.accept,
    arrivesAt: "/academy",
  },
  {
    id: "academy-accept-trials",
    chapter: "academy",
    title: "Your training continues",
    worldVisit: {
      page: "/academy",
      cast: ["lemu"],
      says: "Three trials before you graduate. Learn a jutsu, win an arena bout, then take a field mission. Let’s start at the Training Grounds.",
    },
    description:
      "You’ve earned your first reward. Your logbook tracks the <b>Academy Trials</b> from here.",
    action: "Answer Lemu to start training.",
    elementIds: ["tutorial-dialog-options", starterLogbookEntry],
    teachOnPage: true,
    page: "/academy",
    relatedValue: TUTORIAL_STARTER_QUEST_ID,
    objectiveId: STARTER_QUEST_OBJECTIVES.accept,
    advanceOn: "questDialog",
  },
  {
    id: "tools-training-building",
    chapter: "academy",
    title: "Training Grounds",
    wayLead:
      "Let’s head to the <b>Training Grounds</b>. I’ll show you how to train your stats before you learn your first jutsu.",
    description:
      "Choose the <b>Training Grounds</b>. Your first trial is to learn a jutsu.",
    action: "Tap Training Grounds.",
    elementIds: ["tutorial-traininggrounds"],
    page: "/village",
    arrivesAt: "/traininggrounds",
  },
  {
    id: "tools-energy",
    chapter: "academy",
    title: "Your Energy",
    description:
      "Training costs <b>Energy</b> (EP). This bar shows yours, and it refills by itself over time.",
    action: "Tap Next, and we'll spend some.",
    elementIds: ["tutorial-training-energy", "tutorial-Stats"],
    elementActions: openStatsTab,
    marks: [{ selector: "#tutorial-sidebar-energy", label: "Always shown here" }],
    page: "/traininggrounds",
    showNextButton: true,
  },
  {
    id: "tools-train-stat",
    explainAt: ["tutorial-traininggrounds-offence"],
    chapter: "academy",
    title: "Train with Energy",
    description:
      "Training spends <b>Energy</b>. Max uses all of it. Start with Offence to hit harder.",
    action: "Tap Offence to train it.",
    elementIds: ["tutorial-traininggrounds-offence", "tutorial-Stats"],
    elementActions: openStatsTab,
    marks: [
      { selector: "#tutorial-training-energy", label: "Your Energy" },
      { selector: "#tutorial-training-amount", label: "What you spend" },
    ],
    page: "/traininggrounds",
    advanceOn: "trainStats",
  },
  {
    id: "tools-queue-energy",
    explainAt: ["tutorial-training-queue"],
    chapter: "academy",
    title: "The Energy queue",
    description:
      "Your Energy refills over time. Switch to <b>Queue</b> and choose <b>Defence</b> to plan your next training session.",
    action: "Now tap Defence to queue it.",
    elementIds: [
      "tutorial-training-queue",
      "tutorial-traininggrounds-defence",
      "tutorial-Stats",
    ],
    elementActions: { ...openStatsTab, "tutorial-training-queue": "Tap Queue." },
    marks: [{ selector: "#tutorial-training-energy", label: "Refilling" }],
    page: "/traininggrounds",
    advanceOn: "queueEnergy",
  },
  {
    id: "tools-queue-check",
    chapter: "academy",
    title: "Training is queued",
    description:
      "Defence is in your <b>Energy queue</b>. You can leave it running while we work on your first jutsu.",
    action: "Tap Next.",
    elementIds: ["tutorial-energy-queue", "tutorial-Stats"],
    elementActions: openStatsTab,
    page: "/traininggrounds",
    showNextButton: true,
  },
  {
    id: "tools-train-jutsu",
    explainAt: ["tutorial-Jutsu"],
    chapter: "academy",
    title: "Your first jutsu",
    description:
      "Open <b>Jutsu</b> and choose <b>Sonic Slash</b>. It costs a little ryo to learn, and you can hit an enemy from a distance.",
    action: "Tap Sonic Slash, then Learn.",
    elementIds: [
      "tutorial-traininggrounds-trainJutsu-proceed",
      `tutorial-combat-action-${TUTORIAL_JUTSU_ID}`,
      "tutorial-Jutsu",
    ],
    elementActions: {
      ...openJutsuTab,
      [`tutorial-combat-action-${TUTORIAL_JUTSU_ID}`]: "Select Sonic Slash.",
      "tutorial-traininggrounds-trainJutsu-proceed": "Tap Learn.",
    },
    page: "/traininggrounds",
    objectiveId: STARTER_QUEST_OBJECTIVES.jutsu,
    advanceOn: "trainJutsu",
  },
  {
    id: "tools-jutsu-check",
    chapter: "academy",
    title: "Sonic Slash in training",
    description:
      "You can use <b>Sonic Slash</b> right away. It’ll keep improving in your <b>training queue</b>.",
    action: "Tap Next.",
    elementIds: ["tutorial-jutsu-queue", "tutorial-Jutsu"],
    elementActions: openJutsuTab,
    page: "/traininggrounds",
    showNextButton: true,
  },
  {
    id: "tools-claim-jutsu",
    chapter: "academy",
    teaches: ["training"],
    title: "Objective complete",
    description:
      "That’s your first trial done! Open <b>Quests</b> to claim your training reward.",
    action: "Open Quests and claim your reward there.",
    questsTab: { prompt: "Claim your training XP." },
    page: TUTORIAL_ANY_PAGE,
    relatedValue: TUTORIAL_STARTER_QUEST_ID,
    objectiveId: STARTER_QUEST_OBJECTIVES.jutsu,
    objectiveStepId: TUTORIAL_JUTSU_PICK_STEP_ID,
    advanceOn: "questReward",
  },
  // Chapter 3: Tools of the Trade
  {
    id: "tools-assign",
    worldGuidance: { "tutorial-gameBtn": assignXP },
    chapter: "tools",
    title: "Grow stronger",
    description:
      "You earned more experience. Choose <b>Assign XP</b> in the game menu. You can pick a path or use <b>Advanced</b> to assign each point yourself.",
    sidebarDescription:
      "You earned more experience. Open <b>Notifications</b> in the right sidebar and choose <b>Assign XP</b>.",
    action: "Open Assign XP and spend your experience.",
    elementIds: ["tutorial-unassigned-stats"],
    page: TUTORIAL_ANY_PAGE,
    requiresGameMenu: true,
    gameMenuLead: assignFromMenu,
    gameMenuEntryPage: "/profile/experience",
    onEntryPage: {
      description: "Pick a path, or use <b>Advanced</b> to assign each point yourself.",
      action: "Tap a specialization, then Assign. Or open Advanced.",
      elementIds: assignElements,
      elementActions: assignActions,
      marks: assignMarks,
    },
    advanceOn: "assignStats",
    needsUnassignedExperience: true,
  },
  {
    id: "tools-level-up",
    chapter: "tools",
    teaches: ["levelling up"],
    title: "Level 3",
    description: assignFromMenu,
    action: "Assign XP to your stats. Levels apply automatically.",
    levelGoal: 3,
    ...assignmentHint,
    page: TUTORIAL_ANY_PAGE,
    advanceOn: "levelUp",
  },
  {
    id: "tools-itemshop-building",
    chapter: "tools",
    title: "Item Shop",
    wayLead:
      "Let’s pick up some shuriken at the <b>Item Shop</b>. They’ll give you another way to strike from a distance.",
    description:
      "Choose the <b>Item Shop</b>. We’ll pick up shuriken for your next trial.",
    action: "Tap Item shop.",
    elementIds: ["tutorial-itemshop"],
    page: "/village",
    arrivesAt: "/itemshop",
  },
  {
    id: "tools-buy-shuriken",
    explainAt: [
      "tutorial-itemshop-item",
      `tutorial-combat-action-${TUTORIAL_ITEM_ID}`,
      "tutorial-itemshop-buy",
    ],
    chapter: "tools",
    title: "Shuriken",
    description: `Buy ${EXPRESS_TRIALS_SHURIKEN} <b>shuriken</b>. Each throw uses one, so make them count.`,
    action: `Tap Shuriken, then buy ${EXPRESS_TRIALS_SHURIKEN}.`,
    elementIds: [
      "tutorial-itemshop-confirmPurchase-proceed",
      "tutorial-itemshop-buy",
      "tutorial-itemshop-item",
      `tutorial-combat-action-${TUTORIAL_ITEM_ID}`,
    ],
    elementActions: {
      "tutorial-itemshop-item": "Select Shuriken.",
      "tutorial-itemshop-confirmPurchase-proceed": `Buy ${EXPRESS_TRIALS_SHURIKEN} Shuriken.`,
    },
    page: "/itemshop",
    advanceOn: "buyItem",
  },
  {
    id: "arena-building",
    chapter: "tools",
    title: "The Battle Arena",
    wayLead:
      "Time for your second trial. Let’s try Sonic Slash against a training dummy at the <b>Battle Arena</b>.",
    description: "Choose the <b>Battle Arena</b>. You’ll be facing a training dummy.",
    action: "Tap Battle Arena.",
    elementIds: ["tutorial-battlearena"],
    page: "/village",
    objectiveId: STARTER_QUEST_OBJECTIVES.arena,
    arrivesAt: "/battlearena",
  },
  {
    id: "arena-enter",
    explainAt: ["tutorial-battlearena-challenge-ai-enter"],
    chapter: "tools",
    title: "Your second trial",
    description:
      "Your second trial is to beat the <b>Academy Dummy</b>. You’ll choose each move yourself. Try Sonic Slash.",
    action: "Tap the Fight button.",
    elementIds: [
      "tutorial-battlearena-challenge-ai-enter",
      "tutorial-battlearena-mode-Arena",
      "tutorial-battlearena-tab-Arena",
    ],
    elementActions: {
      "tutorial-battlearena-mode-Arena": "Tap Choose opponent under Arena.",
      "tutorial-battlearena-tab-Arena": "Open Arena.",
    },
    marks: [{ selector: "#tutorial-battlearena-opponent", label: "Your opponent" }],
    page: "/battlearena",
    objectiveId: STARTER_QUEST_OBJECTIVES.arena,
    advanceOn: "arenaStart",
  },
  {
    id: "arena-fight",
    chapter: "tools",
    teaches: ["the Battle Arena"],
    title: "Put it to work",
    description: "Show the dummy what Sonic Slash can do.",
    elementIds: ["tutorial-combat-field"],
    page: "/combat",
    objectiveId: STARTER_QUEST_OBJECTIVES.arena,
    onCombatWin: "tools-ramen",
    onCombatLoss: "arena-enter",
  },
  {
    id: "tools-ramen",
    explainAt: ["tutorial-ramen-menu"],
    chapter: "tools",
    teaches: ["items"],
    title: "Refuel",
    wayLead:
      "Two trials down! Let’s stop at the <b>Ramen Shop</b>. A bowl of ramen will help you recover after that fight.",
    description:
      "A small bowl of ramen restores Stamina and Chakra. A few ryo here can save you a long wait after a fight.",
    action: "Order a bowl of ramen.",
    elementIds: ["tutorial-ramen-menu"],
    page: "/ramenshop",
    advanceOn: "buyRamen",
  },
  // Chapter 4: The Missing Pup
  {
    id: "mission-brief",
    spokenObjectiveId: STARTER_QUEST_OBJECTIVES.arena,
    companions: ["lemu"],
    chapter: "mission",
    title: "A real mission",
    worldVisit: {
      page: "/academy",
      cast: ["lemu"],
    },
    wayLead:
      "Our scout’s back with news about the pup. Let’s go to the <b>Academy</b>!",
    description:
      "Our scout found the pup on the ridge outside Horizon. The courier’s still after him. Your last trial is to bring him home. I’m coming with you.",
    action: "Accept the mission in the Academy Trials.",
    elementIds: ["tutorial-dialog-options", starterLogbookEntry],
    teachOnPage: true,
    page: "/academy",
    relatedValue: TUTORIAL_STARTER_QUEST_ID,
    objectiveId: STARTER_QUEST_OBJECTIVES.brief,
    advanceOn: "questDialog",
  },
  {
    id: "mission-open-travel",
    companions: ["lemu"],
    chapter: "mission",
    title: "Beyond the walls",
    description:
      "The ridge is outside Horizon. Open <b>Travel</b> and I’ll show you where the scout saw the pup.",
    action: "Tap Travel in the main menu.",
    elementIds: ["tutorial-travel"],
    page: TUTORIAL_ANY_PAGE,
    objectiveId: STARTER_QUEST_OBJECTIVES.pup,
    arrivesAt: "/travel",
    requiresGameMenu: true,
  },
  {
    id: "mission-travel-to-pup",
    companions: ["lemu"],
    chapter: "mission",
    title: "The world map",
    trail: "Find the courier",
    walkLead:
      "Follow the marker to the ridge. Stay close. We’ll need to get the pup away from the courier.",
    description:
      "Open the <b>Global</b> map and choose the marked sector. Confirm the trip, then wait for the travel timer.",
    action: "Open the Global map, tap the marked sector, then confirm with Travel.",
    elementIds: [...globalTravelElements, "tutorial-globe-target", "tutorial-Global"],
    elementActions: {
      "tutorial-Global": "Open the Global map.",
      "tutorial-globe-target": "Tap the mission pin on the ridge.",
      "tutorial-global-travel-proceed": "Confirm with Travel.",
    },
    teachOnPage: true,
    page: "/travel",
    relatedValue: TUTORIAL_CAPTURE_SECTOR,
    autoTravelLabel: "Take me there",
    objectiveId: STARTER_QUEST_OBJECTIVES.pup,
    advanceOn: "travelArrive",
  },
  {
    id: "mission-find-pup",
    companions: ["lemu"],
    chapter: "mission",
    title: "Find the pup",
    description:
      "There’s the pup! The <b>masked courier’s</b> blocking the path. Get ready to fight.",
    action: "Tap the highlighted hex.",
    ...sectorObjectiveTarget,
    page: "/travel",
    relatedValue: TUTORIAL_STARTER_QUEST_ID,
    objectiveId: STARTER_QUEST_OBJECTIVES.pup,
    fightOpening: {
      title: "The masked courier",
      lead: "It’s the courier from Horizon! Drive him back before he can grab the pup.",
    },
    onCombatWin: "mission-claim-pup",
    onCombatLoss: "mission-travel-to-pup",
  },
  {
    id: "mission-claim-pup",
    chapter: "mission",
    teaches: ["missions"],
    title: "Safe and sound",
    description:
      "You’re safe now, little one. Look at this metal shard the courier dropped. It glows the same violet as the burn on his collar.",
    action: "Claim your reward.",
    ...sceneAnswers,
    scenePage: "/travel",
    mapScene: {
      cast: ["lemu", "pup"],
      offers: "claim",
      says: { from: "lesson" },
    },
    page: TUTORIAL_ANY_PAGE,
    relatedValue: TUTORIAL_STARTER_QUEST_ID,
    objectiveId: STARTER_QUEST_OBJECTIVES.pup,
    advanceOn: "questReward",
  },
  {
    id: "mission-level-up",
    worldGuidance: { "tutorial-gameBtn": assignXP },
    companions: ["lemu", "pup"],
    chapter: "mission",
    title: "Level 4",
    description: assignFromMenu,
    action: "Assign XP to your stats. Levels apply automatically.",
    levelGoal: 4,
    revealId: "tutorial-stats-distribution",
    fadedPointers: { ...assignmentHint, pages: ["/profile", "/profile/experience"] },
    page: TUTORIAL_ANY_PAGE,
    advanceOn: "levelUp",
  },
  // Chapter 5: Bondkeepers
  {
    id: "bond-travel-wake",
    companions: ["lemu", "pup"],
    chapter: "bond",
    title: "Bring the pup home",
    trail: "Bring the pup to Wake Island",
    walkLead: wakeIslandLead,
    wayLead:
      "Open your map and look for <b>Wake Island</b>. That’s where the pup’s sanctuary is.",
    description: wakeIslandLead,
    action: "Tap the Wake Island flag on the globe, then confirm Travel.",
    // The second trip points at its entry alone; the lesson's own trip keeps its ring.
    elementIds: ["tutorial-auto-travel-proceed", "tutorial-Global"],
    elementActions: { "tutorial-Global": "Open the Global map." },
    revealId: "tutorial-global-map",
    teachOnPage: true,
    page: "/travel",
    relatedValue: TUTORIAL_WAKE_SECTOR,
    autoTravelLabel: "Take me to Wake Island",
    objectiveId: STARTER_QUEST_OBJECTIVES.sanctuary,
    advanceOn: "travelArrive",
  },
  {
    id: "bond-open-village",
    managementOnly: true,
    companions: ["lemu", "pup"],
    chapter: "bond",
    title: "Wake Island",
    description:
      "Welcome to Wake Island! Let’s find the Bondkeeper Sanctuary and get this pup home.",
    action: "Tap Wake Island in the location menu.",
    elementIds: ["tutorial-village"],
    page: TUTORIAL_ANY_PAGE,
    arrivesAt: "/village",
    requiresGameMenu: true,
  },
  {
    id: "bond-sanctuary-building",
    companions: ["lemu", "pup"],
    chapter: "bond",
    title: "The Bondkeeper Sanctuary",
    wayLead: sanctuaryDirections,
    description: sanctuaryDirections,
    action: "Tap Bondkeeper Sanctuary.",
    elementIds: ["tutorial-pets"],
    page: "/village",
    arrivesAt: "/pets",
  },
  {
    id: "bond-return-pup",
    companions: ["lemu", "pup"],
    chapter: "bond",
    title: "Home at last",
    worldVisit: {
      page: "/pets",
      cast: ["elder", "pup", "lemu"],
      says: `There you are! I’d know that collar anywhere. ${BONDKEEPER_SIGNAL.description} I’m glad you heard him.`,
    },
    speaker: bondkeeperElder,
    description:
      "There you are, little one! I’d know that collar anywhere. Thank you for bringing him back.",
    action: "Hand over the pup.",
    page: "/pets",
    relatedValue: TUTORIAL_STARTER_QUEST_ID,
    objectiveId: STARTER_QUEST_OBJECTIVES.sanctuary,
    advanceOn: "questDialog",
  },
  {
    id: "bond-adopt",
    companions: ["lemu"],
    chapter: "bond",
    teaches: ["companions"],
    title: "Your first companion",
    speaker: bondkeeperElder,
    description: `${BONDKEEPER_SIGNAL.description} Your <b>first bond is free</b>. You can adopt this pup or choose another companion.`,
    action: "Adopt the pup, or tap Design my own.",
    // The page gives its ids to the one control the player needs next.
    elementIds: [
      "tutorial-pet-meet",
      "tutorial-pet-identity",
      "tutorial-pet-continue",
      "tutorial-pet-speciesId",
      "tutorial-pet-paletteIndex",
      "tutorial-pet-characteristicIndex",
      "tutorial-pet-auraIndex",
      "tutorial-sanctuary-pup",
    ],
    elementDescriptions: {
      "tutorial-pet-speciesId":
        "Let’s find you a companion. Start by choosing a <b>species</b>.",
      "tutorial-pet-paletteIndex": "Which <b>colours</b> would you like?",
      "tutorial-pet-characteristicIndex": "What makes your companion stand out?",
      "tutorial-pet-auraIndex":
        "Now choose an <b>aura</b>. That’s the glow around your companion.",
      "tutorial-pet-continue": "A fine choice.",
      "tutorial-pet-identity":
        "What will you call your companion? Choose a name and a gender.",
      "tutorial-pet-meet":
        "It’s a match! You can head out while we finish the portrait.",
    },
    elementActions: {
      "tutorial-pet-speciesId": "Choose a species.",
      "tutorial-pet-paletteIndex": "Choose a colour palette.",
      "tutorial-pet-characteristicIndex": "Choose its defining characteristic.",
      "tutorial-pet-auraIndex": "Choose an aura.",
      "tutorial-pet-continue": "Tap Continue.",
      "tutorial-pet-identity": "Name your companion and choose its gender.",
      "tutorial-pet-meet": "Tap Meet my first companion.",
    },
    page: "/pets",
    advanceOn: "petAdopt",
  },
  // Chapter 6: Graduation
  {
    id: "genin-debrief",
    companions: ["lemu"],
    chapter: "genin",
    title: "Graduation",
    worldVisit: { page: "/pets", cast: ["lemu", "elder"] },
    description:
      "You brought the pup home. That’s all three trials passed! I’ll take the courier’s shard to the archives. You’ve got a Genin exam to prepare for.",
    action: "Answer me to complete the Academy Trials.",
    page: TUTORIAL_ANY_PAGE,
    relatedValue: TUTORIAL_STARTER_QUEST_ID,
    objectiveId: STARTER_QUEST_OBJECTIVES.debrief,
    advanceOn: "questDialog",
  },
  {
    id: "genin-level-up",
    worldGuidance: {
      "tutorial-gameBtn": `You need to reach level ${GENIN_EXAM_LEVEL} before you can take the exam. ${assignXP}`,
    },
    chapter: "genin",
    title: "Genin exam",
    description: `You need to reach level ${GENIN_EXAM_LEVEL} before you can take the exam. Open the game menu and choose <b>Assign XP</b>.`,
    action: "Assign XP to your stats. Levels apply automatically.",
    levelGoal: GENIN_EXAM_LEVEL,
    revealId: "tutorial-stats-distribution",
    fadedPointers: {
      ...assignmentHint,
      gameMenuLead: `You need to reach level ${GENIN_EXAM_LEVEL} before you can take the exam. Open the game menu and choose <b>Assign XP</b>.`,
      pages: ["/profile", "/profile/experience"],
    },
    page: TUTORIAL_ANY_PAGE,
    advanceOn: "levelUp",
  },
  // Chapter 7: The Genin Exam
  {
    id: "exam-walk",
    chapter: "exam",
    title: "The exam hall",
    wayLead:
      "You’re ready for the Genin exam. Follow the marker to the proctor on <b>Wake Island</b>.",
    scenePage: "/travel",
    mapScene: {
      cast: ["proctor"],
      offers: "walk",
      says: "Ready? Step up to face my clone.",
    },
    description: (
      <>
        The fight starts at the <MapPin className="inline-block h-4 w-4 text-red-500" />{" "}
        marker.
      </>
    ),
    action: "Tap the exam marker.",
    ...sectorObjectiveTarget,
    teachOnPage: true,
    page: "/travel",
    relatedValue: TUTORIAL_GENIN_EXAM_QUEST_ID,
    objectiveId: GENIN_QUEST_OBJECTIVES.exam,
    autoTravelLabel: "Walk to the exam",
  },
  {
    id: "exam-proctor",
    chapter: "exam",
    title: "The practical test",
    description:
      "Take your time. You can use anything on your action bar. I know you can do this.",
    action: "Defeat the proctor's clone.",
    page: "/combat",
    relatedValue: TUTORIAL_GENIN_EXAM_QUEST_ID,
    objectiveId: GENIN_QUEST_OBJECTIVES.proctor,
    onCombatWin: "exam-tour",
    onCombatLoss: "exam-proctor-retry",
  },
  {
    id: "exam-proctor-retry",
    chapter: "exam",
    title: "Not this time",
    description:
      "The clone won this round. If you’re low on stamina, get some ramen. Then come back and try again.",
    action: "Tap the proctor's clone when you are ready.",
    ...mapSceneTarget,
    scenePage: "/travel",
    mapScene: {
      cast: ["proctor", "clone"],
      offers: "fight",
      says: "You can try again. Step up when you’re ready to face my clone.",
    },
    page: "/travel",
    relatedValue: TUTORIAL_GENIN_EXAM_QUEST_ID,
    objectiveId: GENIN_QUEST_OBJECTIVES.proctor,
    onCombatWin: "exam-tour",
    onCombatLoss: "exam-proctor-retry",
  },
  {
    id: "exam-tour",
    chapter: "exam",
    title: "Exam passed",
    description:
      "You passed! Now the proctor needs to know which village you want to join.",
    action: "Answer the proctor.",
    ...sceneAnswers,
    scenePage: "/travel",
    mapScene: {
      cast: ["proctor"],
      offers: "answer",
      says: { from: "objective" },
    },
    page: "/travel",
    relatedValue: TUTORIAL_GENIN_EXAM_QUEST_ID,
    objectiveId: GENIN_QUEST_OBJECTIVES.tour,
    advanceOn: "questDialog",
    quoteObjective: true,
  },
  {
    id: "exam-choose",
    chapter: "exam",
    title: "Choose your village",
    description:
      "Take your time choosing a village. Think about where you’d like to live and who you’d like to train with.",
    action: "Talk to the proctor to choose your village.",
    ...sceneAnswers,
    scenePage: "/travel",
    mapScene: {
      cast: ["proctor"],
      offers: "answer",
      says: "Choose carefully. Once I write a village on your slip, I can’t change it during the exam.",
    },
    page: "/travel",
    relatedValue: TUTORIAL_GENIN_EXAM_QUEST_ID,
    objectiveId: GENIN_QUEST_OBJECTIVES.choose,
    advanceOn: "questDialog",
  },
  {
    id: "exam-joined",
    chapter: "exam",
    title: "A new home",
    description:
      "Take your exam slip. You’ll need it when you report to your new village.",
    action: "Answer the proctor.",
    ...sceneAnswers,
    scenePage: "/travel",
    mapScene: {
      cast: ["proctor"],
      offers: "answer",
      says: { from: "objective" },
    },
    page: "/travel",
    relatedValue: TUTORIAL_GENIN_EXAM_QUEST_ID,
    objectiveId: GENIN_QUEST_OBJECTIVES.join,
    advanceOn: "questDialog",
    quoteObjective: true,
  },
  {
    id: "exam-report",
    chapter: "exam",
    title: "Report for duty",
    description:
      "Take your exam slip to your new village. Your captain will meet you at the Mission Hall.",
    action: "Tap Travel home.",
    // The trip is the lesson's own button, offered at once rather than after a search of
    // the globe: it is the one thing left between a new Genin and their rank. The trip's
    // timer, then the marker at home, are marked on the page as they appear.
    elementIds: [TUTORIAL_OBJECTIVE_MARKER_ID, ...globalTravelElements],
    page: "/travel",
    relatedValue: TUTORIAL_GENIN_EXAM_QUEST_ID,
    objectiveId: GENIN_QUEST_OBJECTIVES.report,
    autoTravelLabel: "Travel home",
    onArrival: {
      description: (
        <>
          Welcome home! Look for the{" "}
          <MapPin className="inline-block h-4 w-4 text-red-500" /> marker by the Mission
          Hall. Give your exam slip to the captain there.
        </>
      ),
      action: "Walk to the marker: tap it on the map.",
      autoTravelLabel: "Walk to the marker",
    },
  },
  {
    id: "exam-claim",
    chapter: "exam",
    teaches: ["the Genin exam"],
    title: "Your headband",
    description: "There’s your headband. Come here, I’ll tie it for you.",
    action: "Claim your reward.",
    ...sceneAnswers,
    scenePage: "/travel",
    mapScene: {
      cast: ["lemu"],
      offers: "claim",
      says: { from: "lesson" },
    },
    page: TUTORIAL_ANY_PAGE,
    relatedValue: TUTORIAL_GENIN_EXAM_QUEST_ID,
    objectiveId: GENIN_QUEST_OBJECTIVES.win,
    advanceOn: "questReward",
  },
  {
    id: "exam-rank-up",
    chapter: "exam",
    title: "Genin",
    description: "Congratulations, Genin!",
    page: TUTORIAL_ANY_PAGE,
    screen: "rankUp",
  },
  {
    id: "exam-tomorrow",
    chapter: "exam",
    title: "Tomorrow",
    description: "Here's what tomorrow brings.",
    page: TUTORIAL_ANY_PAGE,
    screen: "tomorrow",
  },
  {
    id: "exam-dashboard",
    explainAt: ["tutorial-dashboard-streak", "tutorial-dashboard-now"],
    chapter: "exam",
    teaches: ["your Dashboard and daily streak"],
    title: "Your Dashboard",
    wayLead:
      "Open your profile and choose <b>Dashboard</b>. That’s where you’ll find your daily rewards.",
    description:
      "Your <b>Dashboard</b> shows what’s ready today. Check your daily streak here.",
    action: "Claim today’s streak reward.",
    elementIds: [
      "tutorial-dashboard-streak",
      "tutorial-dashboard-now",
      "tutorial-Dashboard",
    ],
    elementActions: { "tutorial-Dashboard": "Open the Dashboard tab." },
    page: "/profile?tab=dashboard",
    advanceOn: "claimStreak",
    afterAction: {
      description:
        "You’re ready, Genin. I left a letter at the <b>Academy</b>. Look for <b>Chapter 8</b> on your Dashboard.",
      nextLabel: "Finish tutorial",
    },
  },
];

/**
 * The last lesson that walks the player to a destination by hand (the trip home to report
 * for duty). The lessons after it only claim rewards and tour the dashboard.
 */
export const TUTORIAL_LAST_TRAVEL_LESSON = TUTORIAL_STEPS.reduce(
  (last, step, index) => (step.autoTravelLabel ? index : last),
  -1,
);

/**
 * True while the tutorial still has a trip to teach by hand, so quest objectives hold back
 * their own travel shortcut (the lesson offers one to an idle player). A player on the
 * closing lessons, who may never press Finish, travels to objectives like everyone else.
 */
export const isTutorialTeachingTravel = (
  user?: { tutorialOn?: boolean | null; tutorialStep?: number | null } | null,
) => isTutorialActive(user) && (user?.tutorialStep ?? 0) <= TUTORIAL_LAST_TRAVEL_LESSON;

/** Seconds a new player takes to read one word of a lesson (about 200 words a minute). */
const LESSON_SECONDS_PER_WORD = 0.3;

/** Seconds a new player needs to read a lesson's text, any quoted objective and its call to action. */
export const lessonReadingSeconds = (
  step: Pick<TutorialStepConfig, "description" | "action">,
  quote?: string,
) =>
  `${nodeText(step.description)} ${quote ?? ""} ${step.action ?? ""}`
    .replace(/<[^>]+>/g, " ")
    .split(/\s+/)
    .filter(Boolean).length * LESSON_SECONDS_PER_WORD;
