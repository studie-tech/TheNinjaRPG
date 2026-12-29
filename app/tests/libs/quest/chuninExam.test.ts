import { describe, expect, it } from "bun:test";
import { MySqlDialect } from "drizzle-orm/mysql-core";
import { CHUNIN_EXAM_QUEST_ID, UserRanks } from "@/drizzle/constants";
import { isAvailableUserQuests } from "@/libs/quest/availability";
import { getReward } from "@/libs/quest/rewards";
import { userRewardDataUpdate } from "@/queries/quests";
import { trackerQuest, trackerUser } from "../../setup/quest";

const exam = trackerQuest(
  CHUNIN_EXAM_QUEST_ID,
  [{ id: "signed", task: "win_quest" }],
  "starter",
  {
    consecutiveObjectives: true,
    maxAttempts: 1,
    maxCompletes: 1,
    requiredLevel: 27,
    maxLevel: 30,
    retryDelay: "none",
    content: { reward: { reward_rank: "CHUNIN", reward_money: 200 } },
  },
);
const entrant = (rank: (typeof UserRanks)[number]) =>
  trackerUser(
    [{ quest: exam, previousAttempts: 1 }],
    [{ id: exam.id, goals: [{ id: "signed", done: true, collected: true }] }],
    { rank, level: 27, status: "AWAKE" },
  );

describe("The Chunin Exams", () => {
  it("shows new starts only to Genin but retains an open entrant's progress", () => {
    for (const rank of UserRanks) {
      const user = entrant(rank);
      const [attempt] = user.userQuests;
      if (!attempt) throw new Error("Missing exam");
      const definition = attempt.quest;
      const live = { ...definition, ...attempt };
      expect(isAvailableUserQuests(definition, user, true).check).toBe(
        rank === "GENIN",
      );
      expect(isAvailableUserQuests(definition, user).check).toBe(rank === "GENIN");
      expect(
        isAvailableUserQuests(
          { ...definition, completed: null, previousAttempts: null },
          user,
          true,
        ).check,
      ).toBe(rank === "GENIN");
      expect(
        isAvailableUserQuests(
          { ...definition, completed: 0, previousAttempts: 1 },
          user,
          true,
        ).check,
      ).toBe(true);
      expect(isAvailableUserQuests(live, user, true).check).toBe(true);
      expect(
        isAvailableUserQuests({ ...live, endAt: new Date() }, user, true).check,
      ).toBe(rank === "GENIN");
      expect(isAvailableUserQuests(live, user).check).toBe(false);
      expect(isAvailableUserQuests({ ...definition, id: "lesson" }, user).check).toBe(
        true,
      );
      const result = getReward(user, exam.id);
      expect(result.resolved).toBe(true);
      expect(result.rewards.reward_money).toBe(200);
      expect(result.rewards.reward_rank).toBe(rank === "GENIN" ? "CHUNIN" : "NONE");
    }
  });

  it("checks the live rank in the payout if another promotion lands after the claim", () => {
    const { rewards } = getReward(entrant("GENIN"), exam.id);
    const statement = userRewardDataUpdate(rewards);
    if (!("rank" in statement) || typeof statement.rank === "string")
      throw new Error("Missing conditional rank update");
    const expression = new MySqlDialect().sqlToQuery(statement.rank);
    expect(expression.sql).toMatch(
      /CASE WHEN .*`rank` = 'GENIN' THEN \? ELSE .*`rank` END/,
    );
    expect(expression.params).toEqual(["CHUNIN"]);
    expect(
      userRewardDataUpdate(getReward(entrant("JONIN"), exam.id).rewards),
    ).not.toHaveProperty("rank");
  });
});
