import {
  ERRANDS_PER_DAY,
  MISSION_HALL_SOLO_QUEST_TYPES,
  type StoryNavigationLevel,
  TD_DAILY_WAVES,
} from "@/drizzle/constants";
import type { Quest } from "@/drizzle/schema";
import {
  canCountOutlawCrimes,
  getActiveObjective,
  isQuestComplete,
  requiredJutsuClassification,
} from "@/libs/objectives";
import type { StoryDockItem } from "@/libs/storyGuidance";
import {
  COLLAPSED_TARGET_ACTIONS,
  missionRouteTargetId,
  TUTORIAL_OBJECTIVE_MARKER_ID,
} from "@/libs/tutorial";
import {
  assignCombatStatsAction,
  levelUpTarget,
  specializationAssignActions,
  specializationElements,
} from "@/libs/tutorialSteps";
import { getTutorialWay } from "@/libs/tutorialWay";
import type { UserWithRelations } from "@/routers/profile";
import type { QuestTrackerType } from "@/validators/objectives";

/**
 * How a story objective is done: the page it is done on, what Lemu says of it, the one
 * thing to do, and the controls on that page a lesson points at, most specific first.
 */
export type StoryObjectiveGuide = {
  page: string;
  how: string;
  action: string;
  targets: string[];
};

/**
 * Tasks that depend on the Mission Hall. Any solo assignment occupies
 * the slot until claimed, even when it will not increment the chapter's counter.
 */
export const MISSION_HALL_COUNT_TASKS: readonly string[] = [
  "errands_total",
  "d_missions_total",
  "c_missions_total",
  "medical_experience_gained",
];

/**
 * What the story is waiting on right now: the chapter quest's current objective, or, while
 * that objective counts Mission Hall quests and one of them runs, that quest's own next
 * objective. Undefined while nothing is open or the objective is answered where it is told.
 */
export const getStoryObjectiveFocus = (
  user: {
    userQuests?:
      | {
          questId: string;
          completed?: number;
          endAt?: Date | string | null;
          quest: Quest;
        }[]
      | null;
    questData?: QuestTrackerType[] | null;
    isOutlaw?: boolean;
  },
  chapterQuestId: string,
): StoryObjectiveFocus | undefined => {
  const chapter = getOpenObjective(user, chapterQuestId);
  if (!chapter) return undefined;
  if (MISSION_HALL_COUNT_TASKS.includes(chapter.objective.task)) {
    const running = user.userQuests?.find(
      (entry) =>
        !entry.endAt &&
        !entry.completed &&
        MISSION_HALL_SOLO_QUEST_TYPES.includes(entry.quest.questType),
    );
    if (running) {
      const assignment = getOpenObjective(user, running.questId);
      return assignment && { ...assignment, countsFor: chapter };
    }
  }
  return chapter;
};

/** A quest's next unfinished objective, with its guide and its progress. */
const getOpenObjective = (
  user: Parameters<typeof getStoryObjectiveFocus>[0],
  questId: string,
): StoryObjectiveFocus | undefined => {
  const entry = user.userQuests?.find(
    (e) => e.questId === questId && !e.endAt && !e.completed,
  );
  const tracker = user.questData?.find((t) => t.id === questId);
  if (!entry || !tracker || tracker.failed) return undefined;
  // An unchosen branch can stay unfinished even after the player has won the quest.
  const objective = entry.quest.consecutiveObjectives
    ? getActiveObjective(entry.quest, tracker)
    : entry.quest.content.objectives.find(
        (o) => !tracker.goals.find((goal) => goal.id === o.id)?.done,
      );
  if (!objective) {
    if (!isQuestComplete(entry.quest, tracker)) return undefined;
    return {
      questId,
      questName: entry.quest.name,
      objective: { id: "claim", task: "claim" },
      guide: undefined,
      isClaimable: true,
    };
  }
  const guideTask = canCountOutlawCrimes(objective, user.isOutlaw)
    ? "d_crimes_total"
    : objective.task;
  const blockedReason =
    user.isOutlaw &&
    (guideTask === "d_missions_total" || guideTask === "c_missions_total")
      ? `This goal counts village ${guideTask === "d_missions_total" ? "D" : "C"}-rank missions, including earlier ones. The Crimes Board keeps a separate record.`
      : undefined;
  const guide = blockedReason
    ? undefined
    : getStoryObjectiveGuide(guideTask, user.isOutlaw);
  const classification = requiredJutsuClassification(objective);
  const goal = tracker.goals.find((g) => g.id === objective.id);
  // Where its location objectives were placed for this player, else where the quest puts them.
  const sector = goal?.sector ?? ("sector" in objective ? objective.sector : undefined);
  const target =
    "value" in objective && typeof objective.value === "number" ? objective.value : 0;
  return {
    questId,
    questName: entry.quest.name,
    objective: {
      id: objective.id,
      task: objective.task,
      description: objective.description,
      sector: typeof sector === "number" ? sector : undefined,
    },
    questDescription: entry.quest.description,
    blockedReason,
    guide:
      guide && classification
        ? {
            ...guide,
            how: `Learn a new ${classification} jutsu or evolve a jutsu into one. Extra levels don't count.`,
            action: `Learn a ${classification} jutsu at the Training Grounds.`,
          }
        : guide,
    progress:
      target > 1 ? { value: Math.min(goal?.value ?? 0, target), target } : undefined,
  };
};

