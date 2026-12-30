import { afterEach, beforeEach, expect, it, vi } from "bun:test";
import { eq } from "drizzle-orm";
import {
  quest,
  questHistory,
  trainingLog,
  userData,
  userQueue,
} from "@/drizzle/schema";
import { Pusher } from "@/libs/pusher";
import { fetchUpdatedUser } from "@/routers/profile";
import { questsRouter } from "@/routers/quests";
import { prepareActionReadiness } from "@/server/utils/actionReadiness";
import { fetchActionUser } from "@/server/utils/profileDefinitions";
import { getObjectiveSchema, QuestValidatorRawSchema } from "@/validators/objectives";
import { insertQuests, insertUsers } from "../../../../setup/factories";
import {
  callerForDatabase,
  describeWithDatabase,
  getTestDatabase,
  resetTables,
} from "../../../../setup/testDatabase";

const userId = "runner";
const questId = "tally";

describeWithDatabase("partial achievement rewards", () => {
  beforeEach(async () => {
    await resetTables(questHistory, quest, trainingLog, userQueue, userData);
    vi.spyOn(Pusher.prototype, "trigger").mockResolvedValue(undefined);
    await insertUsers([
      {
        userId,
        level: 18,
        rank: "GENIN",
        status: "AWAKE",
        money: 1000,
        errands: 2,
        missionsD: 2,
        tutorialOn: false,
        primaryElement: "Fire",
        secondaryElement: "Water",
        regeneration: 0,
      },
    ]);
  });
  afterEach(() => vi.restoreAllMocks());

  it("keeps timed training through reloads before the first achievement payout", async () => {
    const db = await getTestDatabase();
    const task = "minutes_training";
    await insertQuests([
      {
        id: questId,
        questType: "achievement",
        hidden: false,
        consecutiveObjectives: false,
        content: QuestValidatorRawSchema.shape.content.parse({
          objectives: [30, 45].map((value) =>
            getObjectiveSchema(task).parse({
              id: `goal-${value}`,
              task,
              value,
              reward_money: value * 100,
            }),
          ),
          reward: { reward_money: 500 },
          sceneBackground: "",
          sceneCharacters: [],
        }),
      },
    ]);
    const api = callerForDatabase(questsRouter, userId, db);
    const reload = () => fetchUpdatedUser({ client: db, userId, forceRegen: true });
    const minutes = async () => {
      const row = await db.query.userData.findFirst();
      return row?.questData?.find((t) => t.id === questId)?.goals.map((g) => g.value);
    };
    const finishSession = async () => {
      const start = new Date(Date.now() - 16 * 60_000);
      await db
        .update(userData)
        .set({
          currentlyTrainingMastery: "ninjutsuMastery",
          masteryTrainingStartedAt: start,
          trainingSpeed: "15min",
          regenAt: start,
        })
        .where(eq(userData.userId, userId));
      await reload();
      await reload();
    };
    await reload();
    expect(await minutes()).toBeUndefined();
    await finishSession();
    expect(await minutes()).toEqual([15, 15]);
    await finishSession();
    expect((await minutes())?.[1]).toBe(30);
    await api.checkRewards({ questId });
    await reload();
    await api.checkRewards({ questId });
    expect((await db.query.userData.findFirst())?.money).toBe(4000);
    const awake = await fetchActionUser(db, userId);
    expect(awake.userQuests).toHaveLength(0);
    expect(prepareActionReadiness(awake, []).user).toBe(awake);
    const start = new Date(Date.now() - 16 * 60_000);
    await db
      .update(userData)
      .set({
        status: "ASLEEP",
        autoWakeUp: true,
        currentlyTrainingMastery: "ninjutsuMastery",
        masteryTrainingStartedAt: start,
        trainingSpeed: "15min",
        regenAt: start,
      })
      .where(eq(userData.userId, userId));
    const waiting = new Date();
    await db
      .update(userData)
      .set({ masteryTrainingStartedAt: waiting })
      .where(eq(userData.userId, userId));
    const trainee = await fetchActionUser(db, userId);
    expect(trainee.userQuests).toHaveLength(0);
    expect(prepareActionReadiness(trainee, []).user.questData).toEqual(awake.questData);
    await db
      .update(userData)
      .set({ masteryTrainingStartedAt: start })
      .where(eq(userData.userId, userId));
    const waking = prepareActionReadiness(await fetchActionUser(db, userId), []);
    expect(waking.user.status).toBe("AWAKE");
    expect(waking.user.questData?.find((t) => t.id === questId)?.goals[1]?.value).toBe(
      45,
    );

    expect(await db.query.questHistory.findMany()).toHaveLength(0);
  });

  it.each(["errands_total", "d_missions_total"] as const)(
    "retains collected %s rewards across a profile refresh and later tiers",
    async (task) => {
      const db = await getTestDatabase();
      await insertQuests([
        {
          id: questId,
          questType: "achievement",
          hidden: false,
          consecutiveObjectives: false,
          content: QuestValidatorRawSchema.shape.content.parse({
            objectives: [2, 3, 4].map((value) =>
              getObjectiveSchema(task).parse({
                id: `goal-${value}`,
                task,
                value,
                reward_money: value * 100,
              }),
            ),
            reward: { reward_money: 500 },
            sceneBackground: "",
            sceneCharacters: [],
          }),
        },
      ]);
      const api = callerForDatabase(questsRouter, userId, db);
      const claim = () => api.checkRewards({ questId });
      const balance = async () => (await db.query.userData.findFirst())?.money;
      await claim();
      expect(await balance()).toBe(1200);
      const reload = await fetchUpdatedUser({ client: db, userId, forceRegen: true });
      await claim();
      expect(await balance()).toBe(1200);
      const tracker = reload.user?.questData?.find((t) => t.id === questId);
      expect(tracker?.goals[0]).toMatchObject({ done: true, collected: true });
      expect(await db.query.questHistory.findMany()).toHaveLength(0);
      await db
        .update(userData)
        .set({ errands: 3, missionsD: 3 })
        .where(eq(userData.userId, userId));
      await Promise.all([claim(), claim()]);
      expect(await balance()).toBe(1500);
      await db
        .update(userData)
        .set({ errands: 4, missionsD: 4 })
        .where(eq(userData.userId, userId));
      await claim();
      await claim();
      expect(await balance()).toBe(2400);
      expect(await db.query.questHistory.findMany()).toMatchObject([
        { questId, completed: 1 },
      ]);
    },
  );
});
