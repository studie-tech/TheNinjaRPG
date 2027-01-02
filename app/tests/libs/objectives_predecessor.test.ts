import { describe, expect, it } from "bun:test";
import type { Quest } from "@/drizzle/schema";
import {
  buildObjectiveEdges,
  findCompletedPredecessor,
  findPredecessor,
  getActiveObjective,
  hasUnclaimedPredecessorReward,
  isQuestComplete,
  isQuestObjectiveAvailable,
  objectiveLinks,
} from "@/libs/objectives";
import { GENIN_QUEST_OBJECTIVES } from "@/libs/tutorial";
import type { AllObjectivesType, QuestTrackerType } from "@/validators/objectives";

const battle = {
  id: "battle",
  task: "start_battle",
  nextObjectiveId: "won",
  failObjectiveId: "lost",
} as unknown as AllObjectivesType;
const won = { id: "won", task: "dialog" } as unknown as AllObjectivesType;
const lost = { id: "lost", task: "dialog" } as unknown as AllObjectivesType;

const tracker = (doneIds: string[]) =>
  ({ goals: doneIds.map((id) => ({ id, done: true })) }) as unknown as QuestTrackerType;

describe("findCompletedPredecessor", () => {
  it("finds a completed battle through its success and fail links", () => {
    const objectives = [battle, won, lost];
    expect(findCompletedPredecessor(objectives, "won", tracker(["battle"]))?.id).toBe(
      "battle",
    );
    expect(findCompletedPredecessor(objectives, "lost", tracker(["battle"]))?.id).toBe(
      "battle",
    );
  });

  it("ignores predecessors that are not complete", () => {
    expect(
      findCompletedPredecessor([battle, lost], "lost", tracker([])),
    ).toBeUndefined();
  });
});

describe("hasUnclaimedPredecessorReward", () => {
  // The Road to Genin opens with a rewarded level check, then the exam battle without a
  // reward, then the dialog the exam-tour lesson asks the player to answer.
  const { level, exam, proctor, tour, choose } = GENIN_QUEST_OBJECTIVES;
  const quest = {
    content: {
      objectives: [
        { id: level, task: "user_level", nextObjectiveId: exam, reward_exp: 2500 },
        { id: exam, task: "move_to_location", nextObjectiveId: proctor },
        { id: proctor, task: "start_battle", nextObjectiveId: tour },
        {
          id: tour,
          task: "dialog",
          nextObjectiveId: [{ text: "Choose my village", nextObjectiveId: choose }],
          reward_exp: 5000,
        },
        { id: choose, task: "dialog", nextObjectiveId: [] },
      ],
    },
  } as unknown as Pick<Quest, "content">;
  const goals = (entries: [string, boolean][]) =>
    ({
      goals: entries.map(([id, collected]) => ({ id, done: true, collected })),
    }) as unknown as QuestTrackerType;

  it("leaves the exam-tour answer open beside an unclaimed User Level reward", () => {
    const tracker = goals([
      [level, false],
      [exam, false],
      [proctor, false],
    ]);
    expect(hasUnclaimedPredecessorReward(quest, tracker, tour)).toBe(false);
  });

  it("holds the dialog for the reward its predecessor just earned", () => {
    const tracker = goals([
      [level, true],
      [exam, true],
      [proctor, true],
      [tour, false],
    ]);
    expect(hasUnclaimedPredecessorReward(quest, tracker, choose)).toBe(true);
  });

  it("releases the dialog once that reward is collected", () => {
    const tracker = goals([
      [level, false],
      [exam, true],
      [proctor, true],
      [tour, true],
    ]);
    expect(hasUnclaimedPredecessorReward(quest, tracker, choose)).toBe(false);
  });
});

