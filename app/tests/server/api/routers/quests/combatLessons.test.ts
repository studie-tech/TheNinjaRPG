import { afterEach, beforeEach, expect, it, vi } from "bun:test";
import { eq } from "drizzle-orm";
import { BLACKSTEEL_DOUBLE_AI_ID } from "@/drizzle/constants";
import {
  aiProfile,
  battle,
  battleHistory,
  quest,
  questHistory,
  userData,
} from "@/drizzle/schema";
import { Pusher } from "@/libs/pusher";
import { combatLessonDrafts } from "@/libs/quest/combatLessons";
import { combatRouter } from "@/routers/combat";
import { questsRouter } from "@/routers/quests";
import {
  insertDefaultAiProfile,
  insertQuests,
  insertUsers,
} from "../../../../setup/factories";
import {
  callerFor,
  describeWithDatabase,
  getTestDatabase,
  resetTables,
} from "../../../../setup/testDatabase";

describeWithDatabase("Academy lesson settlement", () => {
  beforeEach(async () => {
    vi.spyOn(Pusher.prototype, "trigger").mockResolvedValue(undefined);
    await resetTables(battleHistory, battle, questHistory, quest, aiProfile, userData);
    await insertUsers([
      {
        userId: "hero",
        rank: "JONIN",
        level: 50,
        status: "AWAKE",
        sector: 100,
        defaultAutoCombat: true,
        regeneration: 0,
        curHealth: 77,
        maxHealth: 200,
        curStamina: 66,
        curChakra: 55,
        tutorialOn: false,
      },
      { userId: BLACKSTEEL_DOUBLE_AI_ID, isAi: true },
    ]);
    await insertDefaultAiProfile();
    await insertQuests(
      combatLessonDrafts("spar", "puzzle").map((q) => ({ ...q, hidden: false })),
    );
  });
  afterEach(() => vi.restoreAllMocks());

  for (const won of [true, false]) {
    it(`preserves real stats on ${won ? "victory" : "defeat"} and gates the follow-up`, async () => {
      const db = await getTestDatabase();
      const quests = await callerFor(questsRouter, "hero");
      const combat = await callerFor(combatRouter, "hero");
      const profile = () =>
        db.query.userData.findFirst({ where: eq(userData.userId, "hero") });
      const before = await profile();
      expect(
        (
          await quests.startQuest({
            questId: "spar",
            userSector: 100,
            replayLesson: true,
          })
        ).success,
      ).toBe(false);
      expect((await quests.createCombatLessons()).success).toBe(false);
      expect(
        (await quests.startQuest({ questId: "puzzle", userSector: 100 })).success,
      ).toBe(false);
      expect(
        await quests.startQuest({ questId: "spar", userSector: 100 }),
      ).toMatchObject({ success: true });
      await quests.checkRewards({ questId: "spar" });
      const created = await db.query.battle.findFirst();
      if (!created) throw new Error("Missing practice battle");
      expect(created.extraState.combatLesson).toBe("First Spar");
      expect(created.usersState).toHaveLength(2);
      expect(created.usersState.find((u) => !u.isAi)).toMatchObject({
        level: 10,
        isAutoCombat: false,
      });
      expect(
        (await combat.toggleAutoCombat({ battleId: created.id, enabled: true }))
          .success,
      ).toBe(false);
      await db
        .update(battle)
        .set({
          usersState: created.usersState.map((u) =>
            !!u.isAi === won ? { ...u, curHealth: 0 } : u,
          ),
        })
        .where(eq(battle.id, created.id));
      const result = await combat.getBattle({ battleId: created.id });
      expect(result.result?.outcome).toBe(won ? "Won" : "Lost");
      const after = await profile();
      expect(after).toMatchObject({
        status: "AWAKE",
        battleId: null,
        level: 50,
        curHealth: 77,
        curStamina: 66,
        curChakra: 55,
        pveFights: before?.pveFights,
        experience: before?.experience,
        tutorialStep: before?.tutorialStep,
      });
      expect(after?.questData?.find((q) => q.id === "spar")?.goals[0]).toMatchObject({
        done: won,
        recentlyDied: !won,
      });
      if (won) {
        await quests.checkRewards({ questId: "spar" });
        const completed = await db.query.questHistory.findFirst({
          where: eq(questHistory.questId, "spar"),
        });
        expect(completed?.completed).toBe(1);
        expect(
          await quests.startQuest({
            questId: "spar",
            userSector: 100,
            replayLesson: true,
          }),
        ).toMatchObject({ success: true });
        const replay = await db.query.battle.findFirst({
          where: eq(battle.id, (await profile())?.battleId ?? ""),
        });
        if (!replay) throw new Error("Missing practice replay");
        expect(replay.extraState.questBattleSource).toBeUndefined();
        await db
          .update(battle)
          .set({
            usersState: replay.usersState.map((u) =>
              u.isAi ? { ...u, curHealth: 0 } : u,
            ),
          })
          .where(eq(battle.id, replay.id));
        expect((await combat.getBattle({ battleId: replay.id })).result?.outcome).toBe(
          "Won",
        );
        expect(
          await db.query.questHistory.findFirst({
            where: eq(questHistory.questId, "spar"),
          }),
        ).toEqual(completed);
        expect(
          await quests.startQuest({ questId: "puzzle", userSector: 100 }),
        ).toMatchObject({ success: true });
      }
    });
  }
});
