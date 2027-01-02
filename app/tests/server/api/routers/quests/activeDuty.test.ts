import { afterEach, expect, it, vi } from "bun:test";
import type { SQL } from "drizzle-orm";
import { MySqlDialect, QueryBuilder } from "drizzle-orm/mysql-core";
import { userData } from "@/drizzle/schema";
import { getActiveObjective, getSeenQuestDialogue } from "@/libs/objectives";
import { getNewTrackers } from "@/libs/quest";
import { getReward } from "@/libs/quest/rewards";
import { questsRouter } from "@/server/api/routers/quests";
import { QuestTracker } from "@/validators/objectives";
import { activeDutyUser, trackerQuest, trackerUser } from "../../../../setup/quest";
import { resetServerModuleStubs, stubProfile } from "../../../../setup/serverModules";
import { callerForDatabase } from "../../../../setup/testDatabase";

afterEach(resetServerModuleStubs);

const setup = (rowsAffected = 1) => {
  const user = activeDutyUser();
  const { questId, quest } = user.userQuests[0]!;
  stubProfile("fetchUpdatedUser", async () => ({
    user,
    settings: [],
    requiresProgressionRefresh: false,
    progressionQuestCandidates: [],
    publishedAchievementIds: [],
    toastMessages: [],
  }));
  const where = vi.fn(async (_where: SQL) => ({ rowsAffected }));
  const set = vi.fn((_fields: unknown) => ({ where }));
  const update = vi.fn((_table: unknown) => ({ set }));
  const builder = new QueryBuilder();
  const api = callerForDatabase(questsRouter, user.userId, {
    update,
    select: builder.select.bind(builder),
  } as never);
  const change = () => api.checkRewards({ questId, changeRoute: true });
  return { api, user, questId, quest, update, set, where, change };
};

it("keeps the patrol record and requires new medical XP and the final reply", async () => {
  const { user, questId, quest, update, set, change } = setup();
  const result = await change();
  expect(result).toMatchObject({
    success: true,
    resolved: false,
    rewards: { reward_exp: 0, reward_money: 0, reward_medical_experience: 0 },
  });
  expect(update).toHaveBeenCalledTimes(1);
  expect(update).toHaveBeenCalledWith(userData);
  expect(set.mock.calls[0]?.[0]).toMatchObject({ questData: user.questData });
  expect(result.userPatch?.questData).toEqual(user.questData);
  const tracker = user.questData!.find((t) => t.id === questId)!;
  expect(getSeenQuestDialogue(quest, tracker)[0]?.answer).toBe("Medics");
  expect(tracker.goals.find((g) => g.id === "c1")).toMatchObject({
    value: 2,
    done: false,
  });
  expect(tracker.goals.find((g) => g.id === "c1b")).toMatchObject({
    value: 0,
    done: false,
  });
  expect((await change()).success).toBe(false);
  const earn = (increment: number) => {
    user.questData = getNewTrackers(user, [
      { task: "medical_experience_gained", increment },
    ]).trackers;
    return getActiveObjective(quest, user.questData.find((t) => t.id === questId)!)?.id;
  };
  expect(earn(3999)).toBe("c1b");
  expect(earn(1)).toBe("d2");
  expect(getReward(user, questId, "w1")).toMatchObject({
    resolved: true,
    rewards: { reward_exp: 5250, reward_money: 13000 },
  });
});

it("rejects mixed replies, villagers and an already sufficient mission count", async () => {
  const { api, questId, user, update, change } = setup();
  expect(
    (await api.checkRewards({ questId, changeRoute: true, nextObjectiveId: "w1" }))
      .success,
  ).toBe(false);
  user.isOutlaw = false;
  expect((await change()).success).toBe(false);
  user.isOutlaw = true;
  user.missionsC = 3;
  expect((await change()).success).toBe(false);
  expect(update).not.toHaveBeenCalled();
});

it("keeps an open crime and its progress when switching to medical duty", async () => {
  const { user, change, set } = setup();
  const crime = trackerQuest(
    "crime",
    [{ id: "loot", task: "collect_item", value: 3 }],
    "crime",
  );
  const progress = QuestTracker.parse({
    id: crime.id,
    goals: [{ id: "loot", value: 1 }],
  });
  user.userQuests.push(...trackerUser([{ quest: crime, endAt: null }]).userQuests);
  user.questData!.push(progress);
  const result = await change();
  expect(result.success).toBe(true);
  expect(result.userPatch?.questData).toContainEqual(progress);
  expect(set.mock.calls[0]?.[0]).toMatchObject({
    questData: expect.arrayContaining([progress]),
  });
});

it("checks outlaw status and the mission record on the account claim", async () => {
  const { change, where } = setup(0);
  expect(await change()).toMatchObject({
    success: false,
    message: "Quest state changed, please try again",
  });
  const { sql } = new MySqlDialect().sqlToQuery(where.mock.calls[0]![0]);
  expect(sql).toContain("`UserData`.`isOutlaw` = ?");
  expect(sql).toContain("`UserData`.`missionsC` = ?");
  expect(sql).toContain("`UserData`.`updatedAt` = ?");
  expect(sql).toContain("`QuestHistory`");
});
