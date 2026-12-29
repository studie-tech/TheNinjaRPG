import { afterEach, beforeEach, expect, it, vi } from "bun:test";
import { eq } from "drizzle-orm";
import { ID_ACADEMY_BARRIER, ID_ACADEMY_CINDER_FIELD } from "@/drizzle/constants";
import {
  aiProfile,
  badge,
  battle,
  battleHistory,
  gameAsset,
  quest,
  questHistory,
  userBadge,
  userData,
} from "@/drizzle/schema";
import { CombatLessons, curriculum } from "@/libs/combat/curriculum";
import { Pusher } from "@/libs/pusher";
import { combatRouter } from "@/routers/combat";
import { questsRouter } from "@/routers/quests";
import { QuestValidator } from "@/validators/objectives";
import {
  insertDefaultAiProfile,
  insertQuestHistory,
  insertUsers,
} from "../../../../setup/factories";
import { readMigration } from "../../../../setup/migrations";
import { stubRateLimitTransport } from "../../../../setup/rateLimit";
import {
  callerFor,
  describeWithDatabase,
  getTestDatabase,
  resetTables,
  runRawSql,
} from "../../../../setup/testDatabase";

describeWithDatabase("Academy lesson settlement", () => {
  beforeEach(async () => {
    vi.spyOn(Pusher.prototype, "trigger").mockResolvedValue(undefined);
    // Keep the tRPC limiter and combat-receipt Redis traffic local, like other combat suites.
    stubRateLimitTransport({ answerOtherRequests: true });
    await resetTables(
      userBadge,
      badge,
      battleHistory,
      gameAsset,
      battle,
      questHistory,
      quest,
      aiProfile,
      userData,
    );
    await insertUsers([
      {
        userId: "hero",
        username: "Hero",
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
    ]);
    await insertDefaultAiProfile();
    await runRawSql(await readMigration("0225_academy_combat_lessons.sql"));
  });
  afterEach(() => vi.restoreAllMocks());

  const applyBadges = async () =>
    runRawSql(await readMigration("0226_academy_chapter_badges.sql"));
  const milestones = [
    [19, "academy-combat-foundations"],
    [25, "academy-combat-tactics"],
    [27, "academy-combat-graduate"],
  ] as const;
  const completedLessons = (userId: string, count: number) =>
    Array.from({ length: count }, (_, i) => ({
      userId,
      questId: `academy-combat-${String(i + 1).padStart(2, "0")}`,
      questType: "starter" as const,
      completed: 1,
      previousCompletes: 1,
      endAt: new Date(),
    }));

  it("backfills complete chapters once and leaves incomplete histories alone", async () => {
    const db = await getTestDatabase();
    await insertUsers([
      { userId: "bronze" },
      { userId: "silver" },
      { userId: "partial" },
    ]);
    await insertQuestHistory([
      ...completedLessons("hero", 27),
      ...completedLessons("bronze", 19),
      ...completedLessons("silver", 26),
      ...completedLessons("partial", 27).filter(
        (row) => row.questId !== "academy-combat-08",
      ),
    ]);
    await applyBadges();
    await applyBadges();
    const badges = await db.query.userBadge.findMany();
    const owned = (id: string) =>
      badges
        .filter((b) => b.userId === id)
        .map((b) => b.badgeId)
        .sort();
    expect(owned("partial")).toEqual([]);
    expect(owned("bronze")).toEqual([milestones[0][1]]);
    expect(owned("silver")).toEqual([milestones[0][1], milestones[1][1]]);
    expect(owned("hero")).toEqual(milestones.map(([, id]) => id).sort());
    const rows = await db.query.quest.findMany({ orderBy: quest.id });
    for (const [index, row] of rows.entries()) {
      const milestone = milestones.find(([number]) => number === index + 1);
      expect(QuestValidator.parse(row).content.reward.reward_badges).toEqual(
        milestone ? [milestone[1]] : [],
      );
    }
  });

  for (const [number, badgeId] of milestones) {
    it(`grants the chapter badge once on claiming lesson ${number}`, async () => {
      await applyBadges();
      await insertQuestHistory(completedLessons("hero", number - 1));
      const db = await getTestDatabase();
      const quests = await callerFor(questsRouter, "hero");
      const combat = await callerFor(combatRouter, "hero");
      const questId = `academy-combat-${number}`;
      expect(await quests.startQuest({ questId, userSector: 100 })).toMatchObject({
        success: true,
      });
      await quests.checkRewards({ questId });
      const created = await db.query.battle.findFirst();
      const lesson = created?.extraState.combatLesson;
      if (!created || !lesson) throw new Error("Missing chapter battle");
      expect(created.usersState.find((u) => !u.isAi)?.isAutoCombat).toBe(false);
      await db
        .update(battle)
        .set({
          extraState: {
            ...created.extraState,
            lessonProgress: { step: curriculum[lesson].steps.length },
          },
          usersState: created.usersState.map((u) =>
            u.isAi ? { ...u, curHealth: 0 } : u,
          ),
        })
        .where(eq(battle.id, created.id));
      expect((await combat.getBattle({ battleId: created.id })).result?.outcome).toBe(
        "Won",
      );
      expect(await db.query.userBadge.findMany()).toHaveLength(0);
      await quests.checkRewards({ questId });
      await quests.checkRewards({ questId });
      expect(await db.query.userBadge.findMany()).toMatchObject([
        { userId: "hero", badgeId },
      ]);
    });
  }

  it("replaces the shared banner with distinct lesson artwork and preserves edited images", async () => {
    const db = await getTestDatabase();
    const migration = await readMigration("0227_academy_lesson_art.sql");
    await runRawSql(migration);
    const rows = await db.query.quest.findMany({ orderBy: quest.id });
    expect(new Set(rows.map((row) => row.image)).size).toBe(CombatLessons.length);
    for (const row of rows)
      expect(row.image).toStartWith("https://uploadthing.b-cdn.net/f/");
    await db
      .update(quest)
      .set({ image: "custom.webp" })
      .where(eq(quest.id, "academy-combat-01"));
    await runRawSql(migration);
    const first = await db.query.quest.findFirst({
      where: eq(quest.id, "academy-combat-01"),
    });
    expect(first?.image).toBe("custom.webp");
  });

  it("publishes the two lesson props without adding them to random battlefields", async () => {
    const db = await getTestDatabase();
    const migration = await readMigration("0228_academy_cinder_field.sql");
    await runRawSql(migration);
    await runRawSql(migration);
    const props = await db.query.gameAsset.findMany();
    expect(props.map((asset) => asset.id).sort()).toEqual([
      ID_ACADEMY_CINDER_FIELD,
      ID_ACADEMY_BARRIER,
    ]);
    for (const asset of props) {
      expect(asset).toMatchObject({
        type: "STATIC",
        onInitialBattleField: false,
        hidden: false,
      });
      expect(asset.image).toStartWith("https://uploadthing.b-cdn.net/f/");
    }
  });

  it("places the barricade between the two fighters in Over the Barrier", async () => {
    const db = await getTestDatabase();
    const quests = await callerFor(questsRouter, "hero");
    await insertQuestHistory(completedLessons("hero", 1));
    expect(
      await quests.startQuest({ questId: "academy-combat-02", userSector: 100 }),
    ).toMatchObject({ success: true });
    await quests.checkRewards({ questId: "academy-combat-02" });
    const crossing = await db.query.battle.findFirst();
    expect(crossing?.groundEffects).toContainEqual(
      expect.objectContaining({
        type: "barrier",
        staticAssetPath: ID_ACADEMY_BARRIER,
        longitude: 3,
        latitude: 2,
      }),
    );
  });

  it.each([
    { lesson: 4, moves: ["defensiveStance", "wait", "basicAttack"], outcome: "Won" },
    { lesson: 4, moves: ["wait"], outcome: "Lost" },
    { lesson: 5, moves: ["tonic", "wave", "wait", "basicAttack"], outcome: "Won" },
    { lesson: 5, moves: ["wave", "wait"], outcome: "Lost" },
    { lesson: 8, moves: ["expose", "offensiveStance", "basicAttack"], outcome: "Lost" },
    {
      lesson: 8,
      moves: ["expose", "offensiveStance", "wait", "basicAttack"],
      outcome: "Won",
    },
  ])(
    "resolves lesson $lesson as $outcome after $moves",
    async ({ lesson, moves, outcome }) => {
      const db = await getTestDatabase();
      const quests = await callerFor(questsRouter, "hero");
      const combat = await callerFor(combatRouter, "hero");
      await insertQuestHistory(completedLessons("hero", lesson - 1));
      const questId = `academy-combat-0${lesson}`;
      await quests.startQuest({ questId, userSector: 100 });
      await quests.checkRewards({ questId });
      const created = await db.query.battle.findFirst();
      if (!created) throw new Error("Missing practice battle");
      let version = created.version;
      // Lemu opens The Second Move before the player can choose a stance.
      const turns = lesson === 4 ? [undefined, ...moves] : moves;
      for (const [index, actionId] of turns.entries()) {
        const response = await combat.performAction({
          battleId: created.id,
          version,
          actionId,
          longitude:
            actionId === "wave"
              ? 4
              : actionId === "basicAttack" || actionId === "expose"
                ? 3
                : 2,
          latitude: 2,
        });
        const next = response.battleUpdate;
        if (!next) throw new Error("Missing practice update");
        version = next.version;
        const player = next.usersState.find((user) => user.userId === "hero");
        if (actionId === "wave") expect(player?.curChakra).toBe(0);
        if (index < turns.length - 1) {
          expect(response.result).toBeFalsy();
          if (actionId === "wait") {
            expect(next.round).toBe(2);
            expect(player?.curHealth).toBeGreaterThan(0);
            expect(next.usersState.find((user) => user.isAi)?.longitude).toBe(3);
          }
        } else {
          expect(response.result?.outcome).toBe(outcome);
          if (outcome === "Lost" && lesson === 8) {
            expect(
              next.usersState.find((user) => user.isAi)?.curHealth,
            ).toBeLessThanOrEqual(0);
            expect(response.result?.notifications.join(" ")).toContain(
              "A knockout alone",
            );
          } else if (outcome === "Lost") expect(player?.curHealth).toBe(0);
        }
      }
    },
  );

  it("hands control back after Bind without repeating the player's End Turn", async () => {
    const db = await getTestDatabase();
    const quests = await callerFor(questsRouter, "hero");
    const combat = await callerFor(combatRouter, "hero");
    await insertQuestHistory(completedLessons("hero", 10));
    const questId = "academy-combat-11";
    await quests.startQuest({ questId, userSector: 100 });
    await quests.checkRewards({ questId });
    const created = await db.query.battle.findFirst();
    if (!created) throw new Error("Missing practice battle");
    const bind = await combat.performAction({
      battleId: created.id,
      version: created.version,
      actionId: "bind",
      longitude: 3,
      latitude: 2,
    });
    if (!bind.battleUpdate) throw new Error("Missing Bind result");
    const reply = await combat.performAction({
      battleId: created.id,
      version: bind.battleUpdate.version,
      actionId: "wait",
      longitude: 2,
      latitude: 2,
    });
    expect(reply.battleUpdate?.round).toBe(2);
    expect(reply.battleUpdate?.activeUserId).toBe("hero");
    expect(reply.battleUpdate?.extraState.lessonProgress).toMatchObject({ step: 2 });
    expect(reply.battleUpdate?.extraState.lessonProgress?.feedback).toBeUndefined();
  });

  it("publishes every preset in a single playable prerequisite chain", async () => {
    const db = await getTestDatabase();
    const rows = await db.query.quest.findMany({ orderBy: quest.id });
    expect(rows).toHaveLength(CombatLessons.length);
    for (const [index, row] of rows.entries()) {
      const key = CombatLessons[index];
      if (!key) throw new Error("Missing lesson definition");
      const plan = curriculum[key];
      expect(row.name).toContain(plan.title);
      expect(row.successDescription).toBe(plan.tip);
      expect(row).toMatchObject({
        hidden: false,
        maxAttempts: -1,
        maxCompletes: 1,
        prerequisiteQuestId: rows[index - 1]?.id ?? "",
      });
      expect(QuestValidator.parse(row).content.objectives[0]).toMatchObject({
        combatLesson: key,
        description: plan.goal,
      });
      expect(QuestValidator.safeParse({ ...row, teamEnabled: true }).success).toBe(
        false,
      );
      expect(QuestValidator.safeParse({ ...row, questType: "mission" }).success).toBe(
        false,
      );
    }
  });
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
            questId: "academy-combat-01",
            userSector: 100,
            replayLesson: true,
          })
        ).success,
      ).toBe(false);

      expect(
        (await quests.startQuest({ questId: "academy-combat-02", userSector: 100 }))
          .success,
      ).toBe(false);
      expect(
        await quests.startQuest({ questId: "academy-combat-01", userSector: 100 }),
      ).toMatchObject({ success: true });
      await quests.checkRewards({ questId: "academy-combat-01" });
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
          extraState: {
            ...created.extraState,
            lessonProgress: { step: curriculum["First Spar"].steps.length },
          },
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
        defaultAutoCombat: true,
        battleId: null,
        level: 50,
        curHealth: 77,
        curStamina: 66,
        curChakra: 55,
        pveFights: before?.pveFights,
        experience: before?.experience,
        tutorialStep: before?.tutorialStep,
      });
      expect(
        after?.questData?.find((q) => q.id === "academy-combat-01")?.goals[0],
      ).toMatchObject({
        done: won,
        recentlyDied: !won,
      });
      if (won) {
        await quests.checkRewards({ questId: "academy-combat-01" });
        const completed = await db.query.questHistory.findFirst({
          where: eq(questHistory.questId, "academy-combat-01"),
        });
        expect(completed?.completed).toBe(1);
        expect(
          await quests.startQuest({
            questId: "academy-combat-01",
            userSector: 100,
            replayLesson: true,
          }),
        ).toMatchObject({ success: true });
        const replay = await db.query.battle.findFirst({
          where: eq(battle.id, (await profile())?.battleId ?? ""),
        });
        if (!replay) throw new Error("Missing practice replay");
        expect(replay.usersState.find((u) => !u.isAi)?.isAutoCombat).toBe(false);
        expect(replay.extraState.questBattleSource).toBeUndefined();
        await db
          .update(battle)
          .set({
            extraState: {
              ...replay.extraState,
              lessonProgress: { step: curriculum["First Spar"].steps.length },
            },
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
            where: eq(questHistory.questId, "academy-combat-01"),
          }),
        ).toEqual(completed);
        expect(
          await quests.startQuest({ questId: "academy-combat-02", userSector: 100 }),
        ).toMatchObject({ success: true });
      } else {
        expect(
          await quests.retryBattle({ questId: "academy-combat-01" }),
        ).toMatchObject({ success: true });
        const retry = await db.query.battle.findFirst({
          where: eq(battle.id, (await profile())?.battleId ?? ""),
        });
        expect(retry?.extraState.combatLesson).toBe("First Spar");
        expect(retry?.usersState.find((u) => !u.isAi)?.isAutoCombat).toBe(false);
      }
    });
  }
});
