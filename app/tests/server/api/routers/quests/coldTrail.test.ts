import { afterEach, expect, it, vi } from "bun:test";
import { QueryClient } from "@tanstack/react-query";
import { QueryBuilder } from "drizzle-orm/mysql-core";
import { BLACKSTEEL_CHAPTERS } from "@/drizzle/constants";
import { userData } from "@/drizzle/schema";
import { getActiveObjective, getSeenQuestDialogue } from "@/libs/objectives";
import { getNewTrackers } from "@/libs/quest";
import { getReward } from "@/libs/quest/rewards";
import { questsRouter } from "@/server/api/routers/quests";
import { prepareUserUpdate, updateUserCache } from "@/utils/userCache";
import { coldTrailUser } from "../../../../setup/quest";
import { resetServerModuleStubs, stubProfile } from "../../../../setup/serverModules";
import { callerForDatabase } from "../../../../setup/testDatabase";

const questId = BLACKSTEEL_CHAPTERS.find((chapter) => chapter.chapter === 12)!.questId;
afterEach(resetServerModuleStubs);

const setup = (
  id: string = questId,
  rowsAffected = 1,
  craftingItemsChanged = false,
) => {
  const user = coldTrailUser(id);
  stubProfile("fetchUpdatedUser", async () => ({
    user,
    settings: [],
    requiresProgressionRefresh: false,
    requiresUserRefresh: craftingItemsChanged,
    craftingItemsChanged,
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
  return { api, user, update, set };
};

it("switches the saved reply without crediting a request or claiming the ending", async () => {
  const { api, user, update, set } = setup();
  const result = await api.checkRewards({ questId, changeRoute: true });
  expect(result).toMatchObject({
    success: true,
    resolved: false,
    rewards: { reward_exp: 0 },
  });
  expect(update).toHaveBeenCalledTimes(1);
  expect(update).toHaveBeenCalledWith(userData);
  expect(set.mock.calls[0]?.[0]).toMatchObject({ questData: user.questData });
  expect(result.userPatch?.questData).toEqual(user.questData);
  const tracker = user.questData![0]!;
  const quest = user.userQuests[0]!.quest;
  expect(getActiveObjective(quest, tracker)?.id).toBe("d4");
  expect(getSeenQuestDialogue(quest, tracker)[0]?.answer).toBe("Alone");
  expect(tracker.goals.find((g) => g.id === "c4")?.done).toBe(false);
  expect((await api.checkRewards({ questId, changeRoute: true })).success).toBe(false);
  expect(getReward(user, questId, "w1")).toMatchObject({
    resolved: true,
    rewards: { reward_exp: 3750 },
  });
});

it.each([false, true])(
  "projects the changed route only with a complete snapshot (crafting settled=%s)",
  async (crafting) => {
    const { api, user } = setup(questId, 1, crafting);
    const client = new QueryClient();
    const key = ["profile"];
    client.setQueryData(key, { userData: structuredClone(user) });
    const revision = prepareUserUpdate(client, key);
    const result = await api.checkRewards({ questId, changeRoute: true });
    expect(result.success).toBe(true);
    const applied = await updateUserCache(client, key, result, {
      revision,
      delta: result.userDelta,
    });
    expect(applied).toBe(!crafting);
    expect(client.getQueryState(key)?.isInvalidated).toBe(crafting);
    if (!crafting) {
      expect(result.questCacheUpdate?.discoveryUnchanged).toBe(true);
      expect(client.getQueryData(key)).toMatchObject({
        userData: { questData: user.questData },
      });
    }
    client.clear();
  },
);

it("stops a lost snapshot claim", async () => {
  const { api } = setup(questId, 0);
  expect(await api.checkRewards({ questId, changeRoute: true })).toMatchObject({
    success: false,
    message: "Quest state changed, please try again",
  });
});

it("rejects other quests, mixed replies and applications that already advanced", async () => {
  const other = setup("other");
  expect(
    (await other.api.checkRewards({ questId: "other", changeRoute: true })).success,
  ).toBe(false);
  expect(other.update).not.toHaveBeenCalled();
  const { api, user, update } = setup();
  expect(
    (await api.checkRewards({ questId, changeRoute: true, nextObjectiveId: "w1" }))
      .success,
  ).toBe(false);
  user.questData = getNewTrackers(user, [{ task: "join_clan", increment: 1 }]).trackers;
  expect((await api.checkRewards({ questId, changeRoute: true })).success).toBe(false);
  expect(update).not.toHaveBeenCalled();
});
