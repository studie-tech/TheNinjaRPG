import { afterEach, expect, it, vi } from "bun:test";
import { QueryBuilder } from "drizzle-orm/mysql-core";
import { userData } from "@/drizzle/schema";
import { getActiveObjective, getSeenQuestDialogue } from "@/libs/objectives";
import { getNewTrackers } from "@/libs/quest";
import { getReward } from "@/libs/quest/rewards";
import { hasPendingRouteChoice } from "@/libs/quest/routeChoice";
import { questsRouter } from "@/server/api/routers/quests";
import { sparringClearanceUser } from "../../../../setup/quest";
import { resetServerModuleStubs, stubProfile } from "../../../../setup/serverModules";
import { callerForDatabase } from "../../../../setup/testDatabase";

afterEach(resetServerModuleStubs);

const setup = (wins = 2, rowsAffected = 1) => {
  const user = sparringClearanceUser(wins);
  const entry = user.userQuests[0]!;
  const { questId, quest } = entry;
  stubProfile("fetchUpdatedUser", async () => ({
    user,
    settings: [],
    progressionQuestCandidates: [],
    publishedAchievementIds: [],
    toastMessages: [],
  }));
  const set = vi.fn((_fields: unknown) => ({
    where: async () => ({ rowsAffected }),
  }));
  const update = vi.fn((_table: unknown) => ({ set }));
  const builder = new QueryBuilder();
  const api = callerForDatabase(questsRouter, user.userId, {
    update,
    select: builder.select.bind(builder),
  } as never);
  const change = () => api.checkRewards({ questId: entry.questId, changeRoute: true });
  const goal = (id: string) => user.questData![0]!.goals.find((g) => g.id === id)!;
  return { api, user, entry, questId, quest, update, set, change, goal };
};

it("checks for another route when a battle also preloads orphaned history", () => {
  const { user, entry } = setup();
  // History can outlive a removed quest definition.
  const orphan = { ...entry, quest: null } as unknown as typeof entry;
  expect(hasPendingRouteChoice({ ...user, userQuests: [orphan] })).toBe(false);
  expect(hasPendingRouteChoice({ ...user, userQuests: [orphan, entry] })).toBe(true);
});

it.each([0, 1, 2])(
  "switches after %i spar wins and requires all eight Arena wins",
  async (wins) => {
    const { user, questId, quest, update, set, change, goal } = setup(wins);
    const expected = structuredClone(user.questData);
    expected![0]!.goals[0]!.selectedNextObjectiveId = "c1b";
    expect(hasPendingRouteChoice(user)).toBe(true);
    expect(await change()).toMatchObject({
      success: true,
      resolved: false,
      rewards: { reward_exp: 0, reward_money: 0 },
      userPatch: { questData: expected },
    });
    expect(hasPendingRouteChoice(user)).toBe(false);
    expect((await change()).success).toBe(false);
    expect(update).toHaveBeenCalledTimes(1);
    expect(update).toHaveBeenCalledWith(userData);
    expect(set.mock.calls[0]?.[0]).toMatchObject({ questData: expected });
    expect(getSeenQuestDialogue(quest, user.questData![0]!)[0]?.answer).toBe("Arena");
    const earn = (increment: number) => {
      user.questData = getNewTrackers(user, [
        { task: "spars_won", increment: 1 },
        { task: "arena_kills", increment },
      ]).trackers;
      return getActiveObjective(quest, user.questData.find((t) => t.id === questId)!)
        ?.id;
    };
    expect(earn(7)).toBe("c1b");
    expect(goal("c1b").value).toBe(7);
    expect(goal("c1").value).toBe(wins);
    expect(earn(1)).toBe("d2");
    expect(getReward(user, questId, "w1")).toMatchObject({
      resolved: true,
      rewards: { reward_exp: 5750, reward_money: 15000 },
    });
  },
);

it("rejects a complete spar count and a completed objective", async () => {
  const { goal, change, update } = setup(3);
  expect((await change()).success).toBe(false);
  Object.assign(goal("c1"), { value: 2, done: true });
  expect((await change()).success).toBe(false);
  expect(update).not.toHaveBeenCalled();
});

it("rejects competing replies, tainted Arena progress, battles and other quests", async () => {
  const { api, goal, entry, questId, user, update, change } = setup();
  expect(
    (await api.checkRewards({ questId, changeRoute: true, nextObjectiveId: "w1" }))
      .success,
  ).toBe(false);
  goal("c1b").value = 1;
  expect((await change()).success).toBe(false);
  goal("c1b").value = 0;
  user.status = "BATTLE";
  expect((await change()).success).toBe(false);
  user.status = "AWAKE";
  entry.questId = entry.quest.id = user.questData![0]!.id = "unrelated";
  expect((await change()).success).toBe(false);
  expect(update).not.toHaveBeenCalled();
});

it("refuses a stale account or attempt snapshot with no prize", async () => {
  const result = await setup(2, 0).change();
  expect(result).toMatchObject({
    success: false,
    message: "Quest state changed, please try again",
  });
  expect(result.rewards).toBeUndefined();
  expect(result.userPatch).toBeUndefined();
});

it("guards only a live attempt with a matching unsatisfied choice during battle preload", () => {
  const { user, entry } = setup();
  expect(hasPendingRouteChoice(user)).toBe(true);
  expect(hasPendingRouteChoice({ ...user, userQuests: [] })).toBe(false);
  expect(hasPendingRouteChoice({ ...user, questData: [] })).toBe(false);
  entry.endAt = new Date();
  expect(hasPendingRouteChoice(user)).toBe(false);
  entry.endAt = null;
  entry.completed = 1;
  expect(hasPendingRouteChoice(user)).toBe(false);
  expect(hasPendingRouteChoice(sparringClearanceUser(3))).toBe(false);
});
