import { describe, expect, it } from "bun:test";
import {
  MAP_WAKE_ISLAND_SECTOR,
  VILLAGE_SYNDICATE_ID,
  VILLAGE_WAKE_ISLAND_ID,
} from "@/drizzle/constants";
import { getNewTrackers } from "@/libs/quest";
import {
  hasBriefingNotes,
  hasFieldNotes,
  residentGreeting,
  residentStory,
  residentVillage,
} from "@/libs/quest/residentStory";
import { getReward } from "@/libs/quest/rewards";
import { dutyOfficer } from "@/libs/quest/villageOfficer";
import {
  encounterProblem,
  missingFieldPost,
  missingPost,
  type PostDialogue,
  usesEncounterPosts,
} from "@/validators/encounter";
import { QuestFormSchema, QuestTracker, QuestValidator } from "@/validators/objectives";
import { letterQuest, trackerQuest, trackerUser } from "../../setup/quest";

const line = { line: "How is training going?", questions: [] };
const visit = {
  briefing: { ...line, anchor: "hall", boardAnchor: "contact" },
  topics: [
    { ...line, objectiveId: "spar", label: "Practice" },
    { ...line, objectiveId: "train", label: "Level up" },
    { ...line, objectiveId: "fight", label: "Battle" },
  ],
  ending: { line: "You did it.", questions: [], label: "Results" },
} satisfies PostDialogue;
const daily = trackerQuest(
  "training",
  [
    { id: "spar", task: "spars_won", value: 2, nextObjectiveId: "train" },
    { id: "train", task: "user_level", value: 3, nextObjectiveId: "fight" },
    { id: "fight", task: "pvp_kills", value: 2 },
  ],
  "daily",
  {
    description: "Train.",
    successDescription: "Well done.",
    tierLevel: null,
    startsAt: null,
    content: { postDialogue: visit },
  },
);
const user = trackerUser([daily], [], {
  status: "AWAKE",
  tutorialOn: false,
  village: { id: "v1", type: "VILLAGE", sector: 1 },
});
const home = residentVillage(user);
const quest = user.userQuests[0]?.quest;
if (!home || !quest) throw new Error("Missing training quest or village");
const attempt = { id: "row", startedAt: new Date(0), completed: 0 };
const fresh = QuestTracker.parse({
  id: quest.id,
  startAt: attempt.startedAt.toISOString(),
});
const midway = QuestTracker.parse({
  ...fresh,
  goals: [
    { id: "spar", done: true, selectedNextObjectiveId: "train" },
    { id: "train", done: true, selectedNextObjectiveId: "fight" },
  ],
});
const done = QuestTracker.parse({
  ...fresh,
  goals: [...midway.goals, { id: "fight", value: 2 }],
});
const receipt = { ...attempt, id: "paid", completed: 1, endAt: new Date(1) };

