import { describe, expect, it } from "bun:test";
import {
  applyQuestResets,
  getNewTrackers,
  snapQuestTargetsToReachable,
} from "@/libs/quest";
import { encounterJourney } from "@/libs/quest/encounter";
import { getReward } from "@/libs/quest/rewards";
import {
  DefeatOpponents,
  MoveToObjective,
  QuestTracker,
  ResetQuestObjective,
} from "@/validators/objectives";
import { trackerGoal, trackerQuest, trackerUser } from "../../setup/quest";
import { sectorMap } from "../../setup/sectorMap";

const desk = { sector: 1, longitude: 6, latitude: 7 };
const road = { ...desk, longitude: 9 };
const post = { sectorType: "user_village", locationType: "specific" };
const source = { questId: "contract", objectiveId: "b1" };
const context = {
  inWarTornSector: false,
  isWarParticipant: false,
  questBattleSource: source,
};
const challenge = {
  task: "defeat_opponents",
  contentId: "b1",
  text: "contract",
} as const;
const outcome = (text: string) => ({ ...challenge, contentId: "escort", text });

/** An accepted mission may already have the desk's saved choice and a rolled battle tile. */
const mission = (goals: object[] = []) => {
  const quest = trackerQuest(
    source.questId,
    [
      MoveToObjective.parse({
        ...post,
        ...desk,
        id: "d1",
        task: "move_to_location",
        nextObjectiveId: "b1",
      }),
      DefeatOpponents.parse({
        ...post,
        ...road,
        id: "b1",
        task: "defeat_opponents",
        opponentAIs: [{ ids: ["escort"], number: 1 }],
        failObjectiveId: "r1",
        nextObjectiveId: "w1",
      }),
      ResetQuestObjective.parse({
        id: "r1",
        task: "reset_quest",
        resetObjectiveId: "d1",
      }),
      MoveToObjective.parse({ ...post, ...desk, id: "w1", task: "move_to_location" }),
    ],
    "mission",
    {
      consecutiveObjectives: true,
      content: {
        encounter: {
          steps: ["d1", "b1", "w1"].map((objectiveId) => ({
            objectiveId,
            anchor: objectiveId === "b1" ? "road" : "desk",
          })),
          handIn: { objectiveId: "w1" },
        },
      },
    },
  );
  const user = trackerUser(
    [quest],
    [
      QuestTracker.parse({
        id: quest.id,
        goals: [{ id: "d1", done: true, selectedNextObjectiveId: "b1" }, ...goals],
      }),
    ],
    { ...road, status: "AWAKE", tutorialOn: false },
  );
  user.questData = getNewTrackers(user, [{ task: "any" }]).trackers;
  return user;
};

