import { describe, expect, it } from "bun:test";
import { MySqlDialect } from "drizzle-orm/mysql-core";
import {
  CHUNIN_EXAM_QUEST_ID,
  JONIN_EXAM_ARCHIVE_ID,
  JONIN_EXAM_QUEST_ID,
  UserRanks,
} from "@/drizzle/constants";
import { isAvailableUserQuests, promotionExam } from "@/libs/quest/availability";
import { getReward } from "@/libs/quest/rewards";
import { userRewardDataUpdate } from "@/queries/quests";
import { trackerQuest, trackerUser } from "../../setup/quest";

for (const [id, level, maxLevel, from, to] of [
  [CHUNIN_EXAM_QUEST_ID, 27, 30, "GENIN", "CHUNIN"],
  [JONIN_EXAM_QUEST_ID, 57, 100, "CHUNIN", "JONIN"],
  [JONIN_EXAM_ARCHIVE_ID, 48, 100, "CHUNIN", "JONIN"],
] as const) {
  const exam = trackerQuest(id, [{ id: "signed", task: "win_quest" }], "starter", {
    consecutiveObjectives: true,
    maxAttempts: 1,
    maxCompletes: 1,
    requiredLevel: level,
    maxLevel,
    retryDelay: "none",
    content: { reward: { reward_rank: to, reward_money: 200, reward_prestige: 1000 } },
  });
  const entrant = (rank: (typeof UserRanks)[number]) =>
    trackerUser(
      [{ quest: exam, previousAttempts: 1 }],
      [{ id: exam.id, goals: [{ id: "signed", done: true, collected: true }] }],
      { rank, level, status: "AWAKE" },
    );

  describe(`${from} to ${to} at level ${level}`, () => {
    it("limits new starts by rank and preserves open attempts", () => {
      for (const rank of UserRanks) {
        const user = entrant(rank);
        const [attempt] = user.userQuests;
        if (!attempt) throw new Error("Missing exam");
        const definition = attempt.quest;
        const live = { ...definition, ...attempt };
        expect(isAvailableUserQuests(definition, user, true).check).toBe(rank === from);
        expect(isAvailableUserQuests(definition, user).check).toBe(rank === from);
        expect(
          isAvailableUserQuests(
            { ...definition, completed: null, previousAttempts: null },
            user,
            true,
          ).check,
        ).toBe(rank === from);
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
        ).toBe(rank === from);
        expect(isAvailableUserQuests(live, user).check).toBe(false);
        expect(isAvailableUserQuests({ ...definition, id: "lesson" }, user).check).toBe(
          true,
        );
        expect(
          isAvailableUserQuests(definition, { ...user, level: level - 1 }, true).check,
        ).toBe(false);
        expect(
          isAvailableUserQuests({ ...live, prerequisiteQuestId: "missing" }, user, true)
            .check,
        ).toBe(false);
        const result = getReward(user, exam.id);
        expect(result.rewards.reward_prestige).toBe(1000);
        expect(result.resolved).toBe(true);
        expect(result.rewards.reward_money).toBe(200);
        expect(result.rewards.reward_rank).toBe(rank === from ? to : "NONE");
      }
    });

    it("keeps rank grants from other quests and unrelated reward sources unchanged", () => {
      const { rewards } = getReward(entrant(from), exam.id);
      expect(userRewardDataUpdate(rewards)).toMatchObject({ rank: to });
      expect(userRewardDataUpdate(rewards, promotionExam("mission"))).toMatchObject({
        rank: to,
      });
    });
    it("checks the live rank in the payout if another promotion lands after the claim", () => {
      const { rewards } = getReward(entrant(from), exam.id);
      const statement = userRewardDataUpdate(rewards, promotionExam(exam.id));
      if (!("rank" in statement) || typeof statement.rank === "string")
        throw new Error("Missing conditional rank update");
      const expression = new MySqlDialect().sqlToQuery(statement.rank);
      expect(expression.sql).toMatch(
        /CASE WHEN .*`rank` = \? THEN \? ELSE .*`rank` END/,
      );
      expect(expression.params).toEqual([from, to]);
      expect(
        userRewardDataUpdate(
          getReward(entrant("JONIN"), exam.id).rewards,
          promotionExam(exam.id),
        ),
      ).not.toHaveProperty("rank");
    });
  });
}