describe("Optional resident posts", () => {
  it("keeps squad briefings bound to the current assignment and its published commander", () => {
    const orders = {
      ...quest,
      questType: "anbu" as const,
      consecutiveObjectives: true,
    };
    expect(encounterProblem(orders)).toBeUndefined();
    expect(residentStory(home, orders, attempt, midway)).toMatchObject({
      post: "hall",
      label: "Battle",
      topics: [{ objectiveId: "fight" }],
    });
    const settled = {
      ...midway,
      goals: [...midway.goals, { ...done.goals[2]!, done: true }],
    };
    expect(residentStory(home, orders, attempt, settled)?.label).toBe("Results");
    expect(residentStory(home, orders, attempt, fresh)?.label).toBe("Practice");
  });

  it("uses a home briefing for fixed solo event victories and keeps earlier credit", () => {
    const duel = {
      task: "defeat_opponents",
      completionOutcome: "Win",
      sectorType: "specific",
      locationType: "specific",
      sector: 51,
      longitude: 6,
      latitude: 7,
    };
    const route = trackerQuest(
      quest.id,
      [
        { ...duel, id: "spar", nextObjectiveId: "train" },
        { ...duel, id: "train", nextObjectiveId: "fight" },
        { ...duel, id: "fight" },
      ],
      "event",
      { consecutiveObjectives: true, content: { postDialogue: visit } },
    );
    const run = trackerUser([route]).userQuests[0]!.quest;
    expect(encounterProblem(run)).toBeUndefined();
    expect(hasBriefingNotes(run)).toBe(true);
    expect(residentStory(home, run, attempt, midway)?.label).toBe("Battle");
    expect(residentStory(home, run, receipt)?.dialogue.line).toBe("You did it.");
    expect(
      residentStory(home, run, { ...attempt, endAt: new Date() }, midway),
    ).toBeUndefined();
    for (const patch of [{ teamEnabled: true }, { consecutiveObjectives: false }]) {
      const invalid = { ...run, ...patch };
      expect(encounterProblem(invalid)).toBeDefined();
      expect(hasBriefingNotes(invalid)).toBe(false);
    }
    for (const patch of [
      { task: "dialog" },
      { completionOutcome: "Any" },
      { failObjectiveId: "fight" },
      { sectorType: "from_list" },
      { locationType: "random" },
      { overworldPlacementId: "bridge" },
    ]) {
      const invalid = structuredClone(run);
      Object.assign(invalid.content.objectives[0]!, patch);
      expect(encounterProblem(invalid)).toBeDefined();
      expect(hasBriefingNotes(invalid)).toBe(false);
    }
    run.content.sceneCharacters = ["watchman"];
    expect(hasBriefingNotes(run)).toBe(false);
  });
  it("offers a home briefing for one random village delivery without changing its destination", () => {
    const route = trackerQuest(
      quest.id,
      [
        {
          id: "spar",
          task: "move_to_location",
          sectorType: "user_village",
          locationType: "random",
        },
      ],
      "event",
      {
        requiredVillage: home.id,
        consecutiveObjectives: true,
        content: {
          postDialogue: {
            ...visit,
            briefing: { ...line, anchor: "hall" },
            topics: [visit.topics[0]],
          },
        },
      },
    );
    const run = trackerUser([route]).userQuests[0]!.quest;
    const saved = QuestTracker.parse({
      ...fresh,
      goals: [
        {
          id: "spar",
          done: false,
          sector: 1,
          longitude: 8,
          latitude: 7,
          locationChecked: true,
        },
      ],
    });
    expect(encounterProblem(run)).toBeUndefined();
    expect(hasBriefingNotes(run)).toBe(true);
    expect(residentStory(home, run, attempt, saved)?.label).toBe("Practice");
    expect(residentStory(home, run, receipt)?.label).toBe("Results");
    expect(
      residentStory(home, { ...run, hidden: true }, attempt, saved),
    ).toBeUndefined();
    expect(saved.goals[0]).toMatchObject({
      sector: 1,
      longitude: 8,
      latitude: 7,
      done: false,
    });
    expect(encounterProblem({ ...run, teamEnabled: true })).toBeDefined();
    for (const override of [
      { sectorType: "specific" },
      { locationType: "specific" },
      { nextObjectiveId: "spar" },
      { failObjectiveId: "spar" },
      { resetObjectiveId: "spar" },
      { overworldPlacementId: "village" },
      { hideLocation: true },
      { attackers: [{}] },
    ]) {
      const changed = structuredClone(run);
      Object.assign(changed.content.objectives[0]!, override);
      expect(encounterProblem(changed)).toBeDefined();
    }
  });

  it("keeps each stop on a solo survey available without requiring a visit", () => {
    const location = {
      sector: 51,
      longitude: 6,
      latitude: 7,
      sectorType: "specific",
      locationType: "specific",
    } as const;
    const route = trackerQuest(
      quest.id,
      [
        {
          ...location,
          id: "spar",
          task: "collect_item",
          collectItemIds: ["map"],
          nextObjectiveId: "train",
        },
        {
          ...location,
          id: "train",
          task: "defeat_opponents",
          sectorType: "from_list",
          sectorList: ["51"],
          completionOutcome: "Win",
          nextObjectiveId: "fight",
        },
        { ...location, id: "fight", task: "move_to_location" },
      ],
      "event",
      { consecutiveObjectives: true, content: { postDialogue: visit } },
    );
    const run = trackerUser([route]).userQuests[0]!.quest;
    expect(encounterProblem(run)).toBeUndefined();
    expect(hasBriefingNotes(run)).toBe(true);
    expect(residentStory(home, run, attempt, fresh)?.label).toBe("Practice");
    expect(residentStory(home, run, attempt, midway)?.label).toBe("Battle");
    expect(residentStory(home, run, receipt)?.label).toBe("Results");
    expect(residentStory(home, { ...run, hidden: true }, receipt)).toBeUndefined();
    expect(encounterProblem({ ...run, teamEnabled: true })).toBeDefined();
    for (const override of [
      { sectorList: ["51", "52"] },
      { sectorList: ["52"] },
      { completionOutcome: "Lose" },
      { failObjectiveId: "fight" },
      { nextObjectiveId: "spar" },
      { hideLocation: true },
    ]) {
      const changed = structuredClone(run);
      Object.assign(changed.content.objectives[1]!, override);
      expect(encounterProblem(changed)).toBeDefined();
    }
  });

  it("keeps a team’s public fight at its mark while each member can visit home", () => {
    const route = trackerQuest(
      quest.id,
      [
        {
          id: "spar",
          task: "defeat_opponents",
          completionOutcome: "Win",
          sectorType: "specific",
          locationType: "specific",
          sector: 51,
          longitude: 6,
          latitude: 7,
          structureAssetId: "lair",
        },
      ],
      "event",
      {
        consecutiveObjectives: true,
        teamEnabled: true,
        publicLocations: true,
        content: { postDialogue: { ...visit, topics: visit.topics.slice(0, 1) } },
      },
    );
    const run = trackerUser([route]).userQuests[0]!.quest;
    expect(encounterProblem(run)).toBeUndefined();
    expect(hasBriefingNotes(run)).toBe(true);
    expect(residentStory(home, run, attempt, fresh)?.label).toBe("Practice");
    expect(residentStory(home, run, receipt)?.label).toBe("Results");
    expect(hasFieldNotes(run)).toBe(false);
    expect(encounterProblem({ ...run, publicLocations: false })).toBeDefined();
    run.content.objectives[0]!.structureAssetId = "";
    expect(encounterProblem(run)).toBeDefined();
    expect(hasBriefingNotes(run)).toBe(false);
  });

  it("keeps a PvP report on the current assignment and preserves its win rules", () => {
    const report = trackerQuest(
      quest.id,
      [{ id: "fight", task: "pvp_kills", value: 2 }],
      "pvp",
      {
        consecutiveObjectives: true,
        content: { postDialogue: { ...visit, topics: visit.topics.slice(2) } },
      },
    );
    const actor = trackerUser([report]);
    const run = actor.userQuests[0]!.quest;
    expect(encounterProblem(run)).toBeUndefined();
    const win = (inWarTornSector: boolean) => {
      actor.questData = getNewTrackers(actor, [{ task: "pvp_kills", increment: 1 }], {
        inWarTornSector,
        isWarParticipant: false,
      }).trackers;
      return actor.questData.find((t) => t.id === run.id);
    };
    expect(residentStory(home, run, attempt, win(false))?.label).toBe("Battle");
    expect(residentStory(home, run, attempt, win(true))?.label).toBe("Battle");
    expect(residentStory(home, run, attempt, win(true))?.label).toBe("Results");
    expect(residentStory(home, run, { ...attempt, completed: 1 })).toBeUndefined();
  });

  it("keeps both victory tallies available regardless of a story’s editor links", () => {
    const record = trackerQuest(
      quest.id,
      [
        { id: "spar", task: "pvp_kills", value: 2 },
        { id: "train", task: "arena_kills", value: 3, nextObjectiveId: "spar" },
      ],
      "story",
      { content: { postDialogue: { ...visit, topics: visit.topics.slice(0, 2) } } },
    );
    const run = trackerUser([record]).userQuests[0]!.quest;
    expect(encounterProblem(run)).toBeUndefined();
    expect(residentStory(home, run, attempt, fresh)?.topics).toHaveLength(2);
    const save = QuestTracker.parse({
      ...fresh,
      goals: [
        { id: "spar", value: 2, done: true },
        { id: "train", value: 1 },
      ],
    });
    expect(residentStory(home, run, attempt, save)?.topics).toEqual(
      visit.topics.slice(1, 2),
    );
    expect(residentStory(home, run, receipt)?.dialogue).toEqual(visit.ending);
    for (const patch of [{ teamEnabled: true }, { consecutiveObjectives: true }])
      expect(encounterProblem({ ...run, ...patch })).toBeDefined();
    run.content.objectives[0] = { ...quest.content.objectives[1]!, id: "spar" };
    expect(encounterProblem(run)).toBeDefined();
  });

  it("reads a solo PvP event at the counter without imposing a mission sector", () => {
    const event = trackerQuest(
      quest.id,
      [{ id: "fight", task: "pvp_kills", value: 1 }],
      "event",
      {
        consecutiveObjectives: true,
        content: { postDialogue: { ...visit, topics: visit.topics.slice(2) } },
      },
    );
    const actor = trackerUser([event]);
    const run = actor.userQuests[0]!.quest;
    expect(encounterProblem(run)).toBeUndefined();
    expect(residentStory(home, run, attempt, fresh)?.label).toBe("Battle");
    const result = getNewTrackers(actor, [{ task: "pvp_kills", increment: 1 }], {
      inWarTornSector: false,
      isWarParticipant: false,
    });
    const complete = result.trackers.find((t) => t.id === run.id);
    expect(residentStory(home, run, attempt, complete)?.label).toBe("Results");
    expect(residentStory(home, run, receipt)?.dialogue).toEqual(visit.ending);
  });

  it("keeps the later event lesson after a smaller victory reward is collected", () => {
    const event = trackerQuest(
      quest.id,
      [
        { id: "train", task: "pvp_kills", value: 5 },
        { id: "spar", task: "pvp_kills", value: 1, reward_money: 5 },
      ],
      "event",
      { content: { postDialogue: { ...visit, topics: visit.topics.slice(0, 2) } } },
    );
    const run = trackerUser([event]).userQuests[0]!.quest;
    expect(encounterProblem(run)).toBeUndefined();
    const save = QuestTracker.parse({
      ...fresh,
      goals: [
        { id: "spar", value: 1, done: true, collected: true },
        { id: "train", value: 1 },
      ],
    });
    expect(residentStory(home, run, attempt, save)?.topics).toEqual(
      visit.topics.slice(1, 2),
    );
    expect(residentStory(home, run, receipt)?.dialogue).toEqual(visit.ending);
    expect(encounterProblem({ ...run, teamEnabled: true })).toBeDefined();
  });

  it("keeps every open event log topic, victory and payout on an existing save", () => {
    const order = trackerQuest(
      quest.id,
      [
        {
          id: "spar",
          task: "complete_specific_quest",
          completeQuestIds: ["race"],
          value: 2,
        },
        {
          id: "train",
          task: "complete_specific_quest",
          completeQuestIds: ["haul"],
          value: 1,
        },
        {
          id: "fight",
          task: "defeat_opponents",
          completionOutcome: "Win",
          locationType: "specific",
          sectorType: "specific",
          hideLocation: true,
          successDescription: "The watch ends.",
          reward_money: 5,
        },
      ],
      "event",
      { content: { postDialogue: visit, reward: { reward_money: 15 } } },
    );
    const run = trackerUser([order]).userQuests[0]!.quest;
    expect(encounterProblem(run)).toBeUndefined();
    expect(hasBriefingNotes(run)).toBe(false);
    const save = QuestTracker.parse({
      ...fresh,
      goals: [
        { id: "train", done: true, collected: true },
        { id: "spar", value: 1 },
      ],
    });
    expect(
      residentStory(home, run, attempt, save)?.topics.map((t) => t.objectiveId),
    ).toEqual(["spar", "fight"]);
    for (const patch of [
      { hidden: true },
      { startsAt: "2100-01-01" },
      { endsAt: "2001-01-01" },
    ])
      expect(residentStory(home, { ...run, ...patch }, attempt, save)).toBeUndefined();
    for (const patch of [{ teamEnabled: true }, { consecutiveObjectives: true }])
      expect(encounterProblem({ ...run, ...patch })).toBeDefined();
    for (const patch of [
      { topics: [] },
      { ending: undefined },
      { topics: visit.topics.slice(1) },
    ])
      expect(
        encounterProblem({
          ...run,
          content: { ...run.content, postDialogue: { ...visit, ...patch } },
        }),
      ).toBeDefined();
    for (const patch of [
      { hideLocation: false },
      { resetObjectiveId: "spar" },
      { task: "dialog" },
    ]) {
      const bad = structuredClone(run);
      Object.assign(bad.content.objectives[2]!, patch);
      expect(encounterProblem(bad)).toBeDefined();
    }
    const settled = QuestTracker.parse({
      ...fresh,
      goals: [
        { id: "spar", done: true, value: 2 },
        { id: "train", done: true, collected: true },
        { id: "fight", done: true },
      ],
    });
    expect(residentStory(home, run, attempt, settled)?.label).toBe("Results");
    expect(residentStory(home, run, receipt)?.label).toBe("Results");
    expect(getReward(trackerUser([order], [settled]), order.id)).toMatchObject({
      resolved: true,
      rewards: { reward_money: 20 },
      notifications: ["The watch ends."],
    });
  });
  it("allows scene-free solo starter briefings only when the entire route is unillustrated", () => {
    const draft = { ...daily, questType: "starter", consecutiveObjectives: true };
    const plain = QuestValidator.parse(draft);
    expect(hasBriefingNotes(plain)).toBe(true);
    expect(hasBriefingNotes(quest)).toBe(false);
    expect(hasBriefingNotes({ ...plain, teamEnabled: true })).toBe(false);
    expect(hasBriefingNotes({ ...plain, consecutiveObjectives: false })).toBe(false);
    expect(
      hasBriefingNotes({
        ...plain,
        content: { ...plain.content, postDialogue: undefined },
      }),
    ).toBe(false);
    const art = structuredClone(plain);
    art.content.sceneCharacters = ["watchman"];
    expect(hasBriefingNotes(art)).toBe(false);
    art.content.sceneCharacters = [];
    art.content.objectives[2]!.sceneBackground = "summit";
    expect(hasBriefingNotes(art)).toBe(false);
  });
  it("keeps the ending and first-time notices without replaying field victories", () => {
    const battle = {
      id: "fight",
      task: "defeat_opponents",
      completionOutcome: "Win",
      opponentAIs: [{ ids: ["guard"], number: 1 }],
      successDescription: "The guard yields.",
      nextObjectiveId: "report",
      reward_money: 5,
    };
    const report = {
      id: "report",
      task: "user_level",
      value: 60,
      successDescription: "A new page in the book.",
    };
    const route = trackerQuest("watch", [battle, report], "starter", {
      consecutiveObjectives: true,
      successDescription: "Five returned.",
      content: { postDialogue: visit, reward: { reward_money: 10 } },
    });
    const first = getNewTrackers(trackerUser([route]), [{ task: "any" }]);
    const won = getNewTrackers(trackerUser([route], first.trackers), [
      { task: "defeat_opponents", contentId: "guard", text: "Won" },
    ]);
    expect(won.notifications).toContain(battle.successDescription);
    const claim = (level = 60) =>
      getReward(
        trackerUser([route], structuredClone(won.trackers), { level }),
        route.id,
      );
    expect(claim()).toMatchObject({
      resolved: true,
      notifications: [report.successDescription],
      userQuest: { quest: { successDescription: "Five returned." } },
      rewards: { reward_money: 15 },
    });
    battle.completionOutcome = "Any";
    expect(claim().notifications).toEqual([
      battle.successDescription,
      report.successDescription,
    ]);
    battle.completionOutcome = "Win";
    expect(claim(50)).toMatchObject({
      resolved: false,
      notifications: [battle.successDescription],
      rewards: { reward_money: 5 },
    });
  });
  it.each(["field", "illustrated", "medical", "hidden", "unbound"] as const)(
    "retains unreported notices in a %s victory payout",
    (mode) => {
      const illustrated = mode === "illustrated";
      const battle = (id: string, nextObjectiveId?: string) => ({
        id,
        task: "defeat_opponents",
        completionOutcome: "Win",
        sectorType: "specific",
        locationType: "specific",
        sector: 5,
        longitude: id === "spar" ? 6 : 7,
        latitude: 2,
        description: "Stand guard.",
        successDescription:
          id === "spar" ? "The first gate opens." : "The last guard nods.",
        reward_money: 3,
        nextObjectiveId,
        opponentAIs: [{ ids: ["guard"], number: 1 }],
      });
      const steps = illustrated
        ? [battle("spar", "fight"), battle("fight")]
        : [
            {
              id: "open",
              task: "dialog",
              nextObjectiveId: [{ text: "Yes", nextObjectiveId: "spar" }],
            },
            battle("spar", "fight"),
            battle("fight", "win"),
            { id: "win", task: "win_quest" },
          ];
      const type = illustrated ? "event" : mode === "medical" ? "medical" : "story";
      const order = trackerQuest("report", steps, type, {
        consecutiveObjectives: true,
        hidden: mode === "hidden",
        successDescription: "Both gates are open.",
        content: {
          sceneBackground: illustrated ? "wood" : undefined,
          postDialogue: illustrated
            ? visit
            : mode === "unbound"
              ? undefined
              : {
                  topics: [
                    {
                      objectiveId: "open",
                      greetings: [
                        { villageId: "v1", anchor: "hall", line: "A sealed letter." },
                      ],
                    },
                  ],
                },
        },
      });
      const goals = steps.map(({ id }, index) => ({
        id,
        done: true,
        selectedNextObjectiveId: steps[index + 1]?.id,
      }));
      const player = trackerUser(
        [order],
        [QuestTracker.parse({ id: order.id, goals })],
      );
      if (mode === "hidden") {
        expect(getReward(structuredClone(player), order.id).resolved).toBe(false);
        player.role = "CONTENT";
      }
      const claim = getReward(player, order.id);
      expect(claim.resolved).toBe(true);
      expect(claim.rewards.reward_money).toBe(6);
      expect(claim.userQuest?.quest.successDescription).toBe("Both gates are open.");
      expect(claim.notifications).toEqual(
        illustrated
          ? []
          : mode === "field"
            ? ["The first gate opens."]
            : ["The first gate opens.", "The last guard nods."],
      );
    },
  );
  it("finds the tutor's letter by its place in the story even if the editor reorders the rows", () => {
    const letter = trackerUser([letterQuest()]).userQuests[0]?.quest;
    if (!letter) throw new Error("Missing chapter");
    letter.content.objectives.reverse();
    expect(hasFieldNotes(letter)).toBe(true);
  });

  it("offers a letter at Global ANBU HQ without moving home visits to Wake Island", () => {
    const visitor = { ...user, sector: MAP_WAKE_ISLAND_SECTOR };
    const letter = { ...letterQuest(), questType: "story" as const };
    const story = trackerUser([letter]).userQuests[0]!.quest;
    const tracker = QuestTracker.parse({ ...fresh, id: letter.id });
    const island = residentVillage(visitor, story);
    expect(island?.id).toBe(VILLAGE_WAKE_ISLAND_ID);
    expect(residentVillage(visitor, quest)).toEqual(home);
    expect(residentStory(island, story, attempt, tracker)).toBeUndefined();
    const topic = story.content.postDialogue?.topics[0];
    if (!topic || !("greetings" in topic)) throw new Error("Missing greeting");
    topic.greetings.push({
      villageId: VILLAGE_WAKE_ISLAND_ID,
      anchor: "hq.dispatch",
      line: "A dispatch from the harbour.",
    });
    expect(residentStory(island, story, attempt, tracker)?.post).toBe("hq.dispatch");
    expect(residentStory(home, story, attempt, tracker)?.post).toBe("academy.tutor");
    expect(residentVillage({ ...visitor, status: "BATTLE" }, story)).toBeUndefined();
  });

  it("allows local story letters on solo routes without introducing separate receipts", () => {
    const letter = { ...letterQuest(), questType: "story" as const };
    const run = trackerUser([letter]).userQuests[0]!;
    const tracker = QuestTracker.parse({ ...fresh, id: letter.id });
    expect(encounterProblem(run.quest)).toBeUndefined();
    expect(hasFieldNotes(run.quest)).toBe(true);
    expect(residentStory(home, run.quest, attempt, tracker)?.letter?.id).toBe("open");
    expect(residentStory(home, run.quest, receipt, tracker)).toBeUndefined();
    for (const patch of [{ teamEnabled: true }, { consecutiveObjectives: false }]) {
      const invalid = { ...run.quest, ...patch };
      expect(encounterProblem(invalid)).toBeDefined();
      expect(hasFieldNotes(invalid)).toBe(false);
    }
    for (const postDialogue of [visit, { topics: [] }]) {
      expect(
        encounterProblem({
          ...run.quest,
          content: { ...run.quest.content, postDialogue },
        }),
      ).toBeDefined();
    }
  });

  it("binds starter greetings only to selected objectives and each home's permanent post", () => {
    const hall = { villageId: home.id, anchor: "hall", line: "A signature." };
    const board = { villageId: VILLAGE_SYNDICATE_ID, anchor: "board", line: "A mark." };
    const topic = { objectiveId: "spar", greetings: [hall, board] };
    const draft = {
      ...daily,
      questType: "starter",
      consecutiveObjectives: true,
      content: { ...daily.content, postDialogue: { topics: [topic] } },
    };
    const saved = QuestValidator.parse(QuestFormSchema.parse(draft)).content
      .postDialogue!;
    expect(saved).toEqual(draft.content.postDialogue);
    const post = { key: "hall", post: { side: 1, resident: dutyOfficer } };
    expect(missingPost(saved, [post], home.id)).toBeUndefined();
    expect(missingPost(saved, [post], board.villageId)).toContain("board");
    const visitor = {
      ...post,
      post: { side: 1, resident: { ...dutyOfficer, onVisit: true as const } },
    };
    expect(missingPost(saved, [visitor], home.id)).toContain("permanent");
    for (const topics of [
      [topic, topic],
      [{ ...topic, objectiveId: "unknown" }],
      [{ ...topic, greetings: [hall, hall] }],
    ]) {
      expect(
        QuestValidator.safeParse({
          ...draft,
          content: { ...draft.content, postDialogue: { topics } },
        }).success,
      ).toBe(false);
    }
    const player = trackerUser([{ ...draft, questType: "starter" }], [fresh], {
      status: "AWAKE",
      tutorialOn: false,
      village: home,
    });
    expect(residentGreeting(player, home.sector, post)).toBe(hall.line);
    expect(residentGreeting(player, home.sector, visitor)).toBeUndefined();
    expect(residentGreeting(player, home.sector + 1, post)).toBeUndefined();
    expect(
      residentGreeting({ ...player, tutorialOn: true }, home.sector, post),
    ).toBeUndefined();
    expect(
      residentGreeting({ ...player, questData: [midway] }, home.sector, post),
    ).toBeUndefined();
    player.userQuests[0]!.endAt = new Date();
    expect(residentGreeting(player, home.sector, post)).toBeUndefined();
  });

  it.each(["daily", "achievement", "tier"])(
    "preserves %s dialogue through the staff form and server validator",
    (questType) => {
      const draft = QuestFormSchema.parse({
        ...daily,
        questType,
        tierLevel: questType === "tier" ? 1 : null,
      });
      expect(QuestValidator.parse(draft).content.postDialogue).toEqual(visit);
    },
  );

  it("rejects missions and village-specific board overrides", () => {
    expect(encounterProblem({ ...quest, questType: "mission" })).toBeDefined();
    expect(encounterProblem({ ...quest, requiredVillage: home.id })).toBeDefined();
  });

  it("pairs every objective ID with exactly one topic", () => {
    const { topics } = visit;
    const { objectives } = quest.content;
    const duplicate = topics.map((t, i) => (i ? t : { ...t, objectiveId: "train" }));
    for (const patch of [
      { postDialogue: { ...visit, topics: topics.slice(1) } },
      { postDialogue: { ...visit, topics: duplicate } },
      { objectives: objectives.map((o, i) => (i ? o : { ...o, id: "train" })) },
    ]) {
      const content = { ...daily.content, ...patch };
      const result = QuestValidator.safeParse({ ...daily, content });
      expect(result.error?.issues.map((issue) => issue.path)).toContainEqual([
        "content",
        "postDialogue",
      ]);
    }
  });

  it("checks each permanent speaker on its own map, independent of patrol sectors", () => {
    const board = { ...home, id: VILLAGE_SYNDICATE_ID, type: "OUTLAW" as const };
    const local = { ...visit, briefing: { ...line, anchor: "hall" } };
    expect(usesEncounterPosts(null, local, board)).toBe(false);
    expect(usesEncounterPosts(null, visit, board)).toBe(true);
    expect(usesEncounterPosts(null, visit, home)).toBe(true);
    expect(usesEncounterPosts(home.id, local, board)).toBe(false);
    expect(residentStory(board, quest, attempt, fresh)?.post).toBe("contact");
    const post = { side: 1, resident: dutyOfficer };
    const hall = [{ key: "hall", post }];
    const contact = [{ key: "contact", post }];
    expect(missingPost(visit, hall, home.id)).toBeUndefined();
    expect(missingPost(visit, hall, board.id)).toContain("contact");
    expect(missingPost(visit, contact, board.id)).toBeUndefined();
    expect(missingPost(visit, contact, home.id)).toContain("hall");
    expect(
      missingFieldPost(visit, [], 4, [{ objectiveId: "fight", sectors: [4] }]),
    ).toBeUndefined();
  });

  it("rejects transient and borrowed speakers even when a visitor can be resolved", () => {
    const post = { side: 1, resident: { ...dutyOfficer, onVisit: true as const } };
    expect(missingPost(visit, [{ key: "hall", post }], home.id)).toContain("hall");
    const borrowed = [
      { key: "source", post },
      { key: "hall", post: { side: 1, visitorFrom: "source" } },
    ];
    expect(missingPost(visit, borrowed, home.id)).toContain("hall");
  });
});

