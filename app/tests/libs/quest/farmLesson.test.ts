import { expect, it } from "bun:test";
import { VILLAGE_SYNDICATE_ID } from "@/drizzle/constants";
import { getGlobeQuestGoals } from "@/libs/mapLocations";
import { getActiveObjective } from "@/libs/objectives";
import { getNewTrackers, snapQuestTargetsToReachable } from "@/libs/quest";
import {
  encounterJourney,
  farmLessonRewardProblem,
  getVillageEncounter,
} from "@/libs/quest/encounter";
import { getReward } from "@/libs/quest/rewards";
import { encounterProblem, usesEncounterPosts } from "@/validators/encounter";
import {
  DialogObjective,
  getObjectiveSchema,
  QuestTracker,
} from "@/validators/objectives";
import { trackerQuest, trackerUser } from "../../setup/quest";
import { sectorMap } from "../../setup/sectorMap";

const anchor = "academy.tutor";
const line = { line: "A planting lesson", questions: [] };
const here = { sector: 1, longitude: 3, latitude: 2 };
const away = { ...here, longitude: 4 };
const scene = {
  briefing: { ...line, anchor, boardAnchor: anchor },
  steps: ["teacher", "report"].map((objectiveId) => ({
    ...line,
    objectiveId,
    anchor,
    label: "Meet the tutor",
    action: "Reply",
    seconds: 0,
    followUp: "",
  })),
  handIn: { ...line, objectiveId: "report", label: "Return" },
};

const dialogue = (id: string, nextObjectiveId: string) =>
  DialogObjective.parse({
    id,
    task: "dialog",
    nextObjectiveId: [{ text: "Continue", nextObjectiveId }],
  });
const lesson = (id: string) =>
  trackerQuest(
    id,
    [
      dialogue("teacher", "plant"),
      getObjectiveSchema("seeds_planted").parse({
        id: "plant",
        task: "seeds_planted",
        value: 2,
        nextObjectiveId: "note",
        reward_items: [{ ids: ["seed"], number: 100, quantity: 2 }],
      }),
      dialogue("note", "report"),
      dialogue("report", "win"),
      getObjectiveSchema("win_quest").parse({ id: "win", task: "win_quest" }),
    ],
    "starter",
    { consecutiveObjectives: true, teamEnabled: false, content: { encounter: scene } },
  );

it("checks field links independently from the authored Academy stops", () => {
  const quest = trackerUser([lesson("lesson")]).userQuests[0]?.quest;
  if (!quest) throw Error("Missing lesson");
  expect(encounterProblem(quest)).toBeUndefined();
  expect(encounterProblem({ ...quest, questType: "mission" })).toBeDefined();
  const syndicate = { id: VILLAGE_SYNDICATE_ID, type: "OUTLAW" };
  expect(usesEncounterPosts(null, scene, syndicate)).toBe(true);
  expect(
    usesEncounterPosts(null, { ...scene, briefing: { ...line, anchor } }, syndicate),
  ).toBe(false);
  expect(
    getVillageEncounter(quest, {
      isOutlaw: true,
      villageId: syndicate.id,
      tutorialOn: false,
    }),
  ).toEqual(scene);
  expect(
    getVillageEncounter(quest, {
      isOutlaw: true,
      villageId: "hideout",
      tutorialOn: false,
    }),
  ).toBeUndefined();
  expect(
    getVillageEncounter(quest, { tutorialOn: true, tutorialStep: 0 }),
  ).toBeUndefined();
  const note = quest.content.objectives.find((o) => o.id === "note");
  if (note?.task !== "dialog") throw Error("Missing field note");
  for (const id of ["missing", "plant", "win"]) {
    note.nextObjectiveId = [{ text: "Continue", nextObjectiveId: id }];
    expect(encounterProblem(quest)).toBeDefined();
  }
});

it("resumes a pending supply claim without a map pin, keeps replies local and requires a checked tutor at hand-in", () => {
  const saves = ["lesson", "copy"].map((id) =>
    QuestTracker.parse({
      id,
      goals: [
        { id: "teacher", done: true, selectedNextObjectiveId: "plant" },
        { id: "plant", done: true, value: 2, selectedNextObjectiveId: "note" },
        ...["note", "win"].map((id) => ({
          id,
          ...here,
          checkedPost: anchor,
          locationChecked: true,
        })),
      ],
    }),
  );
  const user = trackerUser([lesson("lesson"), lesson("copy")], saves, {
    ...away,
    tutorialOn: false,
  });
  const quest = user.userQuests[0]?.quest;
  if (!quest) throw Error("Missing quest");
  const map = sectorMap(8, 8);
  map.anchors.push({ key: anchor, x: here.longitude, y: here.latitude });
  user.questData = getNewTrackers(user, [{ task: "any" }]).trackers;
  snapQuestTargetsToReachable(user, user.questData, new Map([[here.sector, map]]));
  const [tracker, copy] = user.questData;
  if (!tracker || !copy) throw Error("Missing tracker");
  expect(encounterJourney(quest, tracker)).toBeUndefined();
  expect(getGlobeQuestGoals(user)).toEqual([]);
  for (const id of ["note", "win"]) {
    const goal = tracker.goals.find((g) => g.id === id);
    expect(goal?.sector).toBeUndefined();
    expect(goal?.checkedPost).toBeUndefined();
  }
  const problem = (next?: string, location = away) =>
    farmLessonRewardProblem(quest, scene, tracker, location, next);
  expect(problem("report")).toContain("supplies");
  expect(problem()).toBeUndefined();
  expect(getReward(user, quest.id).rewards.reward_items).toEqual(["seed", "seed"]);
  expect(problem()).toBeDefined();
  expect(problem("win")).toBeDefined();
  expect(problem("report")).toBeUndefined();
  getReward(user, quest.id, "report");
  expect(getActiveObjective(quest, copy)?.id).toBe("note");
  expect(getActiveObjective(quest, tracker)?.id).toBe("report");
  expect(problem("win", here)).toBeDefined();
  Object.assign(user, here);
  getNewTrackers(user, [
    {
      task: "dialog",
      text: quest.id,
      contentId: "report",
      dialogNextObjectiveId: "win",
    },
  ]);
  expect(encounterJourney(quest, tracker)?.returning).toBe(true);
  expect(problem()).toBeDefined();
  expect(problem(undefined, here)).toBeUndefined();
  const handIn = tracker.goals.find((g) => g.id === "report");
  if (handIn) delete handIn.checkedPost;
  expect(problem(undefined, here)).toBeDefined();
});
