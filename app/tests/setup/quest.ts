import { BLACKSTEEL_CHAPTERS, MasteryNames, type QuestType } from "@/drizzle/constants";
import type { getNewTrackers } from "@/libs/quest";
import type { RewardChoiceOwnership } from "@/libs/rewardChoice";
import {
  QuestTracker,
  WinChakraStorm,
  WinKessenChallenge,
  WinSilentBlade,
  WinTowerDefense,
} from "@/validators/objectives";

/**
 * In-memory quest definition. `overrides` replaces quest columns; its `content` is merged into
 * the default envelope.
 */
export const trackerQuest = (
  id: string,
  objectives: object[],
  questType: QuestType = "daily",
  { content, ...overrides }: { content?: object } & Record<string, unknown> = {},
) => ({
  id,
  name: `Quest ${id}`,
  questType,
  hidden: false,
  consecutiveObjectives: false,
  maxAttempts: 100,
  maxCompletes: 100,
  requiredVillage: null,
  requiredBloodlineId: null,
  prerequisiteQuestId: null,
  requiredLevel: null,
  requiredFarmingLevel: 0,
  maxLevel: null,
  medicalRank: null,
  huntingRank: null,
  gatheringRank: null,
  endsAt: null,
  ...overrides,
  content: {
    objectives,
    reward: {},
    sceneBackground: "",
    sceneCharacters: [],
    ...content,
  },
});

type TrackerQuest = ReturnType<typeof trackerQuest>;

/** Two pages at a home resident, followed by an errand count away from the conversation. */
export const letterQuest = () =>
  trackerQuest(
    "letter",
    [
      {
        id: "open",
        task: "dialog",
        description: "For <b>your eyes only</b>.",
        nextObjectiveId: [{ text: "Turn it over", nextObjectiveId: "read" }],
      },
      {
        id: "read",
        task: "dialog",
        description: "A signature.",
        nextObjectiveId: [{ text: "Take the case", nextObjectiveId: "work" }],
      },
      { id: "work", task: "errands_total", value: 3, nextObjectiveId: "note" },
      {
        id: "note",
        task: "dialog",
        description: "Three signed slips.",
        nextObjectiveId: [{ text: "File them", nextObjectiveId: "end" }],
      },
      { id: "end", task: "win_quest" },
    ],
    "starter",
    {
      consecutiveObjectives: true,
      content: {
        postDialogue: {
          topics: ["open", "read"].map((objectiveId) => ({
            objectiveId,
            greetings: [
              {
                villageId: "v1",
                anchor: "academy.tutor",
                line: objectiveId === "open" ? "A sealed letter." : "Check the back.",
              },
            ],
          })),
        },
      },
    },
  );

/**
 * Fresh tracker state with independent quest rows and optional persisted progress. A
 * `{ quest, ...row }` entry overrides that history row; `overrides` replaces user fields.
 */
export const trackerUser = (
  quests: Array<TrackerQuest | ({ quest: TrackerQuest } & Record<string, unknown>)>,
  questData: unknown[] = [],
  overrides: object = {},
) =>
  ({
    userId: "u1",
    level: 50,
    rank: "JONIN",
    role: "USER",
    villageId: "v1",
    isOutlaw: false,
    bloodlineId: null,
    medicalExperience: 0,
    huntingExperience: 0,
    gatheringExperience: 0,
    craftingExperience: 0,
    farmingExperience: 0,
    sector: 1,
    village: { id: "v1", sector: 1 },
    activeWars: [],
    completedQuests: [],
    dailyMissions: 0,
    senseiId: null,
    questData,
    userQuests: quests.map((entry) => {
      const { quest, ...row } = "quest" in entry ? entry : { quest: entry };
      return {
        id: `uq-${quest.id}`,
        questId: quest.id,
        completed: 0,
        previousAttempts: 0,
        previousCompletes: 0,
        quest,
        ...row,
      };
    }),
    ...overrides,
  }) as unknown as Parameters<typeof getNewTrackers>[0];

/** A tower defense challenge objective at sector 5, position [3, 4]. */
export const trackerChallengeObjective = (id: string) =>
  WinTowerDefense.parse({
    id,
    task: "win_tower_defense",
    sector: 5,
    longitude: 3,
    latitude: 4,
    startWave: 21,
    waves: 5,
    enemyHealth: 150,
    enemyDamage: 80,
  });

