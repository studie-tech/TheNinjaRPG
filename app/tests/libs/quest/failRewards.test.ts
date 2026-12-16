import { describe, expect, it } from "bun:test";
import type { Quest, QuestParty } from "@/drizzle/schema";
import { getNewTrackers } from "@/libs/quest";
import {
  formatGrantedRewardsSummary,
  getFailedObjectiveRewards,
  getFailedObjectiveRewardsByQuest,
} from "@/libs/quest/rewards";
import {
  mergePartyProgress,
  projectPartyTracker,
  questPartyHelperAttemptId,
} from "@/libs/questParty";
import { ObjectiveTracker, QuestTracker } from "@/validators/objectives";
import { PostProcessedRewardSchema } from "@/validators/rewards";
import { trackerUser as makeUser, trackerQuest } from "../../setup/quest";

// ---------------------------------------------------------------------------
// fail_quest objectives can carry authored rewards (e.g. a failure badge). Failing ends the
// quest through the consequence handler, never through getReward's objective payout, so the
// consequence must name its objective and expose those rewards for payment.
// ---------------------------------------------------------------------------

/** A dialog that either continues to the win objective or routes into the fail objective. */
const choice = {
  id: "d1",
  task: "dialog" as const,
  description: "",
  successDescription: "",
  nextObjectiveId: [
    { text: "Do the right thing", nextObjectiveId: "w1" },
    { text: "Wait for reinforcements", nextObjectiveId: "f1" },
  ],
};
const win = { id: "w1", task: "win_quest" as const, description: "" };
/** A fail objective granting a failure badge and some ryo. */
const failWithBadge = {
  id: "f1",
  task: "fail_quest" as const,
  description: "The truth remains buried.",
  reward_badges: ["fail-badge"],
  reward_money: 100,
};

/** Chooses a dialog branch, then re-reads the trackers as the following request would. */
const choose = (user: ReturnType<typeof makeUser>, branch: string) => {
  user.questData = getNewTrackers(user, [
    { task: "dialog", contentId: branch },
  ]).trackers;
  return getNewTrackers(user, [{ task: "any" }]);
};

/** Story quest with the supplied fail objective, consecutive like authored story content. */
const makeQuest = (failObjective: object) =>
  trackerQuest("q1", [choice, win, failObjective], "story", {
    consecutiveObjectives: true,
  });