/** The objective story guidance is about, and how it is done. */
export type StoryObjectiveFocus = {
  questId: string;
  questName: string;
  objective: { id: string; task: string; description?: string | null; sector?: number };
  questDescription?: string | null;
  guide: StoryObjectiveGuide | undefined;
  blockedReason?: string;
  /** Counted objectives, such as two missions. */
  progress?: { value: number; target: number };
  /** The waiting chapter objective while a solo Mission Hall assignment occupies the slot. */
  countsFor?: StoryObjectiveFocus;
  /** The selected route is complete and its reward is waiting. */
  isClaimable?: boolean;
};

/** The card and spotlight share the next control on the way to a level or chapter objective. */
export const getStoryGuides = (
  user:
    | Pick<
        NonNullable<UserWithRelations>,
        "userQuests" | "questData" | "sector" | "village" | "isOutlaw"
      >
    | undefined,
  item: StoryDockItem | null,
  pathname: string,
  {
    isWorldCentric,
    hasErrandOffer,
  }: { isWorldCentric?: boolean; hasErrandOffer?: boolean } = {},
) => {
  const guides = {
    item,
    pathname,
    levelGuide: getStoryLevelGuide(item, pathname),
    guidance: undefined,
  };
  if (!user || item?.kind !== "chapterActive") return guides;
  const focus = getStoryObjectiveFocus(user, item.questId);
  if (!focus) return guides;
  const depth = getStoryGuideDepth(item.navigation);
  // An officer can offer an errand on the foreground map after the Hall closes.
  if (hasErrandOffer && focus.objective.task === "errands_total" && focus.guide)
    return {
      ...guides,
      guidance: {
        focus: {
          ...focus,
          guide: { ...focus.guide, action: "Draw a random errand." },
        },
        depth,
        way: undefined,
        targets: [missionHallAccept],
      },
    };
  // A spot in another sector is reached over the Global map first.
  const destination = focus.objective.sector;
  const isElsewhere =
    focus.guide?.page === "/travel" &&
    destination !== undefined &&
    destination !== user.sector;
  const way = !(focus.guide && depth.points)
    ? undefined
    : isElsewhere && pathname === "/travel"
      ? {
          elementIds: ["tutorial-Global"],
          action: `Travel to sector ${destination} on the Global map.`,
          lead: `Its spot is in sector <b>${destination}</b>. The <b>Global</b> map takes you there.`,
          isInGameMenu: false,
          href: `/travel?sector=${destination}`,
        }
      : getTutorialWay({
          page: focus.guide.page,
          isOutlaw: user.isOutlaw,
          isWorldCentric,
          pathname,
          sector: user.sector,
          village: user.village,
          hasUnassignedExperience: false,
        });
  // A finished Mission Hall quest is claimed from its own entry, wherever the page lists it.
  // Opening Global removes the tab's target. A light ring can replay on the map itself.
  const targets = focus.isClaimable
    ? [`logbook-entry-${focus.questId}`]
    : depth.points === "light" && way?.elementIds.includes("tutorial-Global")
      ? [...way.elementIds, "tutorial-global-map"]
      : (way?.elementIds ?? focus.guide?.targets ?? []);
  // Prefer this assignment's route button when the map offers one, including for hand-in.
  // Ordinary errands and hideouts still use the objective marker or the logbook.
  const onMissionMap =
    pathname === "/travel" &&
    focus.countsFor &&
    (focus.guide?.page === "/travel" || focus.isClaimable);
  return {
    ...guides,
    guidance: {
      focus,
      depth,
      way,
      targets: onMissionMap
        ? [missionRouteTargetId(focus.questId), ...targets]
        : targets,
    },
  };
};

/**
 * Guide the player through Assign XP or Level up when it takes priority over a chapter.
 * Other dock items use their own controls.
 */