/** A Chakra Storm challenge objective at sector 5, position [3, 4]. */
export const trackerStormObjective = (id: string) =>
  WinChakraStorm.parse({
    id,
    task: "win_chakra_storm",
    sector: 5,
    longitude: 3,
    latitude: 4,
    stage: "akasumi",
    surviveMinutes: 3,
  });

/** A Silent Blade contract objective at sector 5, position [3, 4]. */
export const trackerBladeObjective = (id: string) =>
  WinSilentBlade.parse({
    id,
    task: "win_silent_blade",
    sector: 5,
    longitude: 3,
    latitude: 4,
    region: "akikaze",
    contract: 3,
    ghost: true,
  });

/** A Kessen Duel at the Table objective at sector 5, position [3, 4]. */
export const trackerKessenObjective = (id: string) =>
  WinKessenChallenge.parse({
    id,
    task: "win_kessen_challenge",
    sector: 5,
    longitude: 3,
    latitude: 4,
    npcKey: "kimiko",
    tier: "CHUNIN",
  });

/** Player holding one repeatable quest, for the reward calculators. */
export const rewardUser = (content: object, questType: QuestType = "mission") =>
  trackerUser([
    trackerQuest("q1", [], questType, {
      name: "Quest",
      maxAttempts: 10,
      maxCompletes: 10,
      content,
    }),
  ]);

/** Reward-choice ownership holding only the supplied content ids. */
export const rewardOwnership = (
  owned: Partial<
    Record<keyof Omit<RewardChoiceOwnership, "hasSageMode">, string[]>
  > = {},
  hasSageMode = false,
): RewardChoiceOwnership => ({
  jutsuIds: new Set(owned.jutsuIds),
  bloodlineIds: new Set(owned.bloodlineIds),
  badgeIds: new Set(owned.badgeIds),
  sageModeIds: new Set(owned.sageModeIds),
  hasSageMode,
});

/** Find an objective result without duplicating traversal in every tracker suite. */
export const trackerGoal = (
  result: Pick<ReturnType<typeof getNewTrackers>, "trackers">,
  questId: string,
  objectiveId: string,
) =>
  result.trackers
    .find((tracker) => tracker.id === questId)
    ?.goals.find((goal) => goal.id === objectiveId);

export const trackerGoalValue = (
  result: Pick<ReturnType<typeof getNewTrackers>, "trackers">,
  questId: string,
  objectiveId: string,
) => trackerGoal(result, questId, objectiveId)?.value;

/**
 * Trackers sorted by id without startAt. Trackers that are not persisted yet are built
 * on every read, so two reads stamp different start times.
 */
export const comparableTrackers = <T extends { id: string; startAt?: string }>(
  trackers: T[] | null | undefined,
) =>
  trackers
    ?.map(({ startAt: _startAt, ...tracker }) => tracker)
    .sort((a, b) => a.id.localeCompare(b.id));

/** The Cold Trail after choosing to apply, before sending a request. */
export const coldTrailUser = (
  id: string = BLACKSTEEL_CHAPTERS.find((chapter) => chapter.chapter === 12)!.questId,
) => {
  const quest = trackerQuest(
    id,
    [
      {
        id: "d3",
        task: "dialog",
        description: "Ask a clan?",
        nextObjectiveId: [
          { text: "Apply", nextObjectiveId: "c4" },
          { text: "Alone", nextObjectiveId: "d4" },
        ],
      },
      { id: "c4", task: "join_clan", value: 1, nextObjectiveId: "d4" },
      {
        id: "d4",
        task: "dialog",
        description: "Which tin?",
        nextObjectiveId: [{ text: "Check the lids", nextObjectiveId: "w1" }],
      },
      { id: "w1", task: "win_quest" },
    ],
    "starter",
    {
      consecutiveObjectives: true,
      successDescription: "You found it.",
      content: { reward: { reward_exp: 3750 } },
    },
  );
  const goals = [
    { id: "d3", done: true, collected: true, selectedNextObjectiveId: "c4" },
    { id: "c4", done: false, value: 0, selectedNextObjectiveId: "d4" },
    { id: "d4" },
    { id: "w1" },
  ];
  return trackerUser(
    [
      { quest, endAt: null, userId: "u1", startedAt: new Date() },
      { quest: trackerQuest("tier", [], "tier"), endAt: null },
    ],
    [QuestTracker.parse({ id, goals })],
    {
      status: "AWAKE",
      updatedAt: new Date(),
      earnedExperience: 0,
      clanId: null,
      ...Object.fromEntries(MasteryNames.map((name) => [name, 0])),
    },
  );
};