describe("fail_quest objective rewards", () => {
  it("pays the fail objective's badge when a dialog choice fails the quest", () => {
    const user = makeUser([makeQuest(failWithBadge)]);
    const result = choose(user, "f1");

    const failure = result.consequences.find((c) => c.type === "fail_quest");
    expect(failure).toMatchObject({ ids: ["q1"], objectiveId: "f1" });

    const rewards = getFailedObjectiveRewards(user, result.consequences);
    expect(rewards?.reward_badges).toEqual(["fail-badge"]);
    expect(rewards?.reward_money).toBe(100);
  });

  it("pays it when a lost battle already routed the tracker into the fail objective", () => {
    // Combat settlement persists the lost battle's failObjectiveId; the next read fails the quest.
    const user = makeUser(
      [makeQuest(failWithBadge)],
      [
        {
          id: "q1",
          startAt: new Date(),
          goals: [{ id: "d1", done: true, selectedNextObjectiveId: "f1" }],
        },
      ],
    );
    const result = getNewTrackers(user, [{ task: "any" }]);

    expect(getFailedObjectiveRewards(user, result.consequences)?.reward_badges).toEqual(
      ["fail-badge"],
    );
  });

  it("grants nothing for a fail objective without rewards", () => {
    const user = makeUser([
      makeQuest({ id: "f1", task: "fail_quest" as const, description: "" }),
    ]);
    const result = choose(user, "f1");

    expect(result.consequences.some((c) => c.type === "fail_quest")).toBe(true);
    expect(getFailedObjectiveRewards(user, result.consequences)).toBeUndefined();
  });

  it("ignores fail consequences that are not tied to an objective", () => {
    const user = makeUser([makeQuest(failWithBadge)]);

    expect(
      getFailedObjectiveRewards(user, [{ type: "fail_quest", ids: ["q1"] }]),
    ).toBeUndefined();
  });

  it("does not pay the fail rewards when the player takes the winning branch", () => {
    const user = makeUser([makeQuest(failWithBadge)]);
    const result = choose(user, "w1");

    expect(result.consequences.some((c) => c.type === "fail_quest")).toBe(false);
    expect(getFailedObjectiveRewards(user, result.consequences)).toBeUndefined();
  });

  it("normalizes sparse objective JSON defaults and transforms legacy starter villages", () => {
    const user = makeUser([makeQuest(failWithBadge)]);
    const rewards = getFailedObjectiveRewards(user, [
      { type: "fail_quest", ids: ["q1"], objectiveId: "f1" },
    ]);
    expect(rewards?.reward_rank).toBe("NONE");
    expect(rewards?.reward_village_membership).toBe("NONE");

    const legacyUser = makeUser([
      makeQuest({
        id: "f1",
        task: "fail_quest" as const,
        description: "",
        reward_village_membership: "SHINE",
      }),
    ]);
    expect(
      getFailedObjectiveRewards(legacyUser, [
        { type: "fail_quest", ids: ["q1"], objectiveId: "f1" },
      ])?.reward_village_membership,
    ).toBe("SHIROHANA");
  });

  it("resolves reward_packages attached to a fail_quest objective", () => {
    const user = makeUser([
      makeQuest({
        id: "f1",
        task: "fail_quest" as const,
        description: "",
        reward_money: 50,
        reward_packages: [
          {
            id: "pack-1",
            name: "Consolation",
            description: "",
            rewards: {
              reward_badges: ["pack-badge"],
              reward_money: 75,
            },
          },
        ],
      }),
    ]);
    const rewards = getFailedObjectiveRewards(user, [
      { type: "fail_quest", ids: ["q1"], objectiveId: "f1" },
    ]);
    expect(rewards?.reward_badges).toEqual(["pack-badge"]);
    expect(rewards?.reward_money).toBe(125);
    expect(rewards?.reward_rank).toBe("NONE");
    expect(rewards?.reward_village_membership).toBe("NONE");
  });

  it("skips completed, ended, helper, mock, and non-fail objectives", () => {
    const consequence = [
      { type: "fail_quest" as const, ids: ["q1"], objectiveId: "f1" },
    ];
    const completedUser = makeUser([{ quest: makeQuest(failWithBadge), completed: 1 }]);
    expect(getFailedObjectiveRewards(completedUser, consequence)).toBeUndefined();

    const endedUser = makeUser([
      { quest: makeQuest(failWithBadge), endAt: new Date() },
    ]);
    expect(getFailedObjectiveRewards(endedUser, consequence)).toBeUndefined();

    const helperUser = makeUser(
      [
        {
          quest: makeQuest(failWithBadge),
          id: questPartyHelperAttemptId("party-1"),
        },
      ],
      [],
      { questPartyId: "party-1" },
    );
    expect(getFailedObjectiveRewards(helperUser, consequence)).toBeUndefined();

    const mockUser = makeUser([{ quest: makeQuest(failWithBadge), id: "q1" }]);
    expect(getFailedObjectiveRewards(mockUser, consequence)).toBeUndefined();

    const nonFailObjectiveUser = makeUser([
      makeQuest({
        id: "w1",
        task: "win_quest" as const,
        description: "",
        reward_badges: ["win-badge"],
      }),
    ]);
    expect(
      getFailedObjectiveRewards(nonFailObjectiveUser, [
        { type: "fail_quest", ids: ["q1"], objectiveId: "w1" },
      ]),
    ).toBeUndefined();
  });

  it("groups eligible fail_quest rewards by quest ID, deduplicates objectives, and omits unrewarded quests", () => {
    const rewardedQuest = trackerQuest(
      "q1",
      [
        choice,
        win,
        {
          id: "f1",
          task: "fail_quest" as const,
          description: "",
          reward_money: 100,
          reward_packages: [
            {
              id: "pack-title",
              name: "Title Pack",
              description: "",
              rewards: { reward_titles: ["fallen-title"] },
            },
          ],
        },
      ],
      "story",
    );
    const unrewardedQuest = trackerQuest(
      "q2",
      [choice, win, { id: "f2", task: "fail_quest" as const, description: "" }],
      "story",
    );
    const user = makeUser([rewardedQuest, unrewardedQuest]);
    const rewardsByQuest = getFailedObjectiveRewardsByQuest(user, [
      { type: "fail_quest", ids: ["q1"], objectiveId: "f1" },
      { type: "fail_quest", ids: ["q1"], objectiveId: "f1" },
      { type: "fail_quest", ids: ["q2"], objectiveId: "f2" },
    ]);

    expect([...rewardsByQuest.keys()]).toEqual(["q1"]);
    expect(rewardsByQuest.get("q1")?.reward_money).toBe(100);
    expect(rewardsByQuest.get("q1")?.reward_titles).toEqual(["fallen-title"]);
  });

  it("deduplicates repeated fail_quest consequences for the same quest and objective", () => {
    const user = makeUser([makeQuest(failWithBadge)]);
    const duplicate = { type: "fail_quest" as const, ids: ["q1"], objectiveId: "f1" };
    const rewards = getFailedObjectiveRewards(user, [duplicate, duplicate]);

    expect(rewards?.reward_badges).toEqual(["fail-badge"]);
    expect(rewards?.reward_money).toBe(100);
  });

  it("preserves fail_quest objectiveId across quest-party battle loss and sync", () => {
    const battle = {
      id: "b1",
      task: "start_battle" as const,
      description: "",
      opponentAIs: [{ ids: ["enemy-1"], number: 1 }],
      nextObjectiveId: "w1",
      failObjectiveId: "f1",
    };
    const quest = trackerQuest("q1", [battle, win, failWithBadge], "event", {
      consecutiveObjectives: true,
      teamEnabled: true,
    });
    const partyQuest = quest as unknown as Quest;
    const party = {
      id: "party-1",
      questId: "q1",
      leaderId: "u1",
      memberIds: ["u1", "u2"],
      invitedUserIds: [],
      isPublic: false,
      battleId: null,
      maxPlayers: 3,
      createdAt: new Date(),
      version: 0,
      tracker: QuestTracker.parse({
        id: "q1",
        goals: [ObjectiveTracker.parse({ id: "b1" })],
      }),
      contributions: {},
    } as QuestParty;

    // Pre-battle evaluation populates the default nextObjectiveId ("w1") on the party tracker.
    const loser = makeUser([quest], [projectPartyTracker(party)], {
      userId: "u1",
      questPartyId: party.id,
    });
    const preBattle = getNewTrackers(loser, [{ task: "any" }]);
    const preMerged = mergePartyProgress(
      party,
      [{ userId: "u1", questData: preBattle.trackers }],
      partyQuest,
    );
    const syncedParty = { ...party, ...preMerged };

    // Battle settlement records the loss, routes b1 -> f1, and marks the tracker failed.
    loser.questData = [projectPartyTracker(syncedParty)];
    const settled = getNewTrackers(
      loser,
      [{ task: "start_battle", contentId: "enemy-1", text: "Lost" }],
      { inWarTornSector: false, isWarParticipant: false },
    );
    const postMerged = mergePartyProgress(
      syncedParty,
      [{ userId: "u1", questData: settled.trackers }],
      partyQuest,
    );
    const failedParty = { ...syncedParty, ...postMerged };
    expect(failedParty.tracker.failed).toBe(true);
    expect(
      failedParty.tracker.goals.find((goal) => goal.id === "b1")
        ?.selectedNextObjectiveId,
    ).toBe("f1");

    // On the next read, both the loser and a teammate resolve f1 and receive its rewards.
    for (const userId of ["u1", "u2"]) {
      const member = makeUser([quest], [projectPartyTracker(failedParty)], {
        userId,
        questPartyId: party.id,
      });
      const result = getNewTrackers(member, [{ task: "any" }]);
      expect(result.consequences).toContainEqual({
        type: "fail_quest",
        ids: ["q1"],
        objectiveId: "f1",
      });
      const rewards = getFailedObjectiveRewards(member, result.consequences);
      expect(rewards?.reward_badges).toEqual(["fail-badge"]);
      expect(rewards?.reward_money).toBe(100);
    }
  });

  it("omits objectiveId on a failed party tracker when no fail_quest objective was reached", () => {
    const quest = trackerQuest("q1", [choice, win, failWithBadge], "event", {
      consecutiveObjectives: true,
      teamEnabled: true,
    });
    const failedWithoutObjective = QuestTracker.parse({
      id: "q1",
      failed: true,
      goals: [ObjectiveTracker.parse({ id: "d1", done: true })],
      party: { id: "party-1", generation: 0, contributions: [] },
    });
    const member = makeUser([quest], [failedWithoutObjective], {
      questPartyId: "party-1",
    });

    const result = getNewTrackers(member, [{ task: "any" }]);
    const failure = result.consequences.find((c) => c.type === "fail_quest");
    expect(failure).toEqual({ type: "fail_quest", ids: ["q1"] });
    expect(getFailedObjectiveRewards(member, result.consequences)).toBeUndefined();
  });

  it("formats named rewards, aggregated item stacks, scalar amounts, and enum grants", () => {
    const emptyGranted = {
      items: [],
      jutsus: [],
      bloodlines: [],
      sageModes: [],
      badges: [],
      titles: [],
    };
    const rewards = PostProcessedRewardSchema.parse({
      reward_money: 250,
      reward_exp: 500,
      reward_seichi_silver: 10,
      reward_reputation: 3,
      reward_tokens: 15,
      reward_prestige: 20,
      reward_clanpoints: 30,
      reward_anbupoints: 40,
      reward_skillpoints: 2,
      reward_pet_experience: 120,
      reward_ninjutsu_experience: 75,
      reward_sage_mastery_experience: 60,
      reward_rank: "CHUNIN",
      reward_village_membership: "HYORIN",
      reward_war_damage: 25,
      reward_war_healing: 15,
      reward_hunter_items: true,
      reward_gathering_items: true,
    });
    const summary = formatGrantedRewardsSummary(rewards, {
      ...emptyGranted,
      badges: [{ name: "Failure Badge" }],
      titles: [{ name: "Fallen" }],
      items: [
        { name: "Kunai", quantity: 10 },
        { name: "Scroll", quantity: 1 },
        { name: "Kunai", quantity: 5 },
      ],
      jutsus: [{ name: "Shadow Clone" }],
      bloodlines: [{ name: "Sharingan" }],
      sageModes: [{ name: "Toad Sage" }],
    });

    expect(summary).toEqual([
      "Failure Badge",
      "Fallen",
      "15x Kunai",
      "Scroll",
      "Shadow Clone",
      "Sharingan",
      "Toad Sage",
      "rank of chunin",
      "village membership of Hyorin",
      "250 ryo",
      "10 seichi silver",
      "30 clan points",
      "40 anbu points",
      "500 exp",
      "120 pet experience",
      "15 village tokens",
      "20 prestige",
      "3 reputation points",
      "2 skill points",
      "75 Ninjutsu Mastery XP",
      "60 sage mode experience",
      "25 war damage to enemy",
      "15 war health restored",
    ]);
    // Material drop flags do not emit generic placeholder labels when no items dropped.
    expect(
      formatGrantedRewardsSummary(
        PostProcessedRewardSchema.parse({
          reward_hunter_items: true,
          reward_gathering_items: true,
        }),
        emptyGranted,
      ),
    ).toEqual([]);
  });
});