export const getStoryLevelGuide = (item: StoryDockItem | null, pathname: string) => {
  if ((item?.kind !== "levelUp" && item?.kind !== "assignXp") || !item.chapter)
    return undefined;
  const isAssigning = item.kind === "assignXp";
  const way = getTutorialWay({
    page: EXPERIENCE_PAGE,
    pathname,
    // The way to the experience page runs through menus alone, wherever the player stands.
    sector: undefined,
    village: undefined,
    hasUnassignedExperience: isAssigning,
  });
  // When the player switches tabs, point back to the one holding the control.
  const pageIds = isAssigning
    ? [...specializationElements, "tutorial-Simple"]
    : [...levelUpTarget.elementIds, "tutorial-Character"];
  return {
    way,
    targets:
      // A collapsed notification keeps its layout box as the list animates shut.
      isAssigning && way
        ? ["tutorial-open-notifications", ...way.elementIds]
        : [...new Set([...pageIds, ...(way?.elementIds ?? [])])],
    /** What to press now, by the control the spotlight found. */
    getAction: (pointedId: string | undefined) =>
      (pointedId && LEVEL_ACTIONS[pointedId]) ||
      way?.action ||
      (isAssigning ? assignCombatStatsAction : "Tap Level up!"),
  };
};

const EXPERIENCE_PAGE = "/profile/experience";

const LEVEL_ACTIONS: Partial<Record<string, string>> = {
  ...levelUpTarget.elementActions,
  ...specializationAssignActions,
  ...COLLAPSED_TARGET_ACTIONS,
  "tutorial-Simple": "Open the Simple tab.",
  "tutorial-Character": "Open the Character tab.",
};

/** The guide for an objective's task, or undefined for a task done where it is told. */
export const getStoryObjectiveGuide = (task: string | undefined, isOutlaw = false) => {
  const guide = task ? GUIDES[task] : undefined;
  if (!guide || !isOutlaw) return guide;
  if (task === "errands_total")
    return { ...guide, action: "Take an errand at the Crimes Board." };
  if (task === "medical_experience_gained")
    return { ...guide, action: "Open the Crimes Board and choose Missions → Medical." };
  return guide;
};

/**
 * How much of a guide a chapter's navigation level shows: the full lesson, pointing at every
 * control on the way so the player learns it (G3); its words with a way there and a brief
 * ring on the next control (G2); its words alone (G1); or nothing beyond the objective (G0).
 */
export const getStoryGuideDepth = (navigation: StoryNavigationLevel | undefined) => ({
  explains: navigation === "G3" || navigation === "G2" || navigation === "G1",
  linksPage: navigation === "G2",
  points:
    navigation === "G3"
      ? ("full" as const)
      : navigation === "G2"
        ? ("light" as const)
        : undefined,
});

const missionHallAccept = "tutorial-missionhall-accept";