describe("objectiveLinks", () => {
  it("lists next, fail and reset links in order and skips empty ids", () => {
    const objective = {
      id: "a",
      task: "start_battle",
      nextObjectiveId: "next",
      failObjectiveId: "",
      resetObjectiveId: "again",
    } as unknown as AllObjectivesType;
    expect(objectiveLinks(objective)).toEqual([
      { target: "next", kind: "next" },
      { target: "again", kind: "reset" },
    ]);
  });

  it("gives every routed dialog branch its own link", () => {
    const dialog = {
      id: "a",
      task: "dialog",
      nextObjectiveId: [{ nextObjectiveId: "left" }, {}, { nextObjectiveId: "right" }],
    } as unknown as AllObjectivesType;
    expect(objectiveLinks(dialog).map((link) => link.target)).toEqual([
      "left",
      "right",
    ]);
  });

  it("does not treat a reset link as a predecessor", () => {
    const looping = {
      id: "start",
      task: "dialog",
      resetObjectiveId: "first",
    } as unknown as AllObjectivesType;
    const first = { id: "first", task: "dialog" } as unknown as AllObjectivesType;
    expect(findPredecessor([looping, first], "first")).toBeUndefined();
  });
});

describe("buildObjectiveEdges", () => {
  it("draws next, fail and reset edges to existing objectives once", () => {
    const edges = buildObjectiveEdges(
      [
        {
          ...battle,
          resetObjectiveId: "battle",
        } as unknown as AllObjectivesType,
        won,
        lost,
      ],
      true,
    );
    expect(edges).toEqual([
      { data: { id: "battle__to__won", source: "battle", target: "won", label: "" } },
      {
        data: { id: "battle__fail_to__lost", source: "battle", target: "lost" },
        classes: "fail-edge",
      },
      {
        data: { id: "battle__reset_to__battle", source: "battle", target: "battle" },
        classes: "reset-edge",
      },
    ]);
  });
});

