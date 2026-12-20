import { describe, expect, it } from "bun:test";
import { applyQuestResets, getNewTrackers } from "@/libs/quest";
import { getReward } from "@/libs/quest/rewards";
import {
  DefeatOpponents,
  InstantStartBattleObjective,
  ProtectAllyObjective,
} from "@/validators/objectives";
import { trackerQuest, trackerUser } from "../../setup/quest";

/** Supply only the user/quest fields consumed by tracking a newly authored objective. */
const makeUser = (objective: unknown) =>
  ({
    userId: "hero",
    status: "AWAKE",
    level: 50,
    rank: "JONIN",
    role: "USER",
    villageId: "home",
    sector: 1,
    longitude: 1,
    latitude: 1,
    activeWars: [],
    completedQuests: [],
    questData: [{ id: "quest", startAt: new Date(), goals: [] }],
    userQuests: [
      {
        questId: "quest",
        completed: 0,
        previousAttempts: 0,
        previousCompletes: 0,
        quest: {
          id: "quest",
          name: "Allies",
          questType: "mission",
          hidden: false,
          maxAttempts: 100,
          maxCompletes: 100,
          content: { objectives: [objective] },
        },
      },
    ],
  }) as unknown as Parameters<typeof getNewTrackers>[0];

describe("Protect the Ally", () => {
  const input = {
    task: "protect_ally",
    id: "fight",
    allyAIs: [{ ids: ["guide"], number: 2 }, { ids: ["elder"] }],
    opponentAIs: [{ ids: ["one"] }, { ids: ["two", "three"], number: 2 }],
    victoryCondition: "Survive rounds",
    survivalRounds: 4,
  };
  const objective = ProtectAllyObjective.parse(input);
  const context = {
    inWarTornSector: false,
    isWarParticipant: false,
    questBattleSource: { questId: "quest", objectiveId: "fight" },
  };
  it("counts every copy, rejects empty waves, and requires whole rounds", () => {
    for (const invalid of [
      { allyAIs: [] },
      { allyAIs: [{ ids: ["a", "b"], number: 2 }] },
      { allyAIs: [{ ids: ["a"], number: 0 }] },
      { opponentAIs: [] },
      { opponentAIs: [{ ids: [] }] },
      { opponentAIs: [{ ids: ["a"], number: 1.5 }] },
      { opponentAIs: [{ ids: ["a", "b"], number: 6 }] },
      { survivalRounds: 0 },
      { survivalRounds: 2.5 },
      { completionOutcome: "Lose" },
    ])
      expect(ProtectAllyObjective.safeParse({ ...input, ...invalid }).success).toBe(
        false,
      );
  });
  it("keeps waves ordered and retryable after losing a protected NPC", () => {
    const user = makeUser(objective);

    const loss = getNewTrackers(
      user,
      [{ task: "protect_ally", text: "Lost" }],
      context,
    );
    expect(loss.consequences.some((c) => c.type === "combat")).toBe(false);
    expect(loss.trackers[0]?.goals[0]).toMatchObject({
      done: false,
      recentlyDied: true,
    });
    user.questData = loss.trackers;
    user.status = "AWAKE";
    expect(getNewTrackers(user, []).consequences.some((c) => c.type === "combat")).toBe(
      false,
    );
    const retry = getNewTrackers(user, [
      { task: "retry_battle", ...context.questBattleSource },
    ]);
    expect(retry.notifications).toContain("Attacking 5 targets for Allies.");
    expect(retry.consequences.find((c) => c.type === "combat")).toMatchObject({
      ids: ["one", "two", "three", "two", "three"],
      allyAiIds: ["guide", "guide", "elder"],
      protection: {
        survivalRounds: 4,
        waves: [
          { aiIds: ["one"], delayRounds: 0 },
          { aiIds: ["two", "three", "two", "three"], delayRounds: 0 },
        ],
      },
    });
  });
  it.each([
    ["Draw", objective.failDescription],
    ["Fled", objective.fleeDescription],
  ] as const)("allows retry after %s with the appropriate message", (text, message) => {
    const result = getNewTrackers(
      makeUser(objective),
      [{ task: "protect_ally", text }],
      context,
    );
    expect(result.notifications).toContain(message);
    expect(result.trackers[0]?.goals[0]).toMatchObject({
      done: false,
      recentlyDied: true,
    });
  });
  it.each(["Lost", "Fled", "Draw"])(
    "pays only for a successful retry after %s",
    (text) => {
      const successDescription = "You saved the ally!";
      const quest = trackerQuest(
        "quest",
        [
          {
            ...objective,
            nextObjectiveId: "win",
            failObjectiveId: "recover",
            reward_money: 500,
            successDescription,
          },
          { id: "win", task: "win_quest" },
          {
            id: "recover",
            task: "dialog",
            nextObjectiveId: [{ text: "Try again", nextObjectiveId: "reset" }],
          },
          { id: "reset", task: "reset_quest", resetObjectiveId: "fight" },
        ],
        "mission",
        { consecutiveObjectives: true },
      );
      const user = trackerUser([quest], [], { status: "AWAKE" });
      user.questData = getNewTrackers(user, [{ task: "any" }]).trackers;
      user.questData = getNewTrackers(
        user,
        [{ task: "protect_ally", text }],
        context,
      ).trackers;

      expect(user.questData[0]?.goals[0]).toMatchObject({
        done: true,
        selectedNextObjectiveId: "recover",
        recentlyDied: true,
      });
      const loss = getReward(user, quest.id, "reset");
      expect(loss.resolved).toBe(false);
      expect(loss.rewards.reward_money).toBe(0);
      expect(loss.notifications).not.toContain(successDescription);
      user.questData = applyQuestResets(
        loss.trackers,
        loss.consequences.filter((c) => c.type === "reset_quest"),
      );
      const retry = getNewTrackers(user, [
        { task: "retry_battle", ...context.questBattleSource },
      ]);
      expect(retry.consequences.some((c) => c.type === "combat")).toBe(true);
      user.questData = retry.trackers;
      user.questData = getNewTrackers(
        user,
        [{ task: "protect_ally", text: "Won" }],
        context,
      ).trackers;
      const win = getReward(user, quest.id);
      expect(win.resolved).toBe(true);
      expect(win.rewards.reward_money).toBe(500);
      expect(win.notifications).toContain(successDescription);
    },
  );
  it("keeps a failed parallel defense retryable despite a saved failure link", () => {
    const quest = trackerQuest(
      "quest",
      [
        { ...objective, failObjectiveId: "arena" },
        { id: "arena", task: "arena_kills", value: 1 },
      ],
      "mission",
      { content: { reward: { reward_money: 500 } } },
    );
    const user = trackerUser([quest], [], { status: "AWAKE" });
    user.questData = getNewTrackers(
      user,
      [{ task: "protect_ally", text: "Lost" }],
      context,
    ).trackers;
    user.questData = getNewTrackers(user, [
      { task: "arena_kills", increment: 1 },
    ]).trackers;
    const claim = getReward(user, quest.id);
    expect(claim.rewards.reward_money).toBe(0);
    expect(claim.resolved).toBe(false);
    expect(claim.trackers[0]?.goals.map((goal) => goal.done)).toEqual([false, true]);
    const retry = getNewTrackers(user, [
      { task: "retry_battle", ...context.questBattleSource },
    ]);
    expect(retry.consequences.some((c) => c.type === "combat")).toBe(true);
  });
  it("credits only the originating battle", () => {
    const event = { task: "protect_ally" as const, text: "Won" };
    for (const objectiveId of ["other", "fight"]) {
      const result = getNewTrackers(makeUser(objective), [event], {
        ...context,
        questBattleSource: { questId: "quest", objectiveId },
      });
      expect(result.trackers[0]?.goals[0]?.done).toBe(objectiveId === "fight");
    }
  });
});