const GUIDES: Partial<Record<string, StoryObjectiveGuide>> = {
  errands_total: {
    page: "/missionhall",
    how: `Each errand pays ryo and a little experience. You can run ${ERRANDS_PER_DAY} a day.`,
    action: "Take an errand at the Mission Hall.",
    targets: [missionHallAccept, "tutorial-missionhall-errand"],
  },
  d_crimes_total: {
    page: "/missionhall",
    how: "Claim each D-rank crime. Earlier crimes count separately from village missions.",
    action: "Choose Missions → D-rank at the Crimes Board.",
    targets: [missionHallAccept, "tutorial-missionhall-crime-d"],
  },
  d_missions_total: {
    page: "/missionhall",
    how: "D-rank missions pay more than errands and ask a little more of you.",
    action: "Take a D-rank mission at the Mission Hall.",
    targets: [missionHallAccept, "tutorial-missionhall-mission-d"],
  },
  c_missions_total: {
    page: "/missionhall",
    how: "Earlier village C-rank missions count. Claim each mission’s reward. Crimes are tracked separately.",
    action: "Choose Missions → C-rank at the Mission Hall for a random job.",
    targets: [missionHallAccept, "tutorial-missionhall-mission-c"],
  },
  bank_deposit: {
    page: "/bank",
    how: "Ryo in the bank can't be stolen when you lose a fight, and it earns a little interest every day.",
    action: "Deposit ryo at the bank.",
    targets: ["tutorial-bank-deposit"],
  },
  send_message: {
    page: "/tavern",
    how: "Check the channel before you post. A hello is enough. Keep the details of the case to yourself.",
    action: "Post a message in the tavern.",
    targets: ["tutorial-conversation-composer"],
  },
  minutes_training: {
    page: "/traininggrounds",
    how: "Timed training continues offline. Minutes count when you collect gains. Masteries and Elements can run together.",
    action: "Choose an interval and tap a skill at the Training Grounds.",
    targets: [],
  },
  jutsus_mastered: {
    page: "/traininggrounds",
    how: "A new jutsu counts when its training starts, even from the queue. Evolution counts too. Extra levels don’t.",
    action: "Tap a technique under Jutsu. Check for Learn in the title.",
    targets: [],
  },
  tower_defense_duty: {
    page: "/towerDefense",
    how: `Clear ${TD_DAILY_WAVES} waves in one regular run. From wave 1, reach wave ${TD_DAILY_WAVES + 1}. Short runs can earn scrolls without paying duty.`,
    action: "Earn the next duty reward at the Guard Hall.",
    targets: [],
  },
  roll_element: {
    page: "/profile?tab=character",
    how: "Your primary element awakens automatically when you become a Genin. If you are still a Student, finish your Genin exam first. No paid re-roll is needed.",
    action:
      "See usable elements under Profile → Character → Stats → Elemental Proficiency.",
    targets: ["tutorial-Character"],
  },
  arena_kills: {
    page: "/battlearena",
    how: "Training and Sparring are separate modes. You can beat the same opponent more than once.",
    action: "Open Arena under Battle Arena. For a rematch, tap Go Again.",
    targets: [],
  },
  spars_won: {
    page: "/battlearena",
    how: "Only wins under Normal rules count. You can challenge the same partner again.",
    action:
      "In Battle Arena, open Sparring. Leave Ranked rules off and tap Challenge, or accept a Normal rules invitation.",
    targets: [],
  },
  equip_item: {
    page: "/items",
    how: "Armor and weapons count, even if already equipped. Thrown tools and keystones don’t.",
    action: "Check your gear in Items. Missing a piece? Try the Item Shop.",
    targets: [],
  },
  choose_occupation: {
    page: "/occupation",
    how: "Your current trade counts. Check what each job needs and how long you’ll have to wait to switch.",
    action: "In Jobs → Occupation, pick Select, Confirm Selection, then Choose.",
    targets: [],
  },
  job_contract_completed: {
    page: "/occupation",
    how: "Earlier work counts, even in another trade. Hunting quests count too. For crafters, a recipe showing EXP counts when it starts, even from the queue.",
    action:
      "Finish gathering at a field site, claim a Gathering quest, win a contract’s final hunt or earn crafting experience.",
    targets: [],
  },
  join_clan: {
    page: "/clanhall",
    how: "Membership or a new request counts. An earlier pending request alone won’t. In The Cold Trail, Go solo leaves pending requests open.",
    action:
      "In Clan Hall, open a clan or faction with a leader and use Requests → Send Request.",
    targets: [],
  },
  cook_meal: {
    page: "/home?panel=kitchen",
    how: "Grow crops on your Farm or buy them at the Auction House. A queued meal counts when cooking starts. Keep a finished meal for your companion.",
    action: "In Home → Kitchen, choose a recipe and tap Start cooking or Queue meal.",
    targets: [],
  },
  feed_pet: {
    page: "/profile?tab=pet",
    how: "Pick a companion with a finished appearance for its current rank and a finished meal. Check its timer or collect its return in Tasks. First adoption is free on Wake Island.",
    action: "Open Profile → Pet → Care. Choose a meal and confirm Feed one meal.",
    targets: [],
  },
  chakra_storm_scout: {
    page: "/chakraStorm",
    how: "Only the daily payout counts. Reach the target in one regular run. Pause → Give up works after that. Already paid? Reload your logbook first. An earlier report resets at midnight UTC.",
    action: "At the Scout Post, tap Begin scouting in any unlocked region.",
    targets: [],
  },
  medical_experience_gained: {
    page: "/missionhall",
    how: "Solve a case and claim the reward. You can repeat it. Medical XP from healing with chakra also counts.",
    action: "Open the Mission Hall and choose Missions → Medical.",
    targets: [],
  },
  move_to_location: {
    page: "/travel",
    how: "Its spot is marked on your map. Walk there.",
    action: "Walk to the marked spot on the map.",
    targets: [TUTORIAL_OBJECTIVE_MARKER_ID],
  },
  collect_item: {
    page: "/travel",
    how: "If a timer starts, stay on the tile until the logbook confirms collection. Leaving early resets the timer.",
    action: "Walk to the marked spot on the map.",
    targets: [TUTORIAL_OBJECTIVE_MARKER_ID],
  },
  deliver_item: {
    page: "/travel",
    how: "Take it to the spot marked on your map.",
    action: "Walk to the marked spot on the map.",
    targets: [TUTORIAL_OBJECTIVE_MARKER_ID],
  },
  defeat_opponents: {
    page: "/travel",
    how: "Your target is marked on the map. The fight starts when you reach it.",
    action: "Walk to the marked target on the map.",
    targets: [TUTORIAL_OBJECTIVE_MARKER_ID],
  },
};