describe("Resident stories", () => {
  it("keeps the tutorial, protected runs and unavailable players out of visits", () => {
    expect(residentVillage({ ...user, villageId: "other" })).toBeUndefined();
    expect(residentVillage({ ...user, tutorialOn: true })).toBeUndefined();
    expect(residentVillage({ ...user, status: "ASLEEP" })).toBeUndefined();
    expect(
      residentVillage({
        ...user,
        minigameRunId: "run",
        minigameProtectionUntil: new Date(Date.now() + 60_000),
      }),
    ).toBeUndefined();
  });

  it("offers only the active step along a consecutive path", () => {
    const chain = { ...quest, consecutiveObjectives: true };
    expect(residentStory(home, chain, attempt, fresh)).toMatchObject({
      post: "hall",
      label: "Practice",
      dialogue: visit.briefing,
      topics: visit.topics.slice(0, 1),
    });
    expect(residentStory(home, chain, attempt, midway)?.topics).toEqual(
      visit.topics.slice(2),
    );
  });

  it("groups open goals under the quest name until only one remains", () => {
    expect(residentStory(home, quest, attempt, fresh)).toMatchObject({
      label: quest.name,
      topics: visit.topics,
    });
    expect(residentStory(home, quest, attempt, midway)).toMatchObject({
      label: "Battle",
      topics: visit.topics.slice(2),
    });
  });

  it("shows a daily ending before claim and starts a fresh conversation when the row resets", () => {
    const ending = residentStory(home, quest, attempt, done);
    expect(ending).toMatchObject({ dialogue: visit.ending, topics: [] });
    expect(residentStory(home, quest, receipt, done)).toBeUndefined();
    const next = { ...attempt, startedAt: new Date(2) };
    const reset = residentStory(home, quest, next, fresh);
    expect(reset?.topics).toEqual(visit.topics);
    expect(reset?.selection).not.toEqual(ending?.selection);
  });

  it.each(["achievement", "tier", "starter"] as const)(
    "replays a claimed %s without a tracker",
    (questType) => {
      const permanent = { ...quest, questType };
      const ending = residentStory(home, permanent, attempt, done);
      const replay = residentStory(home, permanent, receipt);
      expect(replay?.selection).toEqual(ending?.selection);
      expect(replay).toMatchObject({
        dialogue: visit.ending,
        label: visit.ending.label,
        topics: [],
      });
    },
  );

  it("skips missing trackers, failures, abandoned attempts and hidden quests", () => {
    expect(residentStory(home, quest, attempt)).toBeUndefined();
    const failed = { ...done, failed: true };
    expect(residentStory(home, quest, attempt, failed)).toBeUndefined();
    const ended = { ...attempt, endAt: new Date(1) };
    expect(residentStory(home, quest, ended, done)).toBeUndefined();
    const hidden = { ...quest, hidden: true };
    expect(residentStory(home, hidden, attempt, fresh)).toBeUndefined();
  });
});
