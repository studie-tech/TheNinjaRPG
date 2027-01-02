import { describe, expect, it } from "bun:test";
import { getQuestRewardSummary, getRewardArray } from "@/libs/objectives";
import { AllObjectives } from "@/validators/objectives";
import { QuestReward } from "@/validators/rewardPackages";
import { hasReward, ObjectiveReward } from "@/validators/rewards";

describe("getRewardArray", () => {
  it("separates item stacks from optional drops in a quantity preview", () => {
    const reward = QuestReward.parse({
      reward_money: 100000,
      reward_items: [
        { ids: ["a", "b"], quantity: 3 },
        { ids: ["c"], quantity: 9, number: 0 },
        { ids: ["d"], number: 30 },
      ],
      reward_packages: [
        {
          id: "p",
          name: "Kit",
          rewards: {
            reward_items: [
              { ids: ["e"], quantity: 4 },
              { ids: ["f"], number: 10, quantity: 2 },
            ],
            reward_exp: 500,
          },
        },
      ],
    });
    expect(
      getRewardArray(reward, { showRequirements: true, countItemUnits: true }),
    ).toEqual(["10 items", "chance of up to 3 extra items", "100000 ryo", "500 exp"]);
    expect(getRewardArray(reward)).toEqual(["5 items", "100000 ryo", "500 exp"]);
  });

  it("does not advertise a drop group without any items", () => {
    const reward = QuestReward.parse({
      reward_items: [{ ids: [], number: 1 }],
      reward_badges: ["rescue"],
    });
    expect(getRewardArray(reward)).toEqual(["1 badge"]);
    expect(
      getRewardArray({
        ...reward,
        reward_items: [
          ...reward.reward_items,
          { ids: ["a"], number: 100, quantity: 1 },
        ],
      }),
    ).toEqual(["1 item", "1 badge"]);
  });

  it("uses the combined count for badge labels", () => {
    const single = QuestReward.parse({ reward_badges: ["one"] });
    expect(getRewardArray(single)).toEqual(["1 badge"]);
    expect(getRewardArray({ ...single, reward_badges: ["one", "two"] })).toEqual([
      "2 badges",
    ]);
  });

  it("includes sage mode experience in the reward summary", () => {
    const reward = {
      reward_sage_mastery_experience: 100,
    } as unknown as Parameters<typeof getRewardArray>[0];
    expect(getRewardArray(reward)).toContain("100 sage mode experience");
  });
});

describe("hasReward reward_sage_modes", () => {
  it("hasReward is true when reward_sage_modes is set", () => {
    expect(hasReward(ObjectiveReward.parse({ reward_sage_modes: ["sm_1"] }))).toBe(
      true,
    );
    expect(hasReward(ObjectiveReward.parse({ reward_sage_modes: [] }))).toBe(false);
  });
});

describe("getQuestRewardSummary", () => {
  type Content = Parameters<typeof getQuestRewardSummary>[0];

  it("distinguishes alternatives and rolled cards in a quest listing", () => {
    const reward = QuestReward.parse({
      reward_items: [{ ids: ["a"] }, { ids: ["b"], number: 30 }],
      reward_seichi_silver: 50,
    });
    expect(
      getQuestRewardSummary({ reward, rewardMode: "choose", rewardPickCount: 2 }),
    ).toEqual({
      label: "Rewards",
      rewards: [
        "pick 2 rewards on completion (item drop chances apply)",
        "Option · 50 seichi silver",
        "2 item options",
      ],
    });
  });

  it("keeps objective rewards visible when a choice has no cards", () => {
    const content = {
      reward: QuestReward.parse({}),
      rewardMode: "choose",
      objectives: [{ reward_money: 50 }],
    } as unknown as Content;
    expect(getQuestRewardSummary(content)).toEqual({
      label: "Objective rewards",
      rewards: ["50 ryo"],
    });
  });

  it("shows the completion reward when it grants anything", () => {
    const content = {
      reward: { reward_money: 100 },
      objectives: [{ reward_exp: 5 }],
    } as unknown as Content;
    expect(getQuestRewardSummary(content)).toEqual({
      label: "Reward",
      rewards: ["100 ryo"],
    });
  });

  it("summarises objective rewards when the completion reward is empty", () => {
    const content = {
      reward: {},
      objectives: [{ reward_money: 50 }, { reward_exp: 5 }],
    } as unknown as Content;
    expect(getQuestRewardSummary(content)).toEqual({
      label: "Objective rewards",
      rewards: ["50 ryo", "5 exp"],
    });
  });

  it("labels conditional rewards in both completion and objective previews", () => {
    const reward = QuestReward.parse({
      reward_clanpoints: 3000,
      reward_anbupoints: 20,
      reward_pet_experience: 12,
      reward_tokens: 15000,
      reward_prestige: 3000,
    });
    const expected = [
      "3000 clan points (clan members only)",
      "20 anbu points (ANBU members only)",
      "12 pet experience (battle-ready companions only)",
      "15000 village tokens (village members only)",
      "3000 prestige",
    ];
    expect(getQuestRewardSummary({ reward })?.rewards).toEqual(expected);
    const objective = AllObjectives.parse({
      id: "training",
      task: "stats_trained",
      value: 10,
      ...reward,
    });
    expect(getQuestRewardSummary({ objectives: [objective] })?.rewards).toEqual(
      expected,
    );
  });

  it("returns undefined when nothing is granted", () => {
    const content = { reward: {}, objectives: [{}] } as unknown as Content;
    expect(getQuestRewardSummary(content)).toBeUndefined();
  });
});