/** An outlaw who left the village with two C missions on record and patrol duty open. */
export const activeDutyUser = () => {
  const id = BLACKSTEEL_CHAPTERS.find((chapter) => chapter.chapter === 14)!.questId;
  const quest = trackerQuest(
    id,
    [
      {
        id: "d1",
        task: "dialog",
        description: "Which book?",
        nextObjectiveId: [
          { text: "Patrols", nextObjectiveId: "c1" },
          { text: "Medics", nextObjectiveId: "c1b" },
        ],
      },
      { id: "c1", task: "c_missions_total", value: 3, nextObjectiveId: "d2" },
      {
        id: "c1b",
        task: "medical_experience_gained",
        value: 4000,
        nextObjectiveId: "d2",
      },
      {
        id: "d2",
        task: "dialog",
        description: "Where do the roads lead?",
        nextObjectiveId: [{ text: "The valley", nextObjectiveId: "w1" }],
      },
      { id: "w1", task: "win_quest" },
    ],
    "starter",
    {
      consecutiveObjectives: true,
      updatedAt: new Date(),
      successDescription: "You traced the detours.",
      content: { reward: { reward_exp: 5250, reward_money: 13000 } },
    },
  );
  const goals = [
    { id: "d1", done: true, collected: true, selectedNextObjectiveId: "c1" },
    { id: "c1", value: 2, selectedNextObjectiveId: "d2" },
    { id: "c1b" },
    { id: "d2" },
    { id: "w1" },
  ];
  return trackerUser(
    [
      { quest, endAt: null, userId: "u1", startedAt: new Date() },
      { quest: trackerQuest("tier", [], "tier"), endAt: null },
    ],
    [QuestTracker.parse({ id, goals })],
    {
      status: "AWAKE",
      updatedAt: new Date(),
      earnedExperience: 0,
      isOutlaw: true,
      missionsC: 2,
      crimesC: 9,
      medicalExperience: 5000,
      ...Object.fromEntries(MasteryNames.map((name) => [name, 0])),
    },
  );
};

/** A saved Sparring Clearance attempt with the player route selected. */
export const sparringClearanceUser = (wins = 2) => {
  const id = BLACKSTEEL_CHAPTERS.find((chapter) => chapter.chapter === 15)!.questId;
  const quest = trackerQuest(
    id,
    [
      {
        id: "d1",
        task: "dialog",
        description: "Which test?",
        nextObjectiveId: [
          { text: "Sparring", nextObjectiveId: "c1" },
          { text: "Arena", nextObjectiveId: "c1b" },
        ],
      },
      { id: "c1", task: "spars_won", value: 3, nextObjectiveId: "d2" },
      { id: "c1b", task: "arena_kills", value: 8, nextObjectiveId: "d2" },
      {
        id: "d2",
        task: "dialog",
        description: "Say their name.",
        nextObjectiveId: [{ text: "Kuroganekai", nextObjectiveId: "w1" }],
      },
      { id: "w1", task: "win_quest" },
    ],
    "starter",
    {
      consecutiveObjectives: true,
      successDescription: "Cleared.",
      content: { reward: { reward_exp: 5750, reward_money: 15000 } },
    },
  );
  const goals = [
    { id: "d1", done: true, collected: true, selectedNextObjectiveId: "c1" },
    { id: "c1", value: wins, selectedNextObjectiveId: "d2" },
    { id: "c1b" },
    { id: "d2" },
    { id: "w1" },
  ];
  return trackerUser(
    [
      { quest, endAt: null, userId: "u1", startedAt: new Date() },
      { quest: trackerQuest("tier", [], "tier"), endAt: null },
    ],
    [QuestTracker.parse({ id, goals })],
    {
      status: "AWAKE",
      updatedAt: new Date(),
      earnedExperience: 0,
      ...Object.fromEntries(MasteryNames.map((name) => [name, 0])),
    },
  );
};
