import { describe, expect, it } from "bun:test";
import { getGlobeQuestGoals } from "@/libs/mapLocations";
import {
  getArrivalQuestTriggers,
  getNewTrackers,
  getQuestCounterFieldName,
  getQuestTargetSectorsToCheck,
  snapQuestTargetsToReachable,
} from "@/libs/quest";
import {
  atHandIn,
  canFinishInteraction,
  encounterJourney,
  pendingScenery,
} from "@/libs/quest/encounter";
import { getReward } from "@/libs/quest/rewards";
import { villageCast } from "@/libs/quest/villageCast";
import { dutyOfficer } from "@/libs/quest/villageOfficer";
import { resolveWorldActorAppearance } from "@/libs/rendering/world3d/actorAppearance";
import { packSectorMap, unpackSectorMap } from "@/libs/sector-map/packing";
import { mergeTerrainSpecs } from "@/libs/sector-map/terrains";
import { validateNormalizedSectorMap } from "@/libs/sector-map/validation";
import { storyActorKey } from "@/libs/storyActors";
import {
  encounterProblem,
  encounterSectorProblem,
  fieldBattles,
  missingFieldPost,
  missingPost,
  villageEncounter,
  villagePost,
} from "@/validators/encounter";
import {
  DialogObjective,
  getObjectiveSchema,
  QuestFormSchema,
  QuestTracker,
  QuestValidator,
} from "@/validators/objectives";
import { trackerGoal, trackerQuest, trackerUser } from "../../setup/quest";
import { sectorMap } from "../../setup/sectorMap";

const QUEST = "example";
const FIRST = "first";
const SECOND = "second";
const SWEEP_MS = 5000;
const conversation = { line: "Welcome", questions: [] };
const scene = villageEncounter.parse({
  briefing: conversation,
  steps: [FIRST, SECOND].map((objectiveId, i) => ({
    ...conversation,
    objectiveId,
    anchor: i ? "well" : "gate",
    seconds: i ? 0 : 5,
    action: "Collect",
    label: "Visit",
    followUp: "",
  })),
  handIn: { ...conversation, objectiveId: FIRST, label: "Return" },
});
it("persists supporting actors per conversation and limits a shot to three figures", () => {
  const guest = {
    follow: true,
    name: "Scout",
    gender: "Female",
    clothing: { top: "blue", trousers: "gray", footwear: "brown" },
  } as const;
  const withGuests = (count: number) => ({
    ...scene,
    handIn: { ...scene.handIn, supportingCast: Array(count).fill(guest) },
  });
  const result = villageEncounter.parse(withGuests(2));
  expect(result.handIn.supportingCast).toEqual([guest, guest]);
  expect(result.briefing.supportingCast).toBeUndefined();
  expect(
    villageEncounter.safeParse({
      ...scene,
      briefing: { ...conversation, supportingCast: [guest] },
    }).success,
  ).toBe(false);
  expect(villageEncounter.safeParse(withGuests(3)).success).toBe(false);
});
const gate = { tutorialOn: false, sector: 1, longitude: 22, latitude: 8 };
const well = { tutorialOn: false, sector: 1, longitude: 12, latitude: 4 };
const errand = trackerQuest(
  QUEST,
  [
    {
      task: "move_to_location",
      id: FIRST,
      ...gate,
      nextObjectiveId: SECOND,
    },
    { task: "move_to_location", id: SECOND, ...well },
  ].map((o) =>
    getObjectiveSchema("move_to_location").parse({
      ...o,
      sectorType: "user_village",
      locationType: "specific",
    }),
  ),
  "errand",
  { consecutiveObjectives: true, teamEnabled: false, content: { encounter: scene } },
);
const definition = trackerUser([errand]).userQuests[0]?.quest;
if (!definition) throw new Error("Missing test quest");
const mission = trackerQuest(QUEST, errand.content.objectives, "mission", {
  content: { encounter: scene, reward: { reward_money: 100 } },
  consecutiveObjectives: true,
  questRank: "D",
  requiredVillage: "v1",
  requiredLevel: 1,
  maxLevel: 100,
  description: "Help the keeper.",
  successDescription: "Job complete.",
  startsAt: null,
  tierLevel: null,
});
const finish = {
  task: "move_to_location",
  text: QUEST,
  contentId: FIRST,
} as const;
const conversationMission = trackerQuest(
  QUEST,
  [
    { ...mission.content.objectives[0], nextObjectiveId: "ask" },
    DialogObjective.parse({
      id: "ask",
      task: "dialog",
      nextObjectiveId: [{ text: "Fetch water.", nextObjectiveId: SECOND }],
    }),
    mission.content.objectives[1]!,
  ],
  "mission",
  {
    consecutiveObjectives: true,
    content: {
      encounter: {
        ...scene,
        steps: [
          scene.steps[0]!,
          { ...scene.steps[0]!, objectiveId: "ask", seconds: 0 },
          { ...scene.steps[1]!, pendingProp: "coldLamp" },
        ],
      },
    },
  },
);

