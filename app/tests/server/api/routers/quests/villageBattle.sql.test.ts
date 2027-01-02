import { afterEach, beforeEach, expect, it, vi } from "bun:test";
import { QueryClient } from "@tanstack/react-query";
import { eq } from "drizzle-orm";
import type { UserCache } from "@/deltas/profile";
import { VILLAGE_SYNDICATE_ID } from "@/drizzle/constants";
import {
  aiProfile,
  battle,
  battleAction,
  battleHistory,
  quest,
  questHistory,
  sectorMap,
  userData,
  village,
} from "@/drizzle/schema";
import {
  AUTO_CHECKOUT_MESSAGE,
  AUTO_WAKE_MESSAGE,
  actionStatusMessage,
} from "@/libs/actionReadiness";
import { rebuildBattleReplay } from "@/libs/combat/replay";
import { Pusher } from "@/libs/pusher";
import {
  resolveNpcOutfit,
  resolveWorldActorAppearance,
} from "@/libs/rendering/world3d/actorAppearance";
import { villageFullMessage } from "@/libs/villageChoice";
import { questsRouter } from "@/routers/quests";
import { fetchActionUser } from "@/server/utils/profileDefinitions";
import { invalidatePublishedMapCache } from "@/server/utils/sectorMap";
import { prepareUserUpdate, updateUserCache } from "@/utils/userCache";
import {
  DefeatOpponents,
  DialogObjective,
  MoveToObjective,
} from "@/validators/objectives";
import { ObjectiveReward } from "@/validators/rewards";
import { storedBattle } from "../../../../setup/battles";
import {
  insertDefaultAiProfile,
  insertQuestHistory,
  insertQuests,
  insertUsers,
} from "../../../../setup/factories";
import { sectorMap as makeMap } from "../../../../setup/sectorMap";
import { beforeStatements, withoutTransactions } from "../../../../setup/statements";
import {
  callerForDatabase,
  describeWithDatabase,
  getTestDatabase,
  recordQueries,
  resetTables,
} from "../../../../setup/testDatabase";

const userId = "post-player";
const portrait =
  "https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261019-v3-Tpmvt0DPZnIoGM7LFNruG-main-fcbea1b32546.webp";
const source = { questId: "post-contract", objectiveId: "fight" };
const challenge = { ...source, action: "finish" } as const;
const tile = { sector: 1062, longitude: 8, latitude: 6 };
const greeting = { line: "Halt.", questions: [], anchor: "road" };