describe("quest NPC allies", () => {
  for (const schema of [InstantStartBattleObjective, DefeatOpponents]) {
    const task =
      schema === InstantStartBattleObjective ? "start_battle" : "defeat_opponents";
    it(`${task} defaults existing content to no allies`, () => {
      expect(
        schema.parse({
          id: "fight",
          task,
          opponentAIs: [{ ids: ["enemy"], number: 1 }],
        }).allyAIs,
      ).toEqual([]);
    });
    it(`${task} propagates multiple copies separately from enemies`, () => {
      const objective = schema.parse({
        id: "fight",
        task,
        sector: 1,
        longitude: 1,
        latitude: 1,
        opponentAIs: [{ ids: ["enemy"], number: 2 }],
        allyAIs: [{ ids: ["guide", "guard"], number: 2 }],
      });
      const result = getNewTrackers(makeUser(objective), [
        { task: "any", contentId: "fight" },
      ]);
      expect(result.consequences.find((c) => c.type === "combat")).toMatchObject({
        ids: ["enemy", "enemy"],
        allyAiIds: ["guide", "guard", "guide", "guard"],
      });
    });
  }
  it("uses one ally by default and rejects invalid combatant counts", () => {
    const input = {
      id: "fight",
      task: "defeat_opponents",
      allyAIs: [{ ids: ["guide"] }],
    };
    expect(DefeatOpponents.parse(input).allyAIs[0]?.number).toBe(1);
    for (const number of [0, -1, 1.5, 101]) {
      expect(
        DefeatOpponents.safeParse({ ...input, allyAIs: [{ ids: ["guide"], number }] })
          .success,
      ).toBe(false);
    }
  });
});