describe("Village encounters", () => {
  it("uses the chosen departure and saved village distance only on the approach", () => {
    const quest = structuredClone(definition);
    const scene = quest.content.encounter!;
    const step = scene.steps[1]!;
    step.onFoot = true;
    step.walkFrom = { anchor: "gate", maxHexes: 4 };
    const tracker = QuestTracker.parse({
      id: QUEST,
      goals: [
        { ...gate, id: FIRST, done: true, selectedNextObjectiveId: SECOND },
        { ...gate, id: SECOND, longitude: 18 },
      ],
    });
    expect(encounterProblem(quest)).toBeUndefined();
    expect(encounterJourney(quest, tracker)?.onFoot).toBe(true);
    tracker.goals[1]!.longitude = 17;
    expect(encounterJourney(quest, tracker)?.onFoot).toBe(false);
    step.walkFrom = { anchor: "unconnected" };
    expect(encounterProblem(quest)).toContain("connected directly");
    expect(encounterJourney(quest, tracker)?.onFoot).toBe(false);
    step.walkFrom = { anchor: "gate" };
    expect(encounterJourney(quest, tracker)?.onFoot).toBe(true);
    tracker.goals[1]!.done = true;
    expect(encounterJourney(quest, tracker)?.onFoot).toBe(false);
  });
  it("requires a temporary visitor and prevents a duplicate at the destination", () => {
    const checks = structuredClone(scene);
    checks.steps[1]!.escort = { from: "gate", role: "guest" };
    const permanent = villagePost.parse({ side: 0, resident: dutyOfficer });
    const posts = [
      { key: "gate", post: permanent },
      { key: "well", post: permanent },
    ];
    expect(missingPost(checks, posts)).toContain("temporary resident");
    posts[0]!.post = villagePost.parse({
      side: 0,
      resident: { ...dutyOfficer, onVisit: true },
    });
    expect(missingPost(checks, posts)).toBeUndefined();
    posts[1]!.post = villagePost.parse({ side: 0, visitorFrom: "gate" });
    expect(missingPost(checks, posts)).toContain("different speaker");
    checks.steps[1]!.escort.role = "approach";
    expect(missingPost(checks, posts)).toBeUndefined();
    checks.steps[1]!.escort.role = "cart";
    expect(missingPost(checks, posts)).toContain("cart appears on arrival");
  });
  it("leaves a clerk in cover on retries and parks a driver's load during the fight", () => {
    const quest = structuredClone(definition);
    const state = quest.content.encounter!;
    const fight = state.steps[1]!;
    fight.escort = { from: "gate", role: "approach" };
    quest.content.objectives[1] = getObjectiveSchema("defeat_opponents").parse({
      ...quest.content.objectives[1],
      task: "defeat_opponents",
      completionOutcome: "Win",
    });
    const tracker = QuestTracker.parse({
      id: QUEST,
      goals: [
        { ...gate, id: FIRST, done: true, selectedNextObjectiveId: SECOND },
        { ...well, id: SECOND },
      ],
    });
    expect(encounterJourney(quest, tracker)?.escort).toEqual(fight.escort);
    tracker.hasRetriedEncounter = true;
    expect(encounterJourney(quest, tracker)?.escort).toBeUndefined();
    expect(encounterJourney(quest, tracker)?.onFoot).toBe(false);
    fight.escort = undefined;
    state.steps[0]!.escort = { from: "gate", role: "cart" };
    expect(encounterJourney(quest, tracker)?.parkedCart).toBe("gate");
  });
  it("preserves solo mission dialogue in the staff form and server validator", () => {
    for (const questRank of ["D", "A"]) {
      const draft = QuestFormSchema.parse({ ...mission, questRank });
      expect(QuestValidator.parse(draft).content.encounter).toEqual(scene);
    }
    for (const patch of [
      { teamEnabled: true },
      { questType: "village_mission" },
      { questType: "crime" },
      { consecutiveObjectives: false },
    ]) {
      expect(
        QuestValidator.safeParse({ ...mission, ...patch }).error?.issues.some(
          (issue) => issue.path.join(".") === "content.encounter",
        ),
      ).toBe(true);
    }
  });
  it("targets home posts when a mission starts at an allied hall, including sector zero", () => {
    const user = trackerUser([structuredClone(mission)], [], {
      ...gate,
      village: { id: "v1", sector: 0 },
    });
    const { trackers } = getNewTrackers(user, [{ task: "any" }]);
    // A previous route already placed the player’s targets in this sector.
    for (const goal of trackers[0]?.goals ?? []) goal.locationChecked = true;
    expect(getQuestTargetSectorsToCheck(user, trackers)).toEqual([0]);
    const home = { ...sectorMap(6, 6), sector: 0 };
    expect(snapQuestTargetsToReachable(user, trackers, new Map([[0, home]]))).toBe(
      false,
    );
    expect(getQuestTargetSectorsToCheck(user, trackers)).toEqual([0]);
    home.anchors.push(
      { key: "gate", x: 0, y: 3, post: { side: 1 } },
      { key: "well", x: 4, y: 2, post: { side: 1 } },
    );
    snapQuestTargetsToReachable(user, trackers, new Map([[0, home]]));
    expect(getQuestTargetSectorsToCheck(user, trackers, true)).toEqual([]);
    user.questData = trackers;
    expect(getGlobeQuestGoals(user)).toMatchObject([
      { sector: 0, tile: { col: 0, row: 3 } },
    ]);
    Object.assign(user, { longitude: 0, latitude: 3 });
    expect(trackerGoal(getNewTrackers(user, [finish]), QUEST, FIRST)?.done).toBe(false);
    user.sector = 0;
    expect(getArrivalQuestTriggers(user, user).shouldCheckQuest).toBe(false);
    expect(trackerGoal(getNewTrackers(user, [finish]), QUEST, FIRST)?.done).toBe(true);
    expect(getGlobeQuestGoals(user)).toMatchObject([
      { sector: 0, tile: { col: 4, row: 2 } },
    ]);
  });
  it("rebinds an accepted remote stop to its village without repeating completed work", () => {
    const quest = structuredClone(mission);
    const pickup = getNewTrackers(trackerUser([quest], [], gate), [finish]);
    const old = trackerGoal(pickup, QUEST, SECOND);
    if (!old) throw new Error("Missing delivery goal");
    Object.assign(old, {
      sector: 83,
      locationChecked: true,
      timestamp: new Date().toISOString(),
    });
    const user = trackerUser([quest], pickup.trackers, {
      ...gate,
      village: { id: "home", sector: 1 },
    });
    const result = getNewTrackers(user, [{ task: "any" }]);
    expect(trackerGoal(result, QUEST, FIRST)?.done).toBe(true);
    const delivery = trackerGoal(result, QUEST, SECOND);
    expect(delivery?.sector).toBe(1);
    expect(delivery?.timestamp).toBeUndefined();
    expect(delivery?.locationChecked).toBeFalsy();
    expect(getQuestTargetSectorsToCheck(user, result.trackers)).toContain(1);
  });
  it("keeps checked posts and seeds new dialogue at home when a tracker update omits the village", () => {
    const saved = {
      id: FIRST,
      sector: 0,
      longitude: 7,
      latitude: 3,
      locationChecked: true,
      checkedPost: "gate",
      timestamp: new Date().toISOString(),
    };
    const user = trackerUser(
      [structuredClone(conversationMission)],
      [QuestTracker.parse({ id: QUEST, goals: [saved] })],
      { ...well, village: undefined },
    );
    const progress = getNewTrackers(user, [{ task: "win_card_duel", increment: 1 }]);
    expect(trackerGoal(progress, QUEST, FIRST)).toMatchObject(saved);
    expect(trackerGoal(progress, QUEST, "ask")?.sector).toBe(saved.sector);
  });
  it("routes an earned reward to a new hand-in without replaying an extended assignment", () => {
    const quest = structuredClone(mission);
    const extended = {
      ...scene,
      steps: scene.steps.map((s) => ({ ...s, pendingProp: "coldLamp" as const })),
      handIn: { ...scene.handIn, objectiveId: SECOND, onFoot: true as const },
    };
    Object.assign(quest.content, { encounter: extended });
    // The accepted route ended at the gate and never selected a next objective.
    const user = trackerUser(
      [quest],
      [{ id: QUEST, goals: [{ id: FIRST, ...gate, done: true, collected: true }] }],
      gate,
    );
    const { trackers } = getNewTrackers(user, [{ task: "any" }]);
    const tracker = trackers[0];
    const returned = trackerUser([quest], structuredClone(trackers), well);
    const trip = encounterJourney(returned.userQuests[0]!.quest, tracker);
    expect(trip?.returning).toBe(true);
    expect(trip?.onFoot).toBe(true);
    expect(
      pendingScenery(returned.userQuests[0]!.quest, tracker!, gate.sector),
    ).toEqual([]);
    expect(trip?.destination?.id).toBe(SECOND);
    expect(getGlobeQuestGoals(returned).map((g) => g.tile)).toEqual([
      { col: well.longitude, row: well.latitude },
    ]);
    expect(atHandIn(gate, extended, tracker)).toBe(false);
    expect(atHandIn(well, extended, tracker)).toBe(true);
    expect(getReward(returned, QUEST).resolved).toBe(true);
  });
  it("only stages work ahead of the saved stop in this sector, in route order", () => {
    const quest = structuredClone(definition);
    const inserted = "bridge";
    const [first, second] = quest.content.objectives;
    if (first?.task !== "move_to_location") throw new Error("Missing first stop");
    quest.content.objectives = [
      { ...first, nextObjectiveId: inserted },
      second!,
      { ...first, id: inserted },
    ];
    const steps = [SECOND, inserted].map((objectiveId) => ({
      ...scene.steps[1]!,
      objectiveId,
      anchor: objectiveId,
      pendingProp: "coldLamp" as const,
    }));
    quest.content.encounter = { ...scene, steps: [scene.steps[0]!, ...steps] };
    const tracker = QuestTracker.parse({
      id: QUEST,
      startAt: new Date().toISOString(),
      goals: [FIRST, SECOND, inserted].map((id) => ({
        value: 0,
        collected: false,
        id,
        sector: gate.sector,
        done: false,
      })),
    });
    expect(pendingScenery(quest, tracker, gate.sector)).toEqual([steps[1]!, steps[0]!]);
    expect(pendingScenery(quest, tracker, gate.sector + 1)).toEqual([]);
    // A passive check can save the next link before the stop is finished.
    Object.assign(tracker.goals[0]!, { selectedNextObjectiveId: SECOND });
    expect(pendingScenery(quest, tracker, gate.sector)).toEqual([steps[0]!]);
    tracker.goals[0]!.done = true;
    expect(pendingScenery(quest, tracker, gate.sector)).toEqual([steps[0]!]);
  });
  it("waits for a post reply even if the unanswered stop has a saved travel link", () => {
    const user = trackerUser([structuredClone(conversationMission)], [], gate);
    const quest = user.userQuests[0]!.quest;
    user.questData = getNewTrackers(user, [finish]).trackers;
    expect(getArrivalQuestTriggers(user, gate)).toEqual({
      shouldCheckQuest: false,
      dialogQuestIds: [],
    });
    const passive = getNewTrackers(user, [
      { task: "any" },
      { task: "dialog", text: QUEST, contentId: SECOND },
    ]);
    const ask = trackerGoal(passive, QUEST, "ask")!;
    expect(ask.done).toBe(false);
    expect(ask.selectedNextObjectiveId).toBeUndefined();
    // The same stop can have a passive link from when it was a travel objective.
    ask.selectedNextObjectiveId = SECOND;
    expect(pendingScenery(quest, passive.trackers[0]!, gate.sector)).toEqual([]);
    const reply = getNewTrackers(user, [
      { task: "dialog", contentId: "ask", text: QUEST, dialogNextObjectiveId: SECOND },
    ]);
    expect(trackerGoal(reply, QUEST, "ask")?.done).toBe(true);
    expect(pendingScenery(quest, reply.trackers[0]!, gate.sector)).toMatchObject([
      { objectiveId: SECOND },
    ]);
  });
  it("keeps the D-rank mission reward and counter on return to the resident", () => {
    const quest = structuredClone(mission);
    const pickup = getNewTrackers(trackerUser([quest], [], gate), [finish]);
    const customer = trackerUser([quest], pickup.trackers, well);
    expect(getReward(customer, QUEST).resolved).toBe(false);
    const delivery = getNewTrackers(customer, [{ ...finish, contentId: SECOND }]);
    expect(atHandIn(well, scene, delivery.trackers[0])).toBe(false);
    const returned = trackerUser([quest], delivery.trackers, gate);
    expect(atHandIn(returned, scene, delivery.trackers[0])).toBe(true);
    const { userQuest, resolved, rewards } = getReward(returned, QUEST);
    expect(resolved).toBe(true);
    expect(rewards.reward_money).toBe(100);
    expect(
      getQuestCounterFieldName(userQuest?.quest.questType, userQuest?.quest.questRank),
    ).toBe("missionsD");
  });
  it("omits stop directions only at a live hand-in and keeps other notices and rewards", () => {
    const quest = structuredClone(mission);
    const directions = ["Fill the flask.", "Return to the gate."];
    quest.content.objectives = quest.content.objectives.map((objective, i) => ({
      ...objective,
      successDescription: directions[i],
      reward_money: 5,
    }));
    const pickup = getNewTrackers(trackerUser([quest], [], gate), [finish]);
    const partial = trackerUser([quest], structuredClone(pickup.trackers), gate);
    expect(getReward(partial, QUEST)).toMatchObject({
      resolved: false,
      notifications: [directions[0]],
      rewards: { reward_money: 5 },
    });

    const delivery = getNewTrackers(trackerUser([quest], pickup.trackers, well), [
      { ...finish, contentId: SECOND },
    ]);
    const tiles = trackerQuest(QUEST, quest.content.objectives, "mission", {
      consecutiveObjectives: true,
    });
    const tileUser = trackerUser([tiles], structuredClone(delivery.trackers), gate);
    expect(getReward(tileUser, QUEST).notifications).toEqual(directions);
    const tutorial = trackerUser([quest], structuredClone(delivery.trackers), {
      ...gate,
      tutorialOn: true,
      tutorialStep: 0,
    });
    expect(getReward(tutorial, QUEST).notifications).toEqual(directions);

    const visit = trackerQuest("visit", [
      { ...gate, id: "arrive", task: "move_to_location" },
    ]);
    const returned = trackerUser([quest, visit], delivery.trackers, gate);
    const claim = getReward(returned, QUEST);
    expect(claim).toMatchObject({
      resolved: true,
      notifications: [`You arrived at destination for ${visit.name}.`],
      rewards: { reward_money: 110 },
      userQuest: { quest: { successDescription: "Job complete." } },
    });
    expect(trackerGoal(claim, QUEST, FIRST)?.collected).toBe(true);
    expect(trackerGoal(claim, QUEST, SECOND)?.collected).toBe(true);
  });
  it("validates the full path and resident at publication", () => {
    expect(encounterProblem(definition)).toBeUndefined();
    expect(
      encounterProblem({
        ...definition,
        content: {
          ...definition.content,
          encounter: { ...scene, steps: scene.steps.slice(1) },
        },
      }),
    ).toContain("exactly one");
    expect(missingPost(scene, [])).toContain("gate");
    expect(missingPost(scene, [{ key: "gate", post: { side: 1 } }])).toContain(
      "resident",
    );
  });
  it("stages the fight once and routes defeat through a reset without its own stop", () => {
    const [desk, destination] = definition.content.objectives;
    if (!desk || !destination) throw new Error("Missing route");
    const battle = {
      ...destination,
      task: "defeat_opponents",
      opponentAIs: [{ ids: ["escort"], number: 1 }],
      failObjectiveId: "retry",
      nextObjectiveId: "return",
    };
    const reset = { id: "retry", task: "reset_quest", resetObjectiveId: FIRST };
    const report = { ...desk, id: "return", nextObjectiveId: undefined };
    const encounter = {
      ...scene,
      steps: [
        scene.steps[0]!,
        {
          ...scene.steps[1]!,
          opponentName: "Gate guard",
          opponentPortrait: "https://example.test/guard.webp",
        },
        { ...scene.steps[0]!, objectiveId: "return" },
      ],
      handIn: { ...scene.handIn, objectiveId: "return" },
    };
    const objectives = [desk, battle, reset, report];
    const draft = QuestFormSchema.parse({
      ...mission,
      content: { ...mission.content, objectives, encounter },
    });
    expect(QuestValidator.parse(draft).content.encounter).toEqual(encounter);
    const problem = (changes: Partial<typeof battle>, restart = FIRST) =>
      encounterProblem({
        ...definition,
        content: {
          encounter,
          objectives: [
            desk,
            { ...battle, ...changes },
            { ...reset, resetObjectiveId: restart },
            report,
          ],
        },
      });
    expect(
      encounterProblem({
        ...definition,
        content: {
          objectives,
          encounter: {
            ...encounter,
            steps: encounter.steps.map((s) => ({ ...s, opponentName: undefined })),
          },
        },
      }),
    ).toContain("Name the opponent");
    expect(problem({ opponentAIs: [] })).toContain("opponents");
    expect(problem({ opponentAIs: [{ ids: ["escort"], number: 2 }] })).toContain(
      "exactly one opponent",
    );
    expect(problem({ failObjectiveId: undefined })).toContain("failure path");
    expect(problem({ failObjectiveId: "return" })).toContain("On defeat");
    expect(problem({}, "return")).toContain("On defeat");
    expect(problem({}, SECOND)).toBeUndefined();
    expect(
      encounterProblem({
        ...definition,
        content: {
          encounter,
          objectives: [
            { ...desk, task: "collect_item", collectItemIds: ["parcel"] },
            battle,
            reset,
            report,
          ],
        },
      }),
    ).toContain("last item pickup");
    for (const patch of [{ seconds: 1 }, { followUp: "Won" }]) {
      const steps = encounter.steps.map((s) =>
        s.objectiveId === SECOND ? { ...s, ...patch } : s,
      );
      expect(
        encounterProblem({
          ...definition,
          content: { encounter: { ...encounter, steps }, objectives },
        }),
      ).toContain("immediately");
    }
  });
  it("requires a finished map prop and one owner for each unfinished appearance", () => {
    const steps = scene.steps.map((s) => ({
      ...s,
      anchor: "gate",
      pendingProp: "coldLamp" as const,
    }));
    const encounter = { ...scene, steps };
    const anchors = [{ key: "gate", post: { side: 1, resident: dutyOfficer } }];
    expect(missingPost(encounter, anchors)).toContain("finished prop");
    expect(
      missingPost(encounter, [
        {
          key: "gate",
          post: {
            side: 1,
            resident: dutyOfficer,
            prop: "watchLamp",
            propOnVisit: true,
          },
        },
      ]),
    ).toContain("permanent");
    expect(
      encounterProblem({
        ...definition,
        content: { ...definition.content, encounter },
      }),
    ).toContain("Only one objective");
    const route = { ...scene, steps: [steps[0]!, scene.steps[1]!] };
    const draft = QuestFormSchema.parse({
      ...mission,
      content: { ...mission.content, encounter: route },
    });
    expect(QuestValidator.parse(draft).content.encounter).toEqual(route);
  });
  it("requires a resident at an optional briefing post even outside the route", () => {
    const anchors = [
      { key: "gate", post: { side: 1, resident: dutyOfficer } },
      { key: "well", post: { side: 2 } },
    ];
    expect(missingPost(scene, anchors)).toBeUndefined();
    const encounter = { ...scene, briefing: { ...conversation, anchor: "watch" } };
    const draft = QuestFormSchema.parse({
      ...mission,
      content: { ...mission.content, encounter },
    });
    expect(QuestValidator.parse(draft).content.encounter).toEqual(encounter);
    expect(missingPost(encounter, anchors)).toContain("watch");
    const watch = { key: "watch", post: { side: 3 } };
    expect(missingPost(encounter, [...anchors, watch])).toContain("resident");
    expect(
      missingPost(encounter, [
        ...anchors,
        { ...watch, post: { ...watch.post, resident: dutyOfficer } },
      ]),
    ).toBeUndefined();
  });
  it("allows a return visit to the briefing resident as a distinct final stop", () => {
    const encounter = {
      ...scene,
      briefing: { ...conversation, anchor: "gate" },
      steps: [...scene.steps, { ...scene.steps[0]!, objectiveId: "report" }],
      handIn: { ...scene.handIn, objectiveId: "report" },
    };
    const [first, second] = definition.content.objectives;
    if (!first || !second) throw new Error("Missing route");
    const objectives = [
      first,
      { ...second, nextObjectiveId: "report" },
      { ...first, id: "report", nextObjectiveId: undefined },
    ];
    expect(
      encounterProblem({ ...definition, content: { encounter, objectives } }),
    ).toBeUndefined();
    expect(
      missingPost(encounter, [
        { key: "gate", post: { side: 1, resident: dutyOfficer } },
        { key: "well", post: { side: 2 } },
      ]),
    ).toBeUndefined();
  });
  it("keeps a field roll across travel and reserves the hand-in for the village", () => {
    const battle = getObjectiveSchema("defeat_opponents").parse({
      id: SECOND,
      task: "defeat_opponents",
      sectorType: "from_list",
      sectorList: ["4", "5"],
      locationType: "specific",
      longitude: 4,
      latitude: 4,
      opponentAIs: [{ ids: ["patrol"], number: 1 }],
      nextObjectiveId: FIRST,
    });
    const report = getObjectiveSchema("move_to_location").parse({
      task: "move_to_location",
      id: FIRST,
      sectorType: "specific",
      ...gate,
      locationType: "specific",
    });
    const objectives = [battle, report];
    const draft = QuestValidator.parse(
      QuestFormSchema.parse({
        ...mission,
        content: { ...mission.content, objectives },
      }),
    );
    const patrol = trackerQuest(QUEST, objectives, "mission", {
      consecutiveObjectives: true,
      requiredVillage: "v1",
      content: { encounter: scene },
    });
    const actor = trackerUser([patrol], [], gate);
    const { trackers } = getNewTrackers(actor, [{ task: "any" }]);
    const goal = trackers[0]?.goals.find((g) => g.id === SECOND);
    if (goal?.sector === undefined) throw new Error("Missing field battle");
    expect([4, 5]).toContain(goal.sector);
    const sector = goal.sector;
    const visitor = trackerUser([patrol], trackers, { ...gate, sector: 9 });
    const next = getNewTrackers(visitor, [{ task: "any" }]);
    expect(trackerGoal(next, QUEST, SECOND)?.sector).toBe(sector);
    expect(trackerGoal(next, QUEST, FIRST)?.sector).toBe(gate.sector);
    const retried = getNewTrackers(
      trackerUser([patrol], trackers, { ...gate, sector, longitude: 4, latitude: 4 }),
      [{ task: "defeat_opponents", contentId: "patrol", text: "Fled" }],
      {
        inWarTornSector: false,
        isWarParticipant: false,
        questBattleSource: { questId: QUEST, objectiveId: SECOND },
      },
    );
    expect(
      encounterJourney(visitor.userQuests[0]!.quest, retried.trackers[0]),
    ).toMatchObject({
      underway: true,
      isFieldBattle: true,
      destination: { sector, done: false },
    });
    const atPost = trackerUser([patrol], trackers, { ...gate, sector });
    const fieldMap = sectorMap(10, 10);
    fieldMap.anchors.push({
      key: "well",
      x: 4,
      y: 4,
      post: { side: 1, resident: dutyOfficer },
    });
    const maps = new Map([[sector, fieldMap]]);
    expect(snapQuestTargetsToReachable(atPost, trackers, maps)).toBe(true);
    expect(goal.checkedPost).toBe("well");
    fieldMap.anchors.pop();
    expect(snapQuestTargetsToReachable(atPost, trackers, maps)).toBe(true);
    expect(goal.checkedPost).toBeUndefined();
    expect(getQuestTargetSectorsToCheck(atPost, trackers)).toContain(sector);
    const fields = fieldBattles(draft.content.objectives);
    const desk = { key: "gate", post: { side: 1, resident: dutyOfficer } };
    expect(missingPost(scene, [desk], "v1", fields)).toBeUndefined();
    expect(missingFieldPost(scene, [], gate.sector, fields)).toBeUndefined();
    for (const field of [4, 5]) {
      expect(missingFieldPost(scene, [], field, fields)).toContain("well");
      expect(
        missingFieldPost(scene, [{ ...desk, key: "well" }], field, fields),
      ).toBeUndefined();
    }
    for (const sectorList of [[], [""], ["-1"], ["4", "bad"], ["1"]])
      expect(
        encounterProblem({
          ...draft,
          content: {
            encounter: scene,
            objectives: [{ ...battle, sectorList }, report],
          },
        }),
      ).toContain("field sectors");
    expect(
      encounterProblem({
        ...draft,
        content: {
          encounter: { ...scene, handIn: { ...scene.handIn, objectiveId: SECOND } },
          objectives,
        },
      }),
    ).toContain("reward");
  });
  it("allows one fixed sector matching the required village and rejects mixed routes", () => {
    const objectives = mission.content.objectives.map((o) => ({
      ...o,
      sectorType: "specific",
      sector: 0,
    }));
    const fixed = { ...mission, content: { ...mission.content, objectives } };
    const draft = QuestValidator.parse(QuestFormSchema.parse(fixed));
    expect(encounterSectorProblem(draft.content.objectives, 0)).toBeUndefined();
    expect(encounterSectorProblem(draft.content.objectives, 1)).toContain("sector");
    expect(encounterSectorProblem(definition.content.objectives, 0)).toBeUndefined();
    const landmark = {
      ...fixed,
      publicLocations: true,
      content: {
        ...fixed.content,
        objectives: objectives.map((o) => ({
          ...o,
          structureAssetId: "gate",
          locationName: "Gate",
          locationDescription: "A public entrance.",
        })),
      },
    };
    expect(
      QuestValidator.safeParse(landmark).error?.issues.some((issue) =>
        issue.message.includes("public structure"),
      ),
    ).toBe(true);
    for (const requiredVillage of [null, "", " "])
      expect(QuestValidator.safeParse({ ...fixed, requiredVillage }).success).toBe(
        false,
      );
    for (const patch of [{ sector: 1 }, { sectorType: "user_village" }]) {
      const mixed = objectives.map((o, i) => (i ? { ...o, ...patch } : o));
      expect(
        QuestValidator.safeParse({
          ...fixed,
          content: { ...fixed.content, objectives: mixed },
        }).success,
      ).toBe(false);
    }
  });
  it("keeps the fallback officer off a quest prop and its approach", () => {
    const map = sectorMap(6, 6);
    map.anchors.push({ key: "well", x: 2, y: 1, post: { side: 0, prop: "well" } });
    for (const latitude of [0, 3]) {
      const { actors } = villageCast(map, { longitude: 2, latitude });
      expect(actors).toHaveLength(1);
      expect(actors[0]).not.toMatchObject({ longitude: 2, latitude: 1 });
      expect(actors[0]).not.toMatchObject({ longitude: 2, latitude: 2 });
    }
  });
  it("keeps the introduction and completed climb on a permanent resident", () => {
    const briefing = {
      label: "The letter",
      line: "Send help.",
      prompt: "Where?",
      answer: "The first floor.",
    };
    const pyramid = {
      questId: "tower",
      briefing,
      ending: { ...briefing, label: "Safely home", line: "They all came back." },
    };
    const post = villagePost.parse({ side: 1, resident: dutyOfficer, pyramid });
    const map = sectorMap(6, 6);
    map.anchors.push({ key: "door", x: 2, y: 3, post });
    expect(unpackSectorMap(packSectorMap(map)).anchors.at(-1)?.post?.pyramid).toEqual(
      pyramid,
    );
    for (const resident of [undefined, { ...dutyOfficer, onVisit: true }])
      expect(villagePost.safeParse({ ...post, resident }).success).toBeFalse();
    expect(
      villagePost.safeParse({ ...post, pyramid: { ...pyramid, ending: undefined } })
        .success,
    ).toBeFalse();
  });
  it("packs companion assignments only with permanent residents", () => {
    const companion = {
      questId: "cargo",
      questType: "hunting" as const,
      prompt: "Read the seal",
      assignment: "Bring back the names.",
      searching: "No tracks yet.",
      returned: "The porters are safe.",
    };
    const post = villagePost.parse({ side: 1, resident: dutyOfficer, companion });
    const map = sectorMap(6, 6);
    map.anchors.push({ key: "cargo", x: 2, y: 3, post });
    expect(unpackSectorMap(packSectorMap(map)).anchors.at(-1)?.post?.companion).toEqual(
      companion,
    );
    for (const resident of [undefined, { ...dutyOfficer, onVisit: true }])
      expect(villagePost.safeParse({ ...post, resident }).success).toBeFalse();
    expect(
      villagePost.safeParse({
        ...post,
        companion: { ...companion, questType: "mission" },
      }).success,
    ).toBeFalse();
  });
  it("uses the combat outfit for a visiting thief and keeps unknown portraits off the actor", () => {
    const avatar = "https://utfs.io/f/061acfd1-d3c6-4cf7-b055-46483e03b4c4-9b12xj.png";
    const resident = { ...dutyOfficer, name: "Thief", onVisit: true };
    const visit = (npcPortrait?: string) => {
      const post = villagePost.parse({
        side: 1,
        resident: { ...resident, npcPortrait },
      });
      const map = sectorMap(6, 6);
      map.anchors.push({ key: "watch", x: 2, y: 3, post });
      const cast = villageCast(unpackSectorMap(packSectorMap(map)));
      expect(cast.actors).toHaveLength(0);
      const actor = cast.visitors.get("watch");
      expect(actor).toMatchObject({
        username: "Thief",
        avatar: null,
        avatarLight: null,
      });
      return actor?.spriteAppearance;
    };
    const outfit = visit(avatar);
    expect(outfit?.layers).toContainEqual({
      slot: "HEAD",
      profile: "hood",
      color: "black",
    });
    expect(outfit).toEqual(resolveWorldActorAppearance({ isAi: true, avatar }));
    expect(visit(avatar.replace("utfs.io", "example.com"))).toEqual(visit());
    expect(visit()).not.toEqual(outfit);
    for (const npcPortrait of [
      "data:image/png;base64,abc",
      `https://utfs.io/${"x".repeat(191)}`,
    ])
      expect(
        villagePost.safeParse({ side: 1, resident: { ...resident, npcPortrait } })
          .success,
      ).toBeFalse();
  });
  it("shares a visiting resident across posts without copying the outfit or changing the destination", () => {
    const map = sectorMap(8, 6);
    const resident = { ...dutyOfficer, name: "Merchant", onVisit: true as const };
    const post = villagePost.parse({
      side: 1,
      visitorFrom: "market",
      prop: "cart",
      propOnVisit: true,
    });
    expect(villagePost.safeParse({ ...post, resident }).success).toBeFalse();
    map.anchors.push(
      { key: "gate", x: 2, y: 3, post },
      { key: "well", x: 4, y: 3, post: { ...post, side: 0 } },
      { key: "market", x: 0, y: 3, post: { side: 1, resident } },
      { key: "desk", x: 6, y: 3, post: { side: 1, resident: dutyOfficer } },
    );
    const saved = unpackSectorMap(packSectorMap(map));
    const registry = mergeTerrainSpecs([]);
    expect(validateNormalizedSectorMap(saved, registry).success).toBeTrue();
    const route = { ...scene, briefing: { ...conversation, anchor: "well" } };
    expect(missingPost(route, saved.anchors)).toBeUndefined();
    const { actors, visitors, landmarks } = villageCast(saved);
    expect(actors.map((a) => a.username)).toEqual([dutyOfficer.name]);
    expect(visitors.get("well")).toMatchObject({
      username: resident.name,
      longitude: 4,
      latitude: 4,
      spriteAppearance: visitors.get("market")?.spriteAppearance,
    });
    expect(landmarks).toContainEqual({
      key: storyActorKey("post:well"),
      kind: "cart",
      x: 4,
      y: 4,
      facing: 2,
      besideResident: true,
      onVisit: "well",
    });
    for (const visitorFrom of ["missing", "gate", "well", "desk"]) {
      const anchors = saved.anchors.map((a) =>
        a.key === "gate" ? { ...a, post: { ...post, visitorFrom } } : a,
      );
      expect(
        validateNormalizedSectorMap({ ...saved, anchors }, registry).success,
      ).toBeFalse();
      expect(missingPost(route, anchors)).toContain("gate");
    }
  });
  it("uses the authored officer once and rejects competing appointments", () => {
    const map = sectorMap(6, 6);
    const hall = { longitude: 1, latitude: 1 };
    const post = {
      side: 1,
      resident: { ...dutyOfficer, name: "Saki", isDutyOfficer: true as const },
    };
    expect(villageCast(map, hall).actors).toHaveLength(1);
    expect(
      villagePost.safeParse({ ...post, resident: { ...post.resident, onVisit: true } })
        .success,
    ).toBe(false);
    map.anchors.push({ key: "dispatch", x: 2, y: 3, post });
    const saved = unpackSectorMap(packSectorMap(map));
    const { actors } = villageCast(saved, hall);
    expect(actors).toHaveLength(1);
    expect(actors[0]).toMatchObject({ username: "Saki", longitude: 2, latitude: 2 });
    saved.anchors.push({ key: "second", x: 4, y: 3, post });
    expect(
      validateNormalizedSectorMap(saved, mergeTerrainSpecs([])).errors.join(),
    ).toContain("Only one resident");
  });
  it("keeps the resident beside the approach on the wire and rejects overlapping posts", () => {
    const map = sectorMap(6, 6);
    map.anchors.push({
      key: "gate",
      x: 2,
      y: 3,
      post: {
        side: 1,
        prop: "gate",
        resident: {
          name: "Keeper",
          role: "Merchant",
          greeting: "Hello",
          attributes: [],
          gender: "Female",
          clothing: { top: "white", trousers: "black", footwear: "brown" },
        },
      },
    });
    const saved = unpackSectorMap(packSectorMap(map));
    const { actors, landmarks } = villageCast(saved);
    expect(actors[0]).toMatchObject({ longitude: 2, latitude: 2, username: "Keeper" });
    expect(landmarks).toEqual([
      {
        key: storyActorKey("post:gate"),
        kind: "gate",
        x: 2,
        y: 2,
        besideResident: true,
      },
    ]);
    expect(validateNormalizedSectorMap(saved, mergeTerrainSpecs([])).success).toBe(
      true,
    );
    saved.anchors.push({ key: "well", x: 2, y: 2, post: { side: 1, prop: "well" } });
    expect(
      validateNormalizedSectorMap(saved, mergeTerrainSpecs([])).errors.join(),
    ).toContain("overlaps");
  });
  it("resolves a tile-free Academy lesson and waits for the instructor before sparring", () => {
    const lesson = trackerQuest(
      QUEST,
      [
        getObjectiveSchema("start_battle").parse({
          task: "start_battle",
          id: FIRST,
          combatLesson: "First Spar",
          opponentAIs: [{ ids: ["teacher"], number: 1, quantity: 1 }],
        }),
      ],
      "starter",
      {
        consecutiveObjectives: true,
        maxCompletes: 1,
        content: {
          encounter: { ...scene, steps: [{ ...scene.steps[0], seconds: 0 }] },
        },
      },
    );
    const user = trackerUser([lesson], [], { ...gate, status: "AWAKE" });
    const idle = getNewTrackers(user, [{ task: "any" }]);
    expect(idle.consequences.some((c) => c.type === "combat")).toBeFalse();
    user.questData = idle.trackers;
    expect(getQuestTargetSectorsToCheck(user, idle.trackers)).toEqual([gate.sector]);
    const map = sectorMap(26, 26);
    map.anchors.push({
      key: "gate",
      x: gate.longitude,
      y: gate.latitude,
      post: { side: 1 },
    });
    const maps = new Map([[gate.sector, map]]);
    snapQuestTargetsToReachable(user, idle.trackers, maps);
    const start = { ...finish, task: "start_battle" } as const;
    expect(
      getNewTrackers(user, [{ ...start, text: "other" }]).consequences.some(
        (c) => c.type === "combat",
      ),
    ).toBeFalse();
    expect(getNewTrackers(user, [start]).consequences).toContainEqual(
      expect.objectContaining({
        type: "combat",
        combatLesson: "First Spar",
        questId: QUEST,
      }),
    );
    const guided = { ...user, tutorialOn: true, tutorialStep: 0 };
    expect(getGlobeQuestGoals(guided)).toEqual([]);
    expect(
      getNewTrackers(guided, [{ task: "any" }]).consequences.some(
        (c) => c.type === "combat",
      ),
    ).toBeFalse();
    expect(atHandIn(gate, scene, idle.trackers[0], true)).toBeTrue();
    map.anchors = [];
    snapQuestTargetsToReachable(user, idle.trackers, maps);
    expect(atHandIn(gate, scene, idle.trackers[0], true)).toBeFalse();
  });
  it("resolves moved posts, clears stale work and follows the completed hand-in stop", () => {
    const map = sectorMap(26, 26);
    const user = trackerUser([structuredClone(errand)], [], gate);
    const { trackers } = getNewTrackers(user, [{ task: "any" }]);
    const goal = trackers[0]?.goals.find((g) => g.id === FIRST);
    if (!goal) throw new Error("Missing first goal");
    goal.timestamp = new Date().toISOString();
    const post = { key: "gate", x: 4, y: 3, post: { side: 1 } };
    map.anchors.push(post);
    const maps = new Map([[1, map]]);
    expect(snapQuestTargetsToReachable(user, trackers, maps)).toBe(true);
    expect(goal).toMatchObject({ longitude: 4, latitude: 3 });
    expect(goal.timestamp).toBeUndefined();
    goal.done = true;
    post.x = 5;
    expect(snapQuestTargetsToReachable(user, trackers, maps)).toBe(true);
    expect(goal.longitude).toBe(5);
  });
  it("picks up a parcel only on the exact live stop, once, including after relocation", () => {
    const quest = structuredClone(mission);
    const pickup = getObjectiveSchema("collect_item").parse({
      ...quest.content.objectives[0],
      task: "collect_item",
      collectItemIds: ["parcel"],
    });
    quest.content.objectives[0] = pickup;
    expect(QuestValidator.safeParse(quest).success).toBe(true);
    expect(
      encounterProblem({
        ...quest,
        teamEnabled: false,
        content: {
          encounter: scene,
          objectives: [{ ...pickup, collect_time_minutes: 1 }],
        },
      }),
    ).toContain("timer");
    const location = { ...gate, village: { id: "v1", sector: 1 } };
    const user = trackerUser([quest], [], location);
    const collect = { ...finish, task: "collect_item" } as const;
    const pending = getNewTrackers(user, [
      { task: "any" },
      { task: "collect_item" },
      { ...collect, text: "other" },
    ]);
    expect(pending.consequences.some((c) => c.type === "add_item")).toBe(false);
    const goal = trackerGoal(pending, QUEST, FIRST);
    if (!goal) throw new Error("Missing pickup");
    expect(goal.done).toBe(false);
    Object.assign(goal, {
      sector: 305,
      longitude: 8,
      latitude: 4,
      timestamp: new Date().toISOString(),
    });
    const moved = trackerUser([quest], pending.trackers, location);
    const relocated = getNewTrackers(moved, [{ task: "any" }]);
    expect(trackerGoal(relocated, QUEST, FIRST)).toMatchObject({
      sector: gate.sector,
      longitude: gate.longitude,
      latitude: gate.latitude,
      done: false,
    });
    expect(goal.timestamp).toBeUndefined();
    const claimed = getNewTrackers(moved, [collect, collect]);
    expect(trackerGoal(claimed, QUEST, FIRST)?.done).toBe(true);
    expect(claimed.consequences.filter((c) => c.type === "add_item")).toEqual([
      { type: "add_item", ids: ["parcel"], questId: QUEST },
    ]);
    expect(
      getNewTrackers(trackerUser([quest], claimed.trackers, location), [
        collect,
      ]).consequences.some((c) => c.type === "add_item"),
    ).toBe(false);
    const tutorial = trackerUser([quest], [], {
      ...location,
      tutorialOn: true,
      tutorialStep: 0,
    });
    expect(
      trackerGoal(getNewTrackers(tutorial, [{ task: "collect_item" }]), QUEST, FIRST)
        ?.done,
    ).toBe(true);
  });
  it("shares the pickup duration with the ordinary tutorial tile and cancels on departure", () => {
    const quest = structuredClone(mission);
    const pickup = getObjectiveSchema("collect_item").parse({
      ...quest.content.objectives[0],
      task: "collect_item",
      collect_time_minutes: 0.5,
    });
    quest.content.objectives[0] = pickup;
    const user = trackerUser([quest], [], {
      ...gate,
      village: { id: "v1", sector: 1 },
    });
    const live = user.userQuests[0]?.quest;
    const stop = live?.content.encounter?.steps[0];
    if (!live || !stop) throw new Error("Missing pickup stop");
    stop.seconds = 0;
    expect(QuestValidator.safeParse(quest).success).toBe(true);
    const pending = getNewTrackers(user, [{ task: "collect_item" }]);
    expect(trackerGoal(pending, QUEST, FIRST)?.timestamp).toBeUndefined();
    expect(encounterJourney(live, pending.trackers[0])?.step.seconds).toBe(30);
    const started = trackerGoal(pending, QUEST, FIRST);
    if (!started) throw new Error("Missing pickup");
    started.timestamp = new Date().toISOString();
    const departure = getNewTrackers(
      trackerUser([quest], pending.trackers, { ...gate, longitude: 10 }),
      [{ task: "collect_item" }],
    );
    expect(trackerGoal(departure, QUEST, FIRST)?.timestamp).toBeUndefined();
    expect(departure.consequences).toContainEqual({
      type: "update_user",
      ids: [QUEST],
    });
    const tutorial = { ...gate, tutorialOn: true, tutorialStep: 0 };
    const collecting = getNewTrackers(trackerUser([quest], [], tutorial), [
      { task: "collect_item" },
    ]);
    const goal = trackerGoal(collecting, QUEST, FIRST);
    if (!goal?.timestamp || !goal.collectDeadline)
      throw new Error("Missing pickup deadline");
    expect(Date.parse(goal.collectDeadline) - Date.parse(goal.timestamp)).toBe(30000);
    const left = getNewTrackers(
      trackerUser([quest], collecting.trackers, { ...tutorial, longitude: 10 }),
      [{ task: "collect_item" }],
    );
    expect(trackerGoal(left, QUEST, FIRST)?.timestamp).toBeUndefined();
    expect(trackerGoal(left, QUEST, FIRST)?.collectDeadline).toBeUndefined();
  });
  it("keeps the gate pending across arrival and passive checks, including at an instant action", () => {
    const user = trackerUser([errand], [], gate);
    expect(getArrivalQuestTriggers(user, gate).shouldCheckQuest).toBe(false);
    const arrival = getNewTrackers(user, [
      { task: "any" },
      { task: "move_to_location" },
    ]);
    expect(trackerGoal(arrival, QUEST, FIRST)?.done).toBe(false);
    const swept = getNewTrackers(user, [finish]);
    expect(trackerGoal(swept, QUEST, FIRST)?.done).toBe(true);
    expect(trackerGoal(swept, QUEST, SECOND)?.done).toBe(false);
    const atWell = trackerUser([errand], swept.trackers, well);
    expect(getArrivalQuestTriggers(atWell, well).shouldCheckQuest).toBe(false);
    expect(
      trackerGoal(
        getNewTrackers(atWell, [{ ...finish, contentId: SECOND }]),
        QUEST,
        SECOND,
      )?.done,
    ).toBe(true);
  });
  it("sends the player back to the same attendant after collecting water, including on reload", () => {
    const swept = getNewTrackers(trackerUser([errand], [], gate), [finish]);
    const outbound = encounterJourney(definition, swept.trackers[0]);
    expect(outbound?.destination?.id).toBe(SECOND);
    const water = getNewTrackers(trackerUser([errand], swept.trackers, well), [
      { ...finish, contentId: SECOND },
    ]);
    expect(water.consequences).toContainEqual({
      type: "update_user",
      ids: [QUEST],
    });
    const resumed = trackerUser([errand], structuredClone(water.trackers), well);
    const tracker = resumed.questData?.find((t) => t.id === QUEST);
    const trip = encounterJourney(definition, tracker);
    expect(trip?.returning).toBe(true);
    expect(trip?.destination?.id).toBe(FIRST);
    expect(atHandIn(well, scene, tracker)).toBe(false);
    expect(atHandIn({ ...gate, sector: 2 }, scene, tracker)).toBe(false);
    expect(atHandIn(gate, scene, tracker)).toBe(true);
    expect(getGlobeQuestGoals(resumed).map((g) => g.tile)).toEqual([
      { col: gate.longitude, row: gate.latitude },
    ]);
    expect(
      getGlobeQuestGoals({ ...resumed, tutorialOn: true, tutorialStep: 0 }),
    ).toEqual([]);
  });
  it("checks the location and scoped event and leaves cloned travel objectives alone", () => {
    const clone = { ...errand, id: "clone" };
    const elsewhere = getNewTrackers(trackerUser([errand], [], well), [finish]);
    expect(trackerGoal(elsewhere, QUEST, FIRST)?.done).toBe(false);
    const wrong = getNewTrackers(trackerUser([errand, clone], [], gate), [
      { ...finish, text: clone.id },
    ]);
    expect(trackerGoal(wrong, QUEST, FIRST)?.done).toBe(false);
    expect(trackerGoal(wrong, clone.id, FIRST)?.done).toBe(true);
  });
  it("preserves the guided arrival for the tutorial", () => {
    const user = trackerUser([errand], [], {
      ...gate,
      tutorialOn: true,
      tutorialStep: 0,
    });
    expect(getArrivalQuestTriggers(user, gate).shouldCheckQuest).toBe(true);
    expect(
      trackerGoal(getNewTrackers(user, [{ task: "move_to_location" }]), QUEST, FIRST)
        ?.done,
    ).toBe(true);
  });
  it("rejects early, cancelled, replaced or abandoned starts", () => {
    const start = new Date(0).toISOString();
    expect(canFinishInteraction(start, start, SWEEP_MS - 1, 5)).toBe(false);
    expect(canFinishInteraction(start, start, SWEEP_MS, 5)).toBe(true);
    expect(canFinishInteraction(undefined, start, SWEEP_MS, 5)).toBe(false);
    expect(
      canFinishInteraction(new Date(10).toISOString(), start, SWEEP_MS + 20, 5),
    ).toBe(false);
    expect(canFinishInteraction(start, start, 60000, 5)).toBe(false);
  });
});
