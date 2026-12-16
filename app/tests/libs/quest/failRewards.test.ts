import { describe, expect, it } from "bun:test";
import { getNewTrackers } from "@/libs/quest";
import { getFailedObjectiveRewards } from "@/libs/quest/rewards";
import { questPartyHelperAttemptId } from "@/libs/questParty";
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
});
