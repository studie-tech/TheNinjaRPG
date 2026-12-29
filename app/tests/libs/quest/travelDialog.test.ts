import { describe, expect, it } from "bun:test";
import { TUTORIAL_STARTER_QUEST_ID } from "@/drizzle/constants";
import { getActiveObjective } from "@/libs/objectives";
import { getNewTrackers } from "@/libs/quest";
import { getReward } from "@/libs/quest/rewards";
import {
  STARTER_QUEST_OBJECTIVES,
  TUTORIAL_CAPTURE_SECTOR,
  TUTORIAL_WAKE_SECTOR,
} from "@/libs/tutorial";
import { trackerGoal, trackerQuest, trackerUser } from "../../setup/quest";

describe("travel followed by dialogue", () => {
  it("requires arrival before accepting a dialogue choice and then opens dialogue", () => {
    const quest = {
      ...trackerQuest("travel-dialog", [
        {
          id: "travel",
          task: "move_to_location",
          sectorType: "specific",
          locationType: "specific",
          sector: 1,
          longitude: 12,
          latitude: 7,
          nextObjectiveId: "dialog",
        },
        {
          id: "dialog",
          task: "dialog",
          nextObjectiveId: [{ text: "Continue", nextObjectiveId: "finish" }],
        },
        { id: "finish", task: "win_quest" },
      ]),
      consecutiveObjectives: true,
    };
    const user = trackerUser([quest]);
    Object.assign(user, { longitude: 1, latitude: 1 });
    const pending = getNewTrackers(user, [{ task: "any" }]);
    user.questData = pending.trackers;
    const skipped = getNewTrackers(user, [
      { task: "dialog", text: quest.id, contentId: "finish" },
    ]);
    expect(trackerGoal(skipped, quest.id, "travel")?.done).toBe(false);
    expect(trackerGoal(skipped, quest.id, "dialog")?.done).toBe(false);

    user.questData = skipped.trackers;
    Object.assign(user, { longitude: 12, latitude: 7 });
    const arrived = getNewTrackers(user, [{ task: "move_to_location" }]);
    expect(trackerGoal(arrived, quest.id, "travel")?.done).toBe(true);
    expect(trackerGoal(arrived, quest.id, "dialog")?.done).toBe(false);
    const definition = user.userQuests[0]?.quest;
    const tracker = arrived.trackers.find((entry) => entry.id === quest.id);
    expect(definition && tracker && getActiveObjective(definition, tracker)?.id).toBe(
      "dialog",
    );
  });

  it("keeps the rescue claim separate and requires Wake only for the handover", () => {
    const { pup, sanctuary, debrief, win } = STARTER_QUEST_OBJECTIVES;
    const id = TUTORIAL_STARTER_QUEST_ID;
    const quest = trackerQuest(
      id,
      [
        {
          id: pup,
          task: "defeat_opponents",
          sector: TUTORIAL_CAPTURE_SECTOR,
          reward_exp: 1500,
          nextObjectiveId: sanctuary,
        },
        {
          id: sanctuary,
          task: "dialog",
          nextObjectiveId: [{ text: "Hand over", nextObjectiveId: debrief }],
        },
        {
          id: debrief,
          task: "dialog",
          nextObjectiveId: [{ text: "Thanks", nextObjectiveId: win }],
        },
        { id: win, task: "win_quest" },
      ],
      "starter",
      { consecutiveObjectives: true },
    );
    const goals = [
      {
        id: pup,
        done: true,
        collected: false,
        selectedNextObjectiveId: sanctuary,
      },
      { id: sanctuary, done: false, sector: TUTORIAL_CAPTURE_SECTOR },
    ];
    const user = trackerUser([quest], [{ id, goals }], {
      tutorialOn: false,
      sector: TUTORIAL_WAKE_SECTOR,
    });
    const answer = () => {
      const result = getNewTrackers(user, [
        { task: "dialog", text: id, contentId: debrief },
      ]);
      user.questData = result.trackers;
      return trackerGoal(result, id, sanctuary);
    };
    expect(answer()?.done).toBe(false);
    user.sector = TUTORIAL_CAPTURE_SECTOR;
    const claim = getReward(user, id);
    expect(claim.rewards.reward_exp).toBe(1500);
    user.questData = claim.trackers;
    expect(answer()?.done).toBe(false);
    user.sector = TUTORIAL_WAKE_SECTOR;
    expect(answer()?.done).toBe(true);
    user.sector = TUTORIAL_CAPTURE_SECTOR;
    expect(getReward(user, id, win).resolved).toBe(true);
  });
});
