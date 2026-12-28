import { describe, expect, it } from "bun:test";
import { VILLAGE_SYNDICATE_ID } from "@/drizzle/constants";
import { getGlobeQuestGoals } from "@/libs/mapLocations";
import {
  getActiveObjectives,
  getArrivalQuestTriggers,
  getNewTrackers,
} from "@/libs/quest";
import { atHandIn, getVillageEncounter } from "@/libs/quest/encounter";
import { getReward } from "@/libs/quest/rewards";
import { MoveToObjective } from "@/validators/objectives";
import { trackerQuest, trackerUser } from "../../setup/quest";

const gate = { sector: 4, longitude: 12, latitude: 7 };
const pile = { sector: 4, longitude: 3, latitude: 3 };
const home = { ...gate, sector: 5 };
const step = (objectiveId: string) => ({
  objectiveId,
  anchor: objectiveId,
  line: "Please collect timber.",
  label: "Collect timber",
  action: "Lift",
  seconds: 3,
  questions: [],
  followUp: "",
});
const scene = {
  briefing: step("gate"),
  steps: [step("gate"), step("pile")],
  handIn: step("gate"),
};

function errand(requiredVillage: string | null) {
  const sectorType = requiredVillage ? "specific" : "user_village";
  return trackerQuest(
    "errand",
    [
      MoveToObjective.parse({
        ...gate,
        task: "move_to_location",
        id: "gate",
        sectorType,
        nextObjectiveId: "pile",
      }),
      MoveToObjective.parse({
        ...pile,
        task: "move_to_location",
        id: "pile",
        sectorType,
      }),
    ],
    "errand",
    {
      requiredVillage,
      consecutiveObjectives: true,
      content: { encounter: scene, reward: { reward_money: 100 } },
    },
  );
}

const outlaw = (villageId: string) => ({
  ...home,
  isOutlaw: true,
  tutorialOn: false,
  villageId,
  village: { id: villageId, sector: home.sector },
});

describe("Outlaw errands", () => {
  it.each([VILLAGE_SYNDICATE_ID, "hideout"])(
    "lets an outlaw in %s finish an unrestricted errand without a village post",
    (villageId) => {
      const user = trackerUser([errand(null)], [], { ...outlaw(villageId), sector: 0 });
      const quest = user.userQuests[0]?.quest;
      if (!quest) throw new Error("Missing errand");
      expect(getVillageEncounter(quest, user)).toBeUndefined();
      user.questData = getNewTrackers(user, [{ task: "any" }]).trackers;
      expect(getArrivalQuestTriggers(user, home).shouldCheckQuest).toBe(true);
      Object.assign(user, home);
      user.questData = getNewTrackers(user, [{ task: "move_to_location" }]).trackers;
      expect(getGlobeQuestGoals(user)).toMatchObject([
        { sector: home.sector, tile: { col: pile.longitude, row: pile.latitude } },
      ]);
      Object.assign(user, pile, { sector: home.sector });
      user.questData = getNewTrackers(user, [{ task: "move_to_location" }]).trackers;
      expect(getGlobeQuestGoals(user)).toEqual([]);
      expect(getReward(user, quest.id)).toMatchObject({
        resolved: true,
        rewards: { reward_money: 100 },
      });
    },
  );

  it("keeps Syndicate errands out of regular villages", () => {
    const user = trackerUser([errand(VILLAGE_SYNDICATE_ID)], [], { tutorialOn: false });
    expect(getNewTrackers(user, [{ task: "any" }]).trackers).toEqual([]);
  });

  it("keeps a faction member's work and return at the Syndicate after a route edit", () => {
    const user = trackerUser([errand(VILLAGE_SYNDICATE_ID)], [], outlaw("hideout"));
    user.questData = getNewTrackers(user, [{ task: "any" }]).trackers;
    expect(getActiveObjectives(user)).toMatchObject([{ ...gate, id: "gate" }]);
    Object.assign(user, gate);
    expect(getArrivalQuestTriggers(user, gate).shouldCheckQuest).toBe(false);
    user.questData = getNewTrackers(user, [{ task: "move_to_location" }]).trackers;
    expect(getActiveObjectives(user)).toMatchObject([{ ...gate, id: "gate" }]);
    const finish = { task: "move_to_location", text: "errand" } as const;
    user.questData = getNewTrackers(user, [{ ...finish, contentId: "gate" }]).trackers;
    for (const goal of user.questData[0]?.goals ?? []) goal.sector = home.sector;
    user.questData = getNewTrackers(user, [{ task: "any" }]).trackers;
    expect(getActiveObjectives(user)).toMatchObject([{ ...pile, id: "pile" }]);
    Object.assign(user, pile);
    user.questData = getNewTrackers(user, [{ ...finish, contentId: "pile" }]).trackers;
    expect(getGlobeQuestGoals(user)).toMatchObject([
      { sector: gate.sector, tile: { col: gate.longitude, row: gate.latitude } },
    ]);
    expect(atHandIn(home, scene, user.questData[0])).toBe(false);
    expect(atHandIn(gate, scene, user.questData[0])).toBe(true);
  });
});