describeWithDatabase("village battle admission", () => {
  beforeEach(async () => {
    await resetTables(
      battleHistory,
      battleAction,
      battle,
      aiProfile,
      questHistory,
      quest,
      sectorMap,
      village,
      userData,
    );
    invalidatePublishedMapCache();
    vi.spyOn(Pusher.prototype, "trigger").mockResolvedValue(undefined);
    const db = await getTestDatabase();
    const map = makeMap(
      10,
      8,
      (x, y) =>
        x === tile.longitude && y === tile.latitude
          ? { terrain: "ocean", battleBiome: "ocean" }
          : {},
      {
        sector: tile.sector,
        anchors: [
          { key: "road", x: 8, y: 6, post: { side: 1 } },
          { key: "gate", x: 6, y: 6, post: { side: 1 } },
        ],
      },
    );
    await db.insert(sectorMap).values({
      id: "gate",
      sector: tile.sector,
      name: map.name,
      width: 10,
      height: 8,
      status: "PUBLISHED",
      normalizedJson: map,
    });
    await insertUsers([
      {
        ...tile,
        userId,
        status: "AWAKE",
        rank: "JONIN",
        level: 50,
        isOutlaw: true,
        tutorialOn: false,
        regeneration: 0,
        regenAt: new Date(),
        primaryElement: "Fire",
        secondaryElement: "Water",
        curHealth: 1000,
        maxHealth: 1000,
      },
      { userId: "escort", isAi: true },
    ]);
    await insertDefaultAiProfile();
    await insertQuests([
      {
        id: source.questId,
        questType: "mission",
        hidden: false,
        requiredVillage: VILLAGE_SYNDICATE_ID,
        consecutiveObjectives: true,
        content: {
          objectives: [
            DefeatOpponents.parse({
              ...tile,
              id: source.objectiveId,
              task: "defeat_opponents",
              sectorType: "specific",
              locationType: "specific",
              opponentAIs: [{ ids: ["escort"], number: 1 }],
            }),
          ],
          encounter: {
            briefing: greeting,
            steps: [
              {
                ...greeting,
                objectiveId: source.objectiveId,
                label: "Visit",
                seconds: 0,
                action: "Fight",
                opponentName: "Gate guard",
                opponentPortrait: portrait,
                followUp: "",
              },
            ],
            handIn: { ...greeting, objectiveId: source.objectiveId, label: "Return" },
          },
        },
      },
    ]);
    await insertQuestHistory([
      { userId, questId: source.questId, questType: "mission", startedAt: new Date() },
    ]);
  });
  afterEach(() => {
    vi.restoreAllMocks();
    invalidatePublishedMapCache();
  });

  it("binds a reply to the active post and commits only one route when tabs disagree", async () => {
    const db = await getTestDatabase();
    const caller = callerForDatabase(questsRouter, userId, withoutTransactions(db));
    const { questId } = source;
    const objectives = [
      MoveToObjective.parse({
        ...tile,
        id: "visit",
        task: "move_to_location",
        nextObjectiveId: "gate",
      }),
      DialogObjective.parse({
        id: "gate",
        task: "dialog",
        nextObjectiveId: [
          { text: "Join Akikaze", nextObjectiveId: "join" },
          { text: "Climb", nextObjectiveId: "roof" },
          { text: "Show writ", nextObjectiveId: "door" },
        ],
      }),
      MoveToObjective.parse({
        ...tile,
        id: "join",
        task: "move_to_location",
        reward_village_membership: "AKIKAZE",
        nextObjectiveId: "report",
      }),
      ...["roof", "door"].map((id) =>
        MoveToObjective.parse({
          ...tile,
          id,
          task: "move_to_location",
          nextObjectiveId: "report",
        }),
      ),
      MoveToObjective.parse({ ...tile, id: "report", task: "move_to_location" }),
    ];
    const steps = objectives.map(({ id }) => ({
      ...greeting,
      objectiveId: id,
      anchor: id === "gate" ? "gate" : "road",
      label: "Visit",
      seconds: 0,
      action: "Continue",
      followUp: "",
    }));
    await db
      .update(quest)
      .set({
        content: {
          reward: ObjectiveReward.parse({}),
          objectives,
          encounter: {
            briefing: greeting,
            steps,
            handIn: { ...greeting, objectiveId: "report", label: "Return" },
          },
        },
      })
      .where(eq(quest.id, questId));
    const answer = (nextObjectiveId?: string) =>
      caller.interactAtPost({ ...challenge, objectiveId: "gate", nextObjectiveId });
    expect(
      (await caller.interactAtPost({ ...challenge, objectiveId: "visit" })).success,
    ).toBe(true);
    expect((await answer("roof")).success).toBe(false);
    await db.update(userData).set({ longitude: 6 }).where(eq(userData.userId, userId));
    expect((await answer()).success).toBe(false);
    expect((await answer("report")).success).toBe(false);
    // A reply at a post follows the same village capacity rules as the logbook.
    await db.insert(village).values([
      { id: "aki", name: "Akikaze", sector: 1, kageId: "kage" },
      { id: "hyo", name: "Hyorin", sector: 2, kageId: "kage" },
      { id: "aka", name: "Akasumi", sector: 3, kageId: "kage" },
    ]);
    await insertUsers(
      Array.from({ length: 30 }, (_, i) => ({
        userId: `aki-${i}`,
        username: `aki-${i}`,
        villageId: "aki",
        lastActiveAt: new Date(),
      })),
    );
    expect(await answer("join")).toMatchObject({
      success: false,
      message: villageFullMessage("Akikaze"),
    });
    const results = await Promise.all([answer("roof"), answer("door")]);
    expect(results.filter((r) => r.success)).toHaveLength(1);
    const [saved] = await db
      .select({ trackers: userData.questData })
      .from(userData)
      .where(eq(userData.userId, userId));
    expect(
      saved?.trackers
        ?.find((t) => t.id === questId)
        ?.goals.find((g) => g.id === "gate"),
    ).toMatchObject({
      done: true,
      checkedPost: "gate",
      longitude: 6,
      selectedNextObjectiveId: results[0]?.success ? "roof" : "door",
    });
    expect((await answer("roof")).success).toBe(false);
  });

  it("waits for the explicit challenge and admits one battle without completing the stop", async () => {
    const db = await getTestDatabase();
    const caller = callerForDatabase(questsRouter, userId, withoutTransactions(db));
    await caller.checkLocationQuest();
    expect(await storedBattle(db)).toBeUndefined();
    expect(
      (await caller.interactAtPost({ ...challenge, action: "start" })).success,
    ).toBe(false);
    const results = await Promise.all([
      caller.interactAtPost(challenge),
      caller.interactAtPost(challenge),
    ]);
    expect(results.filter((result) => result.success)).toHaveLength(1);
    const saved = await storedBattle(db);
    expect(saved?.extraState.questBattleSource).toEqual(source);
    const guard = { username: "Gate guard", controllerId: "escort", avatar: portrait };

    const replay = rebuildBattleReplay(await db.query.battleAction.findMany());
    const outfit = resolveNpcOutfit(guard);
    if (!outfit) throw new Error("Missing registered guard outfit");
    for (const frame of [saved, replay?.[0]]) {
      expect(frame?.background).toBe("ocean");
      const defender = frame?.usersState.find((u) => u.isAi);
      expect(defender).toMatchObject(guard);
      expect(resolveWorldActorAppearance(defender ?? {})).toEqual({
        ...outfit.appearance,
        npcOutfit: true,
      });
    }
    const started = results.find((result) => result.success && "battleId" in result);
    expect(started?.battleId).toBe(saved?.id);
    expect(started?.battle).toMatchObject({ id: saved?.id, background: "ocean" });
    expect(started?.battle?.extraState.questData).toEqual({});
    expect(
      saved?.extraState.questData[userId]?.find((t) => t.id === source.questId)
        ?.goals[0]?.done,
    ).toBe(false);
    expect(await db.query.battle.findMany()).toHaveLength(1);
  });

  it.each(["ASLEEP", "HOSPITALIZED"] as const)(
    "commits %s recovery with the challenge and returns the battle as the final activity",
    async (status) => {
      const db = await getTestDatabase();
      const caller = callerForDatabase(questsRouter, userId, withoutTransactions(db));
      const start = () => caller.interactAtPost(challenge);
      // Warm the definition caches before comparing the two admissions.
      expect((await start()).success).toBe(true);
      const reset = async () => {
        await resetTables(battleHistory, battleAction, battle);
        await db
          .update(userData)
          .set({ status: "AWAKE", battleId: null })
          .where(eq(userData.userId, userId));
      };
      await reset();
      const awake = await recordQueries(start);
      expect(awake.result.success).toBe(true);
      await reset();
      await db
        .update(userData)
        .set({
          status,
          autoWakeUp: true,
          curHealth: status === "ASLEEP" ? 1000 : 0,
          regenAt: new Date(0),
          money: 157,
        })
        .where(eq(userData.userId, userId));
      const cache = new QueryClient();
      const key = ["profile", userId];
      cache.setQueryData(key, {
        userData: await fetchActionUser(db, userId),
        notifications: [],
      });
      const revision = prepareUserUpdate(cache, key);
      const { result, statements } = await recordQueries(start);
      const saved = await storedBattle(db);
      expect(result).toMatchObject({
        success: true,
        battleId: expect.any(String),
        actionNotice: status === "ASLEEP" ? AUTO_WAKE_MESSAGE : AUTO_CHECKOUT_MESSAGE,
        userRecovery: { userId, activity: { status: "BATTLE", battleId: saved?.id } },
      });
      const reads = (queries: string[]) =>
        queries.filter((query) => /^select /i.test(query));
      expect(reads(statements)).toHaveLength(reads(awake.statements).length);
      expect(
        statements.filter((query) => /^update `UserData` /i.test(query)),
      ).toHaveLength(1);
      const actor = await db.query.userData.findFirst({
        where: eq(userData.userId, userId),
      });
      const admitted = { status: "BATTLE", battleId: saved?.id, money: 157 };
      expect(actor).toMatchObject(admitted);
      expect(saved?.usersState.find((u) => u.controllerId === userId)?.curHealth).toBe(
        1000,
      );
      if (!result.success || !("battleId" in result))
        throw new Error("Missing admission");
      await updateUserCache(cache, key, result, { revision });
      expect(cache.getQueryData<UserCache>(key)?.userData).toMatchObject(admitted);
      expect(cache.getQueryState(key)?.isInvalidated).toBe(false);
      cache.clear();
      expect((await caller.interactAtPost(challenge)).success).toBe(false);
      expect(await db.query.battle.findMany()).toHaveLength(1);
    },
  );

  it.each(["ASLEEP", "HOSPITALIZED"] as const)(
    "does not force a wake or pay for hospital treatment from %s",
    async (status) => {
      const db = await getTestDatabase();
      const caller = callerForDatabase(questsRouter, userId, withoutTransactions(db));
      await db
        .update(userData)
        .set({
          status,
          autoWakeUp: false,
          curHealth: 10,
          regenAt: new Date(),
          money: 99999,
        })
        .where(eq(userData.userId, userId));
      // Hydration records the quest location before checking battle readiness.
      const rejection = {
        success: false,
        message: actionStatusMessage(status),
        requiresUserRefresh: true,
      } as const;
      expect(await caller.interactAtPost(challenge)).toEqual(rejection);
      expect(await storedBattle(db)).toBeUndefined();
      const actor = await db.query.userData.findFirst({
        where: eq(userData.userId, userId),
      });
      expect(actor).toMatchObject({ status, battleId: null, money: 99999 });
      expect(
        actor?.questData?.find((tracker) => tracker.id === source.questId)?.goals[0],
      ).toMatchObject({ id: source.objectiveId, locationChecked: true, done: false });
    },
  );

  it("keeps the player asleep when auto-wake is disabled during admission", async () => {
    const db = await getTestDatabase();
    const where = eq(userData.userId, userId);
    await db.update(userData).set({ status: "ASLEEP", autoWakeUp: true }).where(where);
    const raced = beforeStatements(
      withoutTransactions(db),
      userData,
      [() => db.update(userData).set({ autoWakeUp: false }).where(where)],
      { when: (set) => set.status === "BATTLE" },
    );
    const caller = callerForDatabase(questsRouter, userId, raced);
    expect((await caller.interactAtPost(challenge)).success).toBe(false);
    expect(await storedBattle(db)).toBeUndefined();
    expect(await db.query.userData.findFirst({ where })).toMatchObject({
      status: "ASLEEP",
      autoWakeUp: false,
      battleId: null,
    });
  });

  it.each(["moved", "ended"])(
    "rejects a challenge when the player or attempt %s during admission",
    async (change) => {
      const db = await getTestDatabase();
      const raced = beforeStatements(
        withoutTransactions(db),
        userData,
        [
          () =>
            change === "moved"
              ? db
                  .update(userData)
                  .set({ longitude: tile.longitude + 1 })
                  .where(eq(userData.userId, userId))
              : db
                  .update(questHistory)
                  .set({ endAt: new Date() })
                  .where(eq(questHistory.questId, source.questId)),
        ],
        { when: (set) => set.status === "BATTLE" },
      );
      const caller = callerForDatabase(questsRouter, userId, raced);
      expect((await caller.interactAtPost(challenge)).success).toBe(false);
      expect(await storedBattle(db)).toBeUndefined();
      expect(await db.query.battleHistory.findMany()).toHaveLength(0);
      const user = await db.query.userData.findFirst({
        where: eq(userData.userId, userId),
      });
      expect(user).toMatchObject({ status: "AWAKE", battleId: null });
      expect(
        user?.questData?.find((t) => t.id === source.questId)?.goals[0]?.done,
      ).toBe(false);
    },
  );
});
