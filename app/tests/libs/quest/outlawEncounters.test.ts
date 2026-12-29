import { describe, expect, it } from "bun:test";
import { VILLAGE_SYNDICATE_ID } from "@/drizzle/constants";
import { getGlobeQuestGoals } from "@/libs/mapLocations";
import {
  getActiveObjectives,
  getArrivalQuestTriggers,
  getNewTrackers,
  snapQuestTargetsToReachable,
} from "@/libs/quest";
import { atHandIn, getVillageEncounter } from "@/libs/quest/encounter";
import { getReward } from "@/libs/quest/rewards";
import { dutyOfficer } from "@/libs/quest/villageOfficer";
import {
  briefingAnchor,
  encounterProblem,
  missingPost,
  usesEncounterPosts,
  type VillageEncounter,
  villageEncounter,
} from "@/validators/encounter";
import { MoveToObjective } from "@/validators/objectives";
import { trackerQuest, trackerUser } from "../../setup/quest";
import { sectorMap } from "../../setup/sectorMap";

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
const shared = villageEncounter.parse({
  ...scene,
  briefing: { ...scene.briefing, anchor: "hall", boardAnchor: "contact" },
});

function errand(requiredVillage: string | null, encounter: VillageEncounter = scene) {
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
      content: { encounter, reward: { reward_money: 100 } },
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

describe("Crimes Board assignments", () => {
  it("only stages crimes at fixed Syndicate posts", () => {
    const quest = trackerUser([errand(VILLAGE_SYNDICATE_ID)]).userQuests[0]?.quest;
    if (!quest) throw new Error("Missing assignment");
    quest.questType = "crime";
    expect(encounterProblem(quest)).toBeUndefined();
    expect(encounterProblem({ ...quest, requiredVillage: "other" })).toContain(
      "Syndicate",
    );
    expect(encounterProblem({ ...quest, requiredVillage: null })).toContain(
      "Syndicate",
    );
  });

  it("uses the board contact and local posts only for Syndicate residents", () => {
    const user = trackerUser([errand(null, shared)], [], outlaw(VILLAGE_SYNDICATE_ID));
    const quest = user.userQuests[0]?.quest;
    if (!quest) throw new Error("Missing errand");
    const encounter = getVillageEncounter(quest, user);
    expect(briefingAnchor(encounter, user.villageId)).toBe("contact");
    expect(getVillageEncounter(quest, outlaw("hideout"))).toBeUndefined();
    expect(getVillageEncounter(quest, { ...user, tutorialOn: true })).toBeUndefined();
    const villager = { tutorialOn: false, isOutlaw: false, villageId: "v1" };
    expect(briefingAnchor(getVillageEncounter(quest, villager), "v1")).toBe("hall");

    user.questData = getNewTrackers(user, [{ task: "any" }]).trackers;
    const map = sectorMap(6, 6, undefined, { sector: home.sector });
    map.anchors.push(
      { key: "contact", x: 3, y: 1, post: { side: 1, resident: dutyOfficer } },
      { key: "gate", x: 1, y: 2, post: { side: 1, resident: dutyOfficer } },
      { key: "pile", x: 4, y: 5, post: { side: 1 } },
    );
    snapQuestTargetsToReachable(user, user.questData, new Map([[home.sector, map]]));
    Object.assign(user, { longitude: 1, latitude: 2 });
    expect(getArrivalQuestTriggers(user, user).shouldCheckQuest).toBe(false);
    user.questData = getNewTrackers(user, [{ task: "move_to_location" }]).trackers;
    expect(getGlobeQuestGoals(user)).toMatchObject([
      { sector: home.sector, tile: { col: 1, row: 2 } },
    ]);
    const finish = { task: "move_to_location", text: "errand" } as const;
    user.questData = getNewTrackers(user, [{ ...finish, contentId: "gate" }]).trackers;
    Object.assign(user, { longitude: 4, latitude: 5 });
    user.questData = getNewTrackers(user, [{ ...finish, contentId: "pile" }]).trackers;
    expect(getGlobeQuestGoals(user)).toMatchObject([
      { sector: home.sector, tile: { col: 1, row: 2 } },
    ]);
    expect(atHandIn(user, shared, user.questData[0])).toBe(false);
    Object.assign(user, { longitude: 1, latitude: 2 });
    expect(atHandIn(user, shared, user.questData[0])).toBe(true);
    expect(getReward(user, quest.id).resolved).toBe(true);
  });

  it("checks each briefing speaker in its own village for shared errands", () => {
    const quest = trackerUser([errand(null, shared)]).userQuests[0]?.quest;
    if (!quest) throw new Error("Missing errand");
    expect(encounterProblem(quest)).toBeUndefined();
    expect(encounterProblem({ ...quest, questType: "mission" })).toContain("errands");
    expect(encounterProblem({ ...quest, requiredVillage: "v1" })).toContain("errands");
    const board = { id: VILLAGE_SYNDICATE_ID, type: "OUTLAW" };
    expect(usesEncounterPosts(null, scene, board)).toBe(false);
    expect(usesEncounterPosts(null, shared, board)).toBe(true);
    expect(usesEncounterPosts(null, shared, { id: "v1", type: "VILLAGE" })).toBe(true);
    expect(usesEncounterPosts(null, shared, { id: "gang", type: "HIDEOUT" })).toBe(
      false,
    );
    const post = { side: 1, resident: dutyOfficer };
    const stops = [
      { key: "gate", post },
      { key: "pile", post },
    ];
    const local = [...stops, { key: "hall", post }];
    expect(missingPost(shared, local, "v1")).toBeUndefined();
    expect(missingPost(shared, local, board.id)).toContain("contact");
    const mei = [...stops, { key: "contact", post }];
    expect(missingPost(shared, mei, board.id)).toBeUndefined();
    expect(missingPost(shared, mei, "v1")).toContain("hall");
  });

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