describe("the selected objective path", () => {
  const quest = {
    consecutiveObjectives: true,
    content: { objectives: [battle, won, lost] },
  } as unknown as Quest;
  const track = (goals: { id: string; done?: boolean; selected?: string }[]) =>
    ({
      goals: goals.map(({ id, done, selected }) => ({
        id,
        done,
        selectedNextObjectiveId: selected,
      })),
    }) as unknown as QuestTrackerType;

  it("offers only objectives on the selected branch", () => {
    const tracker = track([{ id: "battle", done: true, selected: "won" }]);
    expect(isQuestObjectiveAvailable(quest, tracker, 1)).toBe(true);
    expect(isQuestObjectiveAvailable(quest, tracker, 2)).toBe(false);
    expect(getActiveObjective(quest, tracker)?.id).toBe("won");
  });

  it("does not unlock a dialogue through an unfinished travel step's saved next link", () => {
    const travelQuest = {
      consecutiveObjectives: true,
      content: {
        objectives: [
          { id: "travel", task: "move_to_location", nextObjectiveId: "dialog" },
          { id: "dialog", task: "dialog" },
        ],
      },
    } as unknown as Quest;
    const pending = track([{ id: "travel", done: false, selected: "dialog" }]);
    expect(isQuestObjectiveAvailable(travelQuest, pending, 0)).toBe(true);
    expect(isQuestObjectiveAvailable(travelQuest, pending, 1)).toBe(false);
    expect(getActiveObjective(travelQuest, pending)?.id).toBe("travel");
    expect(isQuestComplete(travelQuest, pending)).toBe(false);

    const arrived = track([{ id: "travel", done: true, selected: "dialog" }]);
    expect(isQuestObjectiveAvailable(travelQuest, arrived, 1)).toBe(true);
    expect(getActiveObjective(travelQuest, arrived)?.id).toBe("dialog");
    expect(isQuestComplete(travelQuest, arrived)).toBe(false);
  });

  it("resumes fixed victories at the first missing win when stored links are absent", () => {
    const patrol = {
      consecutiveObjectives: true,
      content: {
        objectives: ["a", "b", "c", "d"].map((id, i, ids) => ({
          id,
          task: "defeat_opponents",
          sectorType: "specific",
          locationType: "specific",
          completionOutcome: "Win",
          nextObjectiveId: ids[i + 1],
        })),
      },
    } as unknown as Quest;
    for (const [wins, next] of [
      ["a", "b"],
      ["abc", "d"],
      ["acd", "b"],
      ["abcd", ""],
    ] as const) {
      const saved = tracker([...wins]);
      expect(getActiveObjective(patrol, saved)?.id).toBe(next || undefined);
      expect(isQuestComplete(patrol, saved)).toBe(!next);
      expect(saved).toEqual(tracker([...wins]));
    }
    const selected = track([{ id: "a", done: true, selected: "c" }]);
    expect(getActiveObjective(patrol, selected)?.id).toBe("c");
    for (const patch of [
      { failObjectiveId: "d" },
      { resetObjectiveId: "a" },
      { completionOutcome: "Any" },
      { task: "dialog", nextObjectiveId: [{ nextObjectiveId: "b" }] },
    ]) {
      const choice = structuredClone(patrol);
      Object.assign(choice.content.objectives[0]!, patch);
      expect(isQuestObjectiveAvailable(choice, tracker(["a"]), 1)).toBe(false);
    }
  });

  it("keeps every remaining survey stop open when a completed leg lacks a link", () => {
    const location = { sectorType: "specific", locationType: "specific", sector: 5 };
    const survey = {
      consecutiveObjectives: true,
      content: {
        objectives: [
          {
            ...location,
            id: "piece",
            task: "collect_item",
            collectItemIds: ["map"],
            nextObjectiveId: "win",
          },
          {
            ...location,
            id: "win",
            task: "defeat_opponents",
            completionOutcome: "Win",
            sectorType: "from_list",
            sectorList: ["5"],
            nextObjectiveId: "trace",
          },
          {
            ...location,
            id: "trace",
            task: "move_to_location",
            nextObjectiveId: "home",
          },
          { ...location, id: "home", task: "move_to_location" },
        ],
      },
    } as unknown as Quest;
    const ids = survey.content.objectives.map((o) => o.id);
    for (const [index, id] of ids.entries()) {
      const saved = tracker(ids.slice(0, index));
      expect(getActiveObjective(survey, saved)?.id).toBe(id);
      expect(isQuestObjectiveAvailable(survey, saved, index)).toBe(true);
      expect(isQuestComplete(survey, saved)).toBe(false);
      expect(saved).toEqual(tracker(ids.slice(0, index)));
    }
    expect(isQuestComplete(survey, tracker(ids))).toBe(true);
    const gap = tracker(["piece", "retired", "home"]);
    expect(getActiveObjective(survey, gap)?.id).toBe("win");
    expect(isQuestComplete(survey, gap)).toBe(false);
    for (const patch of [
      { sectorList: ["5", "7"] },
      { failObjectiveId: "home" },
      { completionOutcome: "Any" },
    ]) {
      const branching = structuredClone(survey);
      Object.assign(branching.content.objectives[1]!, patch);
      expect(isQuestObjectiveAvailable(branching, gap, 1)).toBe(false);
    }
  });

  it("completes once the last selected objective is done", () => {
    const pending = track([{ id: "battle", done: true, selected: "won" }]);
    expect(isQuestComplete(quest, pending)).toBe(false);
    const done = track([
      { id: "battle", done: true, selected: "won" },
      { id: "won", done: true },
    ]);
    expect(isQuestComplete(quest, done)).toBe(true);
  });

  it("never completes on a looping or dangling selection", () => {
    const looping = track([
      { id: "battle", done: true, selected: "won" },
      { id: "won", done: true, selected: "battle" },
    ]);
    expect(isQuestComplete(quest, looping)).toBe(false);
    const dangling = track([{ id: "battle", done: true, selected: "missing" }]);
    expect(isQuestComplete(quest, dangling)).toBe(false);
  });
});