describe("Village battle stops", () => {
  it("only starts on the confirmed action at the rebound post", () => {
    const user = mission([
      { id: "b1", sector: 99, longitude: 8, latitude: 1, locationChecked: true },
    ]);
    const passive = getNewTrackers(user, [
      { task: "any" },
      { task: "defeat_opponents" },
      { ...challenge, text: "clone" },
      { ...challenge, contentId: "other" },
    ]);
    expect(trackerGoal(passive, source.questId, "b1")).toMatchObject({
      ...road,
      done: false,
    });
    expect(passive.consequences.some((c) => c.type === "combat")).toBe(false);
    expect(getNewTrackers({ ...user, ...desk }, [challenge]).consequences).toEqual([]);
    const launched = getNewTrackers(user, [challenge]);
    expect(launched.consequences).toMatchObject([
      { type: "combat", ...source, ids: ["escort"] },
    ]);
    expect(trackerGoal(launched, source.questId, "b1")?.done).toBe(false);
  });

  it("guides ordinary tutorial combat to the local post without requiring a conversation", () => {
    const user = { ...mission(), tutorialOn: true, tutorialStep: 0 };
    const map = sectorMap(12, 12);
    const maps = new Map([[road.sector, map]]);
    const trackers = user.questData ?? [];
    const goal = trackerGoal({ trackers }, source.questId, "b1");
    // A village without this post still uses the authored target.
    snapQuestTargetsToReachable(user, trackers, maps);
    expect(goal).toMatchObject(road);

    map.anchors.push({ key: "road", x: 2, y: 3, post: { side: 0 } });
    snapQuestTargetsToReachable(user, trackers, maps);
    expect(goal).toMatchObject({ longitude: 2, latitude: 3 });
    expect(goal?.checkedPost).toBeUndefined();
    const arrival = getNewTrackers({ ...user, longitude: 2, latitude: 3 }, [
      { task: "defeat_opponents" },
    ]);
    expect(arrival.consequences).toMatchObject([{ type: "combat", ...source }]);

    user.tutorialOn = false;
    snapQuestTargetsToReachable(user, trackers, maps);
    expect(goal?.checkedPost).toBe("road");
  });

  it("requires the actual opponent and originating objective, then waits for hand-in", () => {
    const user = mission();
    const quest = user.userQuests[0]!.quest;
    for (const questBattleSource of [
      undefined,
      { ...source, questId: "clone" },
      { ...source, objectiveId: "other" },
    ]) {
      const unrelated = getNewTrackers(user, [outcome("Won")], {
        ...context,
        questBattleSource,
      });
      expect(trackerGoal(unrelated, quest.id, "b1")?.done).toBe(false);
      expect(unrelated.consequences).toEqual([]);
    }
    const other = getNewTrackers(
      user,
      [{ ...outcome("Won"), contentId: "other" }],
      context,
    );
    expect(trackerGoal(other, quest.id, "b1")?.done).toBe(false);
    const won = getNewTrackers({ ...user, longitude: 0 }, [outcome("Won")], context);
    user.questData = structuredClone(won.trackers);
    expect(encounterJourney(quest, user.questData[0])?.destination).toMatchObject({
      id: "w1",
      ...desk,
    });
    expect(getReward(user, quest.id).resolved).toBe(false);
    Object.assign(user, desk);
    user.questData = getNewTrackers(user, [
      { task: "move_to_location", text: quest.id, contentId: "w1" },
    ]).trackers;
    expect(getReward(user, quest.id).resolved).toBe(true);
  });

  it.each(["Won", "Lost", "Draw", "Fled"])(
    "reports the %s outcome once for a fight against two matching opponents",
    (text) => {
      for (const tutorialOn of [false, true]) {
        const user = mission();
        const battle = user.userQuests[0]!.quest.content.objectives[1]!;
        Object.assign(battle, {
          opponentAIs: [{ ids: ["escort"], number: 2 }],
          successDescription: "Won",
          failDescription: "Lost",
          drawDescription: "Draw",
          fleeDescription: "Fled",
        });
        const result = getNewTrackers(
          { ...user, tutorialOn, tutorialStep: 0 },
          [outcome(text), outcome(text)],
          context,
        );
        expect(result.notifications).toEqual([text]);
      }
    },
  );

  it.each(["Lost", "Draw", "Fled"])(
    "returns to the desk on the first profile after %s",
    (text) => {
      const user = mission();
      const quest = user.userQuests[0]!.quest;
      const lost = getNewTrackers(user, [outcome(text)], context);
      expect(trackerGoal(lost, quest.id, "b1")?.selectedNextObjectiveId).toBe("r1");
      user.questData = structuredClone(lost.trackers);
      const profile = getNewTrackers(user, [{ task: "any" }]);
      user.questData = applyQuestResets(
        profile.trackers,
        profile.consequences.filter((c) => c.type === "reset_quest"),
      );
      // A retry starts at the authored post even when the first goal was reset.
      const saved = QuestTracker.parse(user.questData[0]);
      expect(encounterJourney(quest, saved)).toMatchObject({
        underway: true,
        destination: { id: "d1", ...desk, done: false },
      });
      const fresh = QuestTracker.parse({
        id: quest.id,
        goals: [{ id: "d1", ...desk }],
      });
      expect(encounterJourney(quest, fresh)?.underway).toBe(false);
      expect(getNewTrackers(user, [challenge]).consequences).toEqual([]);
      expect(getReward(user, quest.id).resolved).toBe(false);
      user.questData = getNewTrackers({ ...user, ...desk }, [
        { task: "move_to_location", text: quest.id, contentId: "d1" },
      ]).trackers;
      expect(getNewTrackers(user, [challenge]).consequences).toMatchObject([
        { type: "combat", ...source },
      ]);
    },
  );

  it("keeps a single post when an automatic rematch becomes a village fight", () => {
    const user = mission([{ id: "b1", recentlyDied: true, ...road }]);
    const quest = user.userQuests[0]!.quest;
    const reset = quest.content.objectives.find((o) => o.task === "reset_quest")!;
    reset.resetObjectiveId = "b1";
    const loss = getNewTrackers(user, [outcome("Lost")], context);
    const [retry] = applyQuestResets(
      loss.trackers,
      loss.consequences.filter((c) => c.type === "reset_quest"),
    );
    expect(retry?.goals.filter((g) => g.id === "b1")).toHaveLength(1);
    expect(retry?.goals.find((g) => g.id === "d1")?.done).toBe(true);
    expect(encounterJourney(quest, retry)?.destination).toMatchObject({
      id: "b1",
      ...road,
      done: false,
      recentlyDied: false,
    });
  });

  it("snaps a completed opening dialogue to the village desk on the first reset", () => {
    const user = mission();
    const quest = user.userQuests[0]!.quest;
    const lost = getNewTrackers(user, [outcome("Fled")], context);
    const map = sectorMap(12, 12);
    map.anchors.push({ key: "desk", x: 2, y: 3, post: { side: 0 } });
    snapQuestTargetsToReachable(user, lost.trackers, new Map([[desk.sector, map]]));
    const reset = applyQuestResets(
      lost.trackers,
      lost.consequences.filter((c) => c.type === "reset_quest"),
    );
    expect(encounterJourney(quest, reset[0])?.destination).toMatchObject({
      id: "d1",
      sector: desk.sector,
      longitude: 2,
      latitude: 3,
      locationChecked: true,
    });
  });

  it("pays a completed desk stop only once across a battle reset", () => {
    const user = mission();
    const quest = user.userQuests[0]!.quest;
    quest.content.objectives[0]!.reward_money = 25;
    Object.assign(user, desk);
    const first = getReward(user, quest.id);
    expect(first.resolved).toBe(false);
    expect(first.rewards.reward_money).toBe(25);
    user.questData = structuredClone(first.trackers);
    const loss = getNewTrackers({ ...user, ...road }, [outcome("Lost")], context);
    user.questData = applyQuestResets(
      loss.trackers,
      loss.consequences.filter((c) => c.type === "reset_quest"),
    );
    user.questData = getNewTrackers(user, [
      { task: "move_to_location", text: quest.id, contentId: "d1" },
    ]).trackers;
    const retry = getReward(user, quest.id);
    expect(trackerGoal(retry, quest.id, "d1")?.done).toBe(true);
    expect(retry.resolved).toBe(false);
    expect(retry.rewards.reward_money).toBe(0);
  });

  it("withholds the failed battle's reward until a successful retry", () => {
    const user = mission();
    const quest = user.userQuests[0]!.quest;
    quest.content.objectives[1]!.reward_money = 40;
    user.questData = getNewTrackers(user, [outcome("Lost")], context).trackers;
    Object.assign(user, desk);
    const pending = getReward(user, quest.id);
    expect(pending.resolved).toBe(false);
    expect(pending.rewards.reward_money).toBe(0);
    user.questData = applyQuestResets(
      pending.trackers,
      pending.consequences.filter((c) => c.type === "reset_quest"),
    );
    user.questData = getNewTrackers(user, [
      { task: "move_to_location", text: quest.id, contentId: "d1" },
    ]).trackers;
    user.questData = getNewTrackers(
      { ...user, ...road },
      [outcome("Won")],
      context,
    ).trackers;
    expect(getReward(user, quest.id).rewards.reward_money).toBe(40);
    expect(getReward(user, quest.id).rewards.reward_money).toBe(0);
  });

  it("keeps an earned hand-in across a quest edit", () => {
    const user = mission([
      { id: "b1", done: true, selectedNextObjectiveId: "w1" },
      { id: "w1", done: true, sector: 99, longitude: 8, latitude: 9 },
    ]);
    expect(
      encounterJourney(user.userQuests[0]!.quest, user.questData?.[0]),
    ).toMatchObject({
      returning: true,
      destination: { id: "w1", ...desk },
    });
  });
});
