import { afterEach, beforeEach, expect, it, vi } from "bun:test";
import { eq } from "drizzle-orm";
import { quest, questHistory, userData } from "@/drizzle/schema";
import { Pusher } from "@/libs/pusher";
import { fetchUpdatedUser } from "@/routers/profile";
import { questsRouter } from "@/routers/quests";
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
    await resetTables(questHistory, quest, userData);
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
