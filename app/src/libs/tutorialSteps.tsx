import { MapPin } from "lucide-react";
import {
  BASIC_MOVE_AP_COST,
  EXPRESS_TRIALS_SHURIKEN,
  GENIN_EXAM_LEVEL,
  IMG_BONDKEEPER_ELDER,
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
  /** The words while one of the elements is the highlighted one, for a control that needs its own. */
  elementDescriptions?: Partial<Record<string, string>>;
  /** Who says the words in the lesson's box, when it is not Lemu. */
  speaker?: { name: string; image: string };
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
   * it and the levels still to take, so a player several levels short sees the whole road.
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
  fadedPointers?: Pick<TutorialStepConfig, "elementIds" | "elementActions"> & {
    /** What Lemu says instead, where the step's own words say it has no pointers. */
    description?: string;
    /** The pages its pointers stand on. */
    pages: string[];
    /**
     * The page whose way, from `getTutorialWay`, leads a player off `pages` back to the
     * pointers once nothing is left to assign.
     */
    wayPage: string;
    whileUnassigned: Pick<
      TutorialStepConfig,
      | "requiresGameMenu"
      | "gameMenuLead"
      | "gameMenuEntryPage"
      | "onEntryPage"
      | "sidebarDescription"
    >;
    /**
     * What Lemu says once nothing is left to assign, with or without pointers: only the
     * level is.
     */
    onceAssigned: Pick<TutorialStepConfig, "description" | "action" | "revealId">;
  };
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
    "Every shinobi loses a fight now and then. You'll be discharged for free when the timer runs out, or you can pay a little ryo to heal right away.",
  action: "Heal or wait, then we'll try again.",
  page: "/hospital",
  elementIds: ["tutorial-hospital-buttons"],
};

const starterLogbookEntry = `logbook-entry-${TUTORIAL_STARTER_QUEST_ID}`;
// The marker of the quest objective on the sector map, ahead of the map around it.
const sectorTargetElements = [TUTORIAL_OBJECTIVE_MARKER_ID, "tutorial-travel-sector"];
// What a story scene on the sector map points at, and the map it plays on.
const mapSceneTarget = {
  elementIds: ["tutorial-map-target"],
  revealId: "tutorial-travel-sector",
};
// A speaker's answers on the map: in the dialog they open, or under their words.
const sceneAnswers = {
  elementIds: ["tutorial-npc-answers", "tutorial-story-answers"],
  isInScene: true,
};
// Who speaks for the Bondkeeper Sanctuary, in the box of its lessons.
const bondkeeperElder = { name: "Bondkeeper elder", image: IMG_BONDKEEPER_ELDER };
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
// The same Level up button on the experience page, the profile and the dashboard, then the
// confirmation it opens.
export const levelUpTarget = {
  elementIds: [
    "tutorial-level-up-modal-proceed",
    "tutorial-level-up-experience",
    "tutorial-level-up-btn",
    "tutorial-level-up-dashboard",
  ],
  elementActions: { "tutorial-level-up-modal-proceed": "Tap Awesome! to level up." },
};
// The pointers a round of assigning and levelling brings back: Level up and its
// confirmation, the experience page's choice, then Assign XP, and the profile's Character
// tab, which holds Level up, from its other tabs; and the pages on its way.
const assignAndLevelUpPointers = {
  elementIds: [
    ...levelUpTarget.elementIds,
    ...assignElements,
    "tutorial-unassigned-stats",
    "tutorial-Character",
  ],
  elementActions: {
    ...levelUpTarget.elementActions,
    "tutorial-Character": "Open the Character tab.",
  },
  pages: ["/profile", "/profile/experience"],
  wayPage: "/profile/experience",
};
// The controls such a round points at on the experience page while experience is left: a
// level already earned, else the form's own.
const assignPagePointers = {
  elementActions: {
    ...levelUpTarget.elementActions,
    "tutorial-level-up-experience": "Tap Level up.",
    ...assignActions,
  },
  marks: assignMarks,
};
// The way to Assign XP in such a round, while experience is left to assign.
const assignExperienceWay = {
  requiresGameMenu: true,
  gameMenuLead: "Your experience waits under Assign XP in the game menu.",
  gameMenuEntryPage: "/profile/experience",
};

/** The player's level of a step's `levelGoal`, and the levels still to take. */
export const levelGoalProgress = (level: number, goal: number) => {
  const levelsLeft = goal - level;
  return `<b>Level ${level} of ${goal}</b>: ${levelsLeft} ${levelsLeft === 1 ? "level" : "levels"} to take.`;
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
      "Easy. It's only smoke, but it hits like the real thing, two tiles away on this grid. Pick an action below the field, then tap a tile to use it.",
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
    description: `Every move costs <b>Action Points</b> from this bar: you get 100 a turn, a step costs ${BASIC_MOVE_AP_COST} and a strike 20. There's no clock, and I'll call your first moves.`,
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
      "I drove it back, but it's circling round. Get next to it, and spend every Action Point striking before you end your turn.",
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
    chapter: "arrival",
    teaches: ["combat"],
    title: "Only smoke",
    wayLead:
      "Only smoke... and the masked one is long gone, after the pup. Still, you held your ground on your very first day. That earns a reward: it waits in the logbook on your <b>profile</b>.",
    // The win's result screen hands out the reward itself; Continue to the profile stays
    // the way to it should the claim not be ready there yet.
    afterFight: {
      description:
        "You held your ground. The courier got away. I’ll send a scout after the pup. Your quest <b>reward</b> is extra XP.",
      claimAction: "Tap Claim to collect your reward.",
      returnScene: {
        cast: ["lemu"],
        offers: "claim",
        says: "That was a smoke double. You earned this for breaking it.",
      },
      action: "Continue to your logbook to claim it.",
    },
    // The profile tells the beat again beside the Claim.
    description:
      "Only smoke... and the masked one is long gone. Still, you held your ground, and that earns a reward. Your <b>logbook</b> keeps your quests, and their rewards until you claim them.",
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
    chapter: "academy",
    title: "Unassigned experience",
    afterFight: {
      description: "Your new experience is ready to put into your stats.",
      action: "Tap Continue.",
      returnScene: {
        cast: ["lemu"],
        offers: "continue",
        says: "You held your ground. Did you hear those two yelps? I’ll send a scout after the pup while we get you ready.",
        reply: "Where do I start?",
      },
    },
    description:
      "That fight taught you something. Experience goes into the stats you choose, and new experience always shows up here.",
    action: "Tap Assign XP.",
    elementIds: ["tutorial-unassigned-stats"],
    page: TUTORIAL_ANY_PAGE,
    arrivesAt: "/profile/experience",
    requiresGameMenu: true,
    gameMenuLead: "Your new experience waits under Assign XP in the game menu.",
    needsUnassignedExperience: true,
  },
  {
    id: "combat-assign-form",
    chapter: "academy",
    title: "Choose your strengths",
    description:
      "How do you want to fight? Each path raises <b>Offence</b> (harder hits) and <b>Defence</b> (softer blows), plus two of the stats your techniques draw on. <b>Advanced</b> lets you place each point yourself later.",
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
    title: "Level up!",
    description:
      "That's enough for level 2, and more health, chakra and stamina with it. You'll need them.",
    action: "Tap Level up!, then Awesome!",
    ...levelUpTarget,
    page: "/profile/experience",
    advanceOn: "levelUp",
  },
  {
    id: "academy-building",
    chapter: "academy",
    title: "To the academy",
    wayLead:
      "Let’s finish our walk to the <b>Academy</b>. I’ll show you how to train while the scout follows the trail.",
    description:
      "Every building in Horizon has its use. Yours today is the <b>academy</b>.",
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
      says: "Two short yelps… Why did he stop at two? While the scout follows his tracks, you have three trials. Learn a jutsu, win an arena bout, then take a field mission. Let’s start at the Training Grounds.",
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
      "Courage got you through one fight. Skill will get you through the rest. Head back to the village for the <b>training grounds</b>.",
    description:
      "Shinobi grow a little every day, and the <b>training grounds</b> are where it happens.",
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
    chapter: "academy",
    title: "The Energy queue",
    description:
      "All spent! It refills over time, even while you're away, and in <b>Queue</b> mode you decide now what it trains next.",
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
      "There's your <b>Energy queue</b>. It trains Defence by itself as soon as your Energy refills, even while you sleep, so you never wait for it here. Remove an entry any time.",
    action: "Nothing to wait for: tap Next.",
    elementIds: ["tutorial-energy-queue", "tutorial-Stats"],
    elementActions: openStatsTab,
    page: "/traininggrounds",
    showNextButton: true,
  },
  {
    id: "tools-train-jutsu",
    chapter: "academy",
    title: "Your first jutsu",
    description:
      "Defence will train as your Energy refills. Spend a little ryo to learn <b>Sonic Slash</b>, a ranged strike.",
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
      "<b>Sonic Slash</b> is in your <b>training queue</b> and finishes there by itself. A new jutsu is equipped at once, so you can already use it in battle.",
    action: "No need to wait: tap Next.",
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
      "Sonic Slash is equipped. You can use it while it trains. Collect your reward here.",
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
    chapter: "tools",
    title: "Grow stronger",
    description:
      "Your trial paid out in experience, and it waits under <b>Assign XP</b> in the game menu. Your call this time: a specialization again, or <b>Advanced</b> to place each point yourself.",
    sidebarDescription:
      "Your trial paid out in experience, and it waits under <b>Assign XP</b>, in the <b>Notifications</b> at the top of the right sidebar. Your call this time: a specialization again, or <b>Advanced</b> to place each point yourself.",
    action: "Open Assign XP and spend your experience.",
    elementIds: ["tutorial-unassigned-stats"],
    page: TUTORIAL_ANY_PAGE,
    requiresGameMenu: true,
    gameMenuLead: "Your new experience waits under Assign XP in the game menu.",
    gameMenuEntryPage: "/profile/experience",
    onEntryPage: {
      description:
        "Your call this time: a specialization again, or <b>Advanced</b> to place each point yourself.",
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
    description:
      "Level 3 already! A <b>Level up</b> button shows on your profile and the experience page whenever you've earned one.",
    action: "Tap Level up! to take level 3.",
    ...levelUpTarget,
    page: TUTORIAL_ANY_PAGE,
    advanceOn: "levelUp",
  },
  {
    id: "tools-itemshop-building",
    chapter: "tools",
    title: "Item Shop",
    wayLead:
      "Jutsu aren't your only weapons. The village shop has the rest, and you know the way by now.",
    description:
      "Ninja tools let you strike from a distance, and the <b>item shop</b> keeps them.",
    action: "Tap Item shop.",
    elementIds: ["tutorial-itemshop"],
    page: "/village",
    arrivesAt: "/itemshop",
  },
  {
    id: "tools-buy-shuriken",
    chapter: "tools",
    title: "Shuriken",
    description:
      "Shuriken hit from a distance. Each throw uses one. They go straight into a free battle slot.",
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
      "That double took a lot of small hits. Let's see what a jutsu does! The village arena is the place to try.",
    description:
      "The <b>Battle Arena</b> has training opponents, as often as you like.",
    action: "Tap Battle Arena.",
    elementIds: ["tutorial-battlearena"],
    page: "/village",
    objectiveId: STARTER_QUEST_OBJECTIVES.arena,
    arrivesAt: "/battlearena",
  },
  {
    id: "arena-enter",
    chapter: "tools",
    title: "Your second trial",
    description:
      "I've picked the <b>Academy Dummy</b> for you in <b>Arena</b>. Auto combat stays off while you train with me: you strike with your own hands.",
    action: "Tap the Fight button.",
    elementIds: [
      "tutorial-battlearena-challenge-ai-enter",
      "tutorial-battlearena-mode-Arena",
      "tutorial-battlearena-tab-Arena",
    ],
    elementActions: {
      "tutorial-battlearena-mode-Arena": "Open Arena.",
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
    chapter: "tools",
    teaches: ["items"],
    title: "Refuel",
    wayLead:
      "Well fought! Fights spend <b>Stamina</b> on strikes and <b>Chakra</b> on jutsu. Both recover slowly by themselves. Ramen restores some of each right away.",
    description:
      "A small bowl costs a few ryo and restores some Stamina and Chakra. Remember this counter after a hard fight.",
    action: "Order a bowl of ramen.",
    elementIds: ["tutorial-ramen-menu"],
    page: "/ramenshop",
    advanceOn: "buyRamen",
  },
  // Chapter 4: The Missing Pup
  {
    id: "mission-brief",
    companions: ["lemu"],
    chapter: "mission",
    title: "A real mission",
    worldVisit: {
      page: "/academy",
      cast: ["lemu"],
    },
    wayLead: "A scout just ran into the <b>academy</b>. Someone has seen the pup!",
    description: "The scout found the pup. Take the mission and we’ll go after him.",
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
      "The ridge lies beyond the walls, out in the wide world of Seichi. Your travel map shows this sector and the whole globe; its header menu holds the rest.",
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
    description:
      "I've marked the ridge on the <b>Global</b> map, which opens turned towards it. Trips take a moment: watch the timer while you travel. I'm right behind you.",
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
    description: (
      <>
        Two yelps! There’s the pup. The <b>masked courier</b> will fight when you reach
        them.
      </>
    ),
    action: "Tap the highlighted hex.",
    elementIds: sectorTargetElements,
    page: "/travel",
    relatedValue: TUTORIAL_STARTER_QUEST_ID,
    objectiveId: STARTER_QUEST_OBJECTIVES.pup,
    fightOpening: {
      title: "The masked one",
      lead: "That’s the courier we saw in Horizon, and the pup is cornered behind them. Whoever sent this courier, they won't get it. Drive them off!",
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
      "Easy, little one. You’re safe. His collar’s scorched violet, just like the metal the courier dropped. Let’s get him home.",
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
    companions: ["lemu", "pup"],
    chapter: "mission",
    title: "Level 4",
    description:
      "Your first mission paid well. No pointers this time: spend your experience as you see fit and take level 4. One more after that, and you're ready for the Genin exam.",
    action: "Assign your experience, then level up.",
    fadedPointers: {
      ...assignAndLevelUpPointers,
      description:
        "Let me show you the way once more: spend your experience under <b>Assign XP</b>, then take level 4 with the <b>Level up</b> button.",
      whileUnassigned: {
        ...assignExperienceWay,
        sidebarDescription:
          "Let me show you the way once more: your experience waits under <b>Assign XP</b>, in the <b>Notifications</b> at the top of the right sidebar. Spend it, then take level 4.",
        onEntryPage: {
          description:
            "Spend your experience as you see fit: a specialization, or <b>Advanced</b> to place each point yourself. Then take level 4.",
          action: "Assign your experience, then level up to level 4.",
          ...assignPagePointers,
        },
      },
      onceAssigned: {
        description: "Experience spent. Let's take level 4.",
        action: "Tap Level up to take level 4.",
        revealId: "tutorial-level-up-experience",
      },
    },
    revealId: "tutorial-stats-distribution",
    page: TUTORIAL_ANY_PAGE,
    advanceOn: "levelUp",
  },
  // Chapter 5: Bondkeepers
  {
    id: "bond-travel-wake",
    companions: ["lemu", "pup"],
    chapter: "bond",
    title: "Bring it home",
    trail: "Bring the pup to Wake Island",
    wayLead:
      "Look at its collar tag: it's from the Bondkeeper Sanctuary on <b>Wake Island</b>. Open your map, and let's take it home.",
    description:
      "Its tag says <b>Wake Island</b>, a short trip from here: neutral ground every village shares, and where your Genin exam is held.",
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
      "Wake Island! Smell that sea air? You can explore its buildings just like at home.",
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
    description:
      "The Bondkeepers care for the island's creatures, and pair them with shinobi they trust. The pup already knows the way.",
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
      says: `I know that tag. ${BONDKEEPER_SIGNAL.description} You understood him! Come here, little one.`,
    },
    speaker: bondkeeperElder,
    description:
      "I know that tag. Come here, little one. Let’s see whether you remember my whistle.",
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
    description: `${BONDKEEPER_SIGNAL.description} Your <b>first bond is free</b>.`,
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
        "A companion of your own, then! First, its <b>species</b>. It decides how far your companion can grow: some have a fixed potential, others reveal theirs once you are bonded.",
      "tutorial-pet-paletteIndex":
        "Now its <b>colours</b>. From here on you only decide how it looks, so pick what you like.",
      "tutorial-pet-characteristicIndex":
        "Every companion has something you know it by. What is yours known for?",
      "tutorial-pet-auraIndex":
        "Last of its looks, its <b>aura</b>: the light that follows it.",
      "tutorial-pet-continue": "A fine choice.",
      "tutorial-pet-identity":
        "I can picture it already. What will you call it, and is it male or female? Its portrait will show it.",
      "tutorial-pet-meet":
        "Then it is ready to meet you. The bond is free, and its portrait is painted while you go on.",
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
      "I asked you to get between them. You stayed until he was home. You’ve passed all three trials. Keep quiet about this sliver. I’ll take it to the archives myself.",
    action: "Answer me to complete the Academy Trials.",
    page: TUTORIAL_ANY_PAGE,
    relatedValue: TUTORIAL_STARTER_QUEST_ID,
    objectiveId: STARTER_QUEST_OBJECTIVES.debrief,
    advanceOn: "questDialog",
  },
  {
    id: "genin-level-up",
    chapter: "genin",
    title: "Level 5",
    description: `The Genin exam asks for level ${GENIN_EXAM_LEVEL}. Spend your experience on the stats you want, then take the levels it covers.`,
    action: `Assign your experience and reach level ${GENIN_EXAM_LEVEL}.`,
    levelGoal: GENIN_EXAM_LEVEL,
    // Express Trials start here at level 1, with all of it unassigned and none of the
    // rounds before that show where it waits and where the Level up button is, so they
    // are pointed the way from the start, on the experience page they land on.
    fadedPointers: {
      ...assignAndLevelUpPointers,
      whileUnassigned: {
        ...assignExperienceWay,
        gameMenuLead: `The Genin exam asks for level ${GENIN_EXAM_LEVEL}. Your experience waits under <b>Assign XP</b> in the game menu.`,
        sidebarDescription: `The Genin exam asks for level ${GENIN_EXAM_LEVEL}. Your experience waits under <b>Assign XP</b>, in the <b>Notifications</b> at the top of the right sidebar: spend it on the stats you want, then take the levels it covers.`,
        onEntryPage: {
          description: `The Genin exam asks for level ${GENIN_EXAM_LEVEL}. Spend your experience first: a specialization, or <b>Advanced</b> to place each point yourself. Then tap <b>Level up</b> for each level.`,
          action: "Tap a specialization, then its Assign button.",
          ...assignPagePointers,
        },
      },
      onceAssigned: {
        description: `Experience spent. On to level ${GENIN_EXAM_LEVEL}!`,
        action: `Tap Level up until you reach level ${GENIN_EXAM_LEVEL}.`,
        revealId: "tutorial-level-up-experience",
      },
    },
    revealId: "tutorial-stats-distribution",
    page: TUTORIAL_ANY_PAGE,
    advanceOn: "levelUp",
  },
  // Chapter 7: The Genin Exam
  {
    id: "exam-walk",
    chapter: "exam",
    title: "The exam hall",
    wayLead: `Level ${GENIN_EXAM_LEVEL}! The proctor’s waiting on Wake Island. Your map marks the exam hall.`,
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
    elementIds: sectorTargetElements,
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
      "The clone took this round; every Genin has lost one. Spend all your Action Points each turn and use your strongest move when it's ready. Running low? Have some ramen first.",
    action: "Tap the proctor's clone when you are ready.",
    ...mapSceneTarget,
    scenePage: "/travel",
    mapScene: {
      cast: ["proctor", "clone"],
      offers: "fight",
      says: "I’ll keep your slip here. Face my clone when you’re ready.",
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
    description: "You passed. The proctor’s handing you the pen.",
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
      "Think about who you’d like beside you on a mission. You can also choose by the setting or the elements a village bloodline boosts.",
    action: "Talk to the proctor to choose your village.",
    ...sceneAnswers,
    scenePage: "/travel",
    mapScene: {
      cast: ["proctor"],
      offers: "answer",
      says: "Take your time. Which village will you call home?",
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
    description: "Take your slip from the proctor and I’ll show you the way.",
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
    description: (
      <>
        Every new Genin reports to their village&apos;s mission hall, at the{" "}
        <MapPin className="inline-block h-4 w-4 text-red-500" /> marker.
      </>
    ),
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
          Welcome home! Your captain’s by the mission hall. Walk to the{" "}
          <MapPin className="inline-block h-4 w-4 text-red-500" /> marker to report for
          duty.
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
    description:
      "The captain has your headband. Claim your Genin rank and I’ll tie it for you.",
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
    chapter: "exam",
    teaches: ["your Dashboard and daily streak"],
    title: "Your Dashboard",
    wayLead:
      "One last stop: the <b>Dashboard</b> on your profile, which gathers everything waiting for you each day.",
    description:
      "This Dashboard is home base: <b>Right now</b> lists everything waiting for you today. Check your daily streak here.",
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
