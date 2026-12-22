import { afterEach, beforeEach, expect, it, vi } from "bun:test";
import { eq } from "drizzle-orm";
import {
  CREATOR_USERNAME,
  RANKED_PVP_STATS,
  VILLAGE_SYNDICATE_ID,
} from "@/drizzle/constants";
import {
  aiProfile,
  battle,
  battleAction,
  battleHistory,
  bloodline,
  gameSetting,
  item,
  jutsu,
  quest,
  questHistory,
  quickPvpQueue,
  sageMode,
  storeUserIdAlias,
  userData,
  userItem,
  userJutsu,
  village,
  villageAlliance,
} from "@/drizzle/schema";
import { updateUser } from "@/libs/combat/database";
import { calcBattleResult } from "@/libs/combat/settlement";
import { Pusher, type PusherClient } from "@/libs/pusher";
import { updateUserDataForGET3 } from "@/queries/cleaner";
import { fetchBattle } from "@/queries/combat";
import { cleanQuickQueue, quickPlayer } from "@/queries/quickPvp";
import { pvpRankRouter } from "@/server/api/routers/pvprank";
import { quickPvpRouter } from "@/server/api/routers/quickPvp";
import { raidsRouter } from "@/server/api/routers/raids";
import { staffRouter } from "@/server/api/routers/staff";
import { deleteUser } from "@/server/utils/accountDeletion/deleteUserData";
import { invalidateGameSettings } from "@/server/utils/caches/gameSettings";
import { getUtcDayKey } from "@/utils/time";
import { AllObjectives } from "@/validators/objectives";
import {
  insertDefaultAiProfile,
  insertItems,
  insertJutsus,
  insertQuestHistory,
  insertQuests,
  insertUserItems,
  insertUsers,
} from "../../../setup/factories";
import { failStatements } from "../../../setup/statements";
import {
  callerFor,
  callerForDatabase,
  describeWithDatabase,
  getTestDatabase,
  resetTables,
} from "../../../setup/testDatabase";

describeWithDatabase("Quick PvP", () => {
  const player = () => callerFor(quickPvpRouter, "one");
  const staff = () => callerFor(quickPvpRouter, "two");
  const quickUser = (
    id: string,
    overrides: Partial<typeof userData.$inferInsert> = {},
  ): Partial<typeof userData.$inferInsert> => ({
    userId: id,
    username: id,
    rank: "CHUNIN",
    role: "USER",
    status: "AWAKE",
    villageId: "home",
    sector: 1,
    level: 30,
    experience: 1000,
    curHealth: 100,
    maxHealth: 100,
    curChakra: 100,
    maxChakra: 100,
    curStamina: 100,
    maxStamina: 100,
    dailyPvpSilver: 19,
    pvpSilverDay: getUtcDayKey(),
    ...overrides,
  });
  beforeEach(async () => {
    vi.spyOn(Pusher.prototype, "trigger").mockResolvedValue(undefined);
    await resetTables(
      storeUserIdAlias,
      aiProfile,
      bloodline,
      sageMode,
      item,
      userItem,
      jutsu,
      userJutsu,
      battle,
      battleAction,
      battleHistory,
      questHistory,
      quest,
      gameSetting,
      quickPvpQueue,
      userData,
      village,
      villageAlliance,
    );
    await invalidateGameSettings();
    const db = await getTestDatabase();
    await db.insert(village).values([
      { id: "home", name: "Home", sector: 1, kageId: "kage" },
      { id: "other", name: "Other", sector: 2, kageId: "other-kage" },
    ]);
    await insertUsers([
      quickUser("one"),
      // Village-mates and allies never meet in Quick PvP; see the matching test below.
      quickUser("two", {
        rank: "JONIN",
        role: "HEAD_CONTENT",
        villageId: "other",
        sector: 2,
      }),
    ]);
    await insertDefaultAiProfile();
  });
  afterEach(async () => {
    vi.restoreAllMocks();
    await invalidateGameSettings();
  });
  it("serializes joins, protects ownership and drains waiting players on shutdown", async () => {
    const a = await player(),
      b = await staff();
    expect((await a.join()).success).toBe(false);
    expect((await a.setEnabled({ enabled: true })).success).toBe(false);
    await b.setEnabled({ enabled: true });
    expect(
      (await Promise.all([a.join(), a.join()])).filter((r) => r.success),
    ).toHaveLength(1);
    expect(await a.status()).toMatchObject({
      count: 1,
      inQueue: true,
      queuedAt: expect.any(Date),
      enabled: true,
    });
    expect(await (await callerFor(raidsRouter, "one")).getQueuedActivity()).toEqual({
      kind: "QUICK",
    });
    await (await callerFor(pvpRankRouter, "one")).getRankedPvpQueue();
    expect((await a.leave()).success).toBe(true);
    await a.join();
    await b.setEnabled({ enabled: false });
    expect(await a.status()).toMatchObject({
      count: 0,
      inQueue: false,
      queuedAt: undefined,
      enabled: false,
    });
    expect((await quickPlayer(await getTestDatabase(), "one"))?.status).toBe("AWAKE");
  });
  it("rejects Genin and recovers expired entries without waking a live opponent", async () => {
    const a = await player(),
      b = await staff(),
      db = await getTestDatabase();
    await b.setEnabled({ enabled: true });
    await db.update(userData).set({ rank: "GENIN" }).where(eq(userData.userId, "one"));
    expect((await a.join()).success).toBe(false);
    await db.update(userData).set({ rank: "CHUNIN" }).where(eq(userData.userId, "one"));
    await a.join();
    await b.join();
    await db
      .update(quickPvpQueue)
      .set({ createdAt: new Date(0) })
      .where(eq(quickPvpQueue.userId, "one"));
    await cleanQuickQueue(db);
    await updateUserDataForGET3(db);
    expect((await quickPlayer(db, "one"))?.status).toBe("AWAKE");
    expect((await quickPlayer(db, "two"))?.status).toBe("QUEUED");
  });
  it("confirms a committed leave when retired-entry cleanup fails", async () => {
    const db = await getTestDatabase();
    await (await staff()).setEnabled({ enabled: true });
    const caller = await player();
    await caller.join();
    const failingCleanup = callerForDatabase(
      quickPvpRouter,
      "one",
      failStatements(db, quickPvpQueue, 1, { operations: ["delete"] }),
    );
    expect(await failingCleanup.leave()).toMatchObject({
      success: true,
      userPatch: { status: "AWAKE" },
    });
    expect((await quickPlayer(db, "one"))?.status).toBe("AWAKE");
    expect(await db.query.quickPvpQueue.findFirst()).toMatchObject({
      hasClaimed: false,
    });
    expect(await caller.status()).toMatchObject({ count: 0, inQueue: false });
    expect((await caller.join()).success).toBe(true);
  });
  it("resolves leave versus match with a single owner for each player", async () => {
    const a = await player(),
      b = await staff(),
      db = await getTestDatabase();
    await b.setEnabled({ enabled: true });
    await a.join();
    await b.join();
    const [leave] = await Promise.all([a.leave(), b.match()]);
    const [one, two] = await Promise.all([
      quickPlayer(db, "one"),
      quickPlayer(db, "two"),
    ]);
    expect(one?.status).toBe(leave.success ? "AWAKE" : "BATTLE");
    expect(two?.status).toBe(leave.success ? "QUEUED" : "BATTLE");
    expect(one?.battleId).toBe(two?.battleId);
  });
  it("uses real equipment, jutsu, elements, bloodline and Sage Mode at claim", async () => {
    const a = await player(),
      b = await staff(),
      db = await getTestDatabase();
    await b.setEnabled({ enabled: true });
    await a.join();
    await b.join();
    await db.insert(bloodline).values({
      id: "real",
      name: "Real",
      image: "",
      description: "",
      rank: "A",
      effects: [],
    });
    await db
      .insert(sageMode)
      .values({ id: "sage", name: "Sage", image: "", description: "" });
    await db
      .update(userData)
      .set({
        primaryElement: "Fire",
        bloodlineId: "real",
        sageModeId: "sage",
        isOutlaw: true,
      })
      .where(eq(userData.userId, "one"));
    await insertJutsus([{ id: "owned", name: "Owned", requiredRank: "GENIN" }]);
    await db
      .insert(userJutsu)
      .values({ id: "learned", userId: "one", jutsuId: "owned", equipped: true });
    await insertItems([
      { id: "armor", name: "Armor", itemType: "ARMOR", slot: "CHEST" },
    ]);
    await insertUserItems([
      { id: "worn", userId: "one", itemId: "armor", equipped: "CHEST", durability: 75 },
    ]);
    const match = await a.match();
    const state = (await fetchBattle(db, match.battleId!))!;
    const fighter = state.usersState.find((u) => u.userId === "one")!;
    expect(fighter).toMatchObject({
      bloodlineId: "real",
      sageModeId: "sage",
      primaryElement: "Fire",
    });
    expect(state.extraState.bloodlines.real).toBeDefined();
    expect(state.extraState.sageModes.sage).toBeDefined();
    expect(fighter.items.find((i) => i.id === "worn")).toMatchObject({
      durability: 75,
      equipped: "CHEST",
    });
    expect(fighter.jutsus.find((j) => j.jutsuId === "owned")?.equipped).toBe(true);
  });
  it("moves queue membership on staff rename and clears it with the account", async () => {
    const db = await getTestDatabase();
    await insertUsers([{ userId: "admin", username: CREATOR_USERNAME, role: "OWNER" }]);
    await (await staff()).setEnabled({ enabled: true });
    await (await player()).join();
    const result = await (await callerFor(staffRouter, "admin")).updateUserId({
      userId: "one",
      newUserId: "renamed-quick",
    });
    expect(result.success, result.message).toBe(true);
    expect(await db.query.quickPvpQueue.findFirst()).toMatchObject({
      userId: "renamed-quick",
      hasClaimed: true,
    });
    await deleteUser(db, "renamed-quick");
    expect(await db.query.quickPvpQueue.findMany()).toHaveLength(0);
  });
  it("allows a fresh join after staff recovery", async () => {
    const db = await getTestDatabase();
    await insertUsers([{ userId: "admin", username: CREATOR_USERNAME, role: "OWNER" }]);
    await (await staff()).setEnabled({ enabled: true });
    const caller = await player();
    await caller.join();
    const recovered = await (await callerFor(staffRouter, "admin")).forceAwake({
      userId: "one",
      reason: "Recover stranded player",
    });
    expect(recovered.success).toBe(true);
    expect((await caller.join()).success).toBe(true);
    expect(await caller.status()).toMatchObject({ inQueue: true, count: 1 });
    expect((await quickPlayer(db, "one"))?.status).toBe("QUEUED");
  });
  it("never pairs village-mates or allies, whose wins cost friendly prestige", async () => {
    const a = await player(),
      b = await staff(),
      db = await getTestDatabase();
    await b.setEnabled({ enabled: true });
    await db
      .update(userData)
      .set({ villageId: "home" })
      .where(eq(userData.userId, "two"));
    await a.join();
    await b.join();
    expect(await a.match()).toEqual({ inQueue: true });
    expect(await b.match()).toEqual({ inQueue: true });
    await db
      .update(userData)
      .set({ villageId: "other" })
      .where(eq(userData.userId, "two"));
    await db.insert(villageAlliance).values({
      id: "pact",
      villageIdA: "other",
      villageIdB: "home",
      status: "ALLY",
    });
    expect(await a.match()).toEqual({ inQueue: true });
    expect(await b.match()).toEqual({ inQueue: true });
    await db.update(villageAlliance).set({ status: "ENEMY" });
    expect((await a.match()).battleId).toBeTruthy();
  });
  it("skips older friendly entries in the queue to match a newer eligible opponent", async () => {
    const a = await player(),
      b = await staff(),
      db = await getTestDatabase();
    await insertUsers([quickUser("three", { villageId: "other", sector: 2 })]);
    await db
      .update(userData)
      .set({ villageId: "home" })
      .where(eq(userData.userId, "two"));
    const c = await callerFor(quickPvpRouter, "three");
    await b.setEnabled({ enabled: true });
    await b.join();
    await db
      .update(quickPvpQueue)
      .set({ createdAt: new Date(Date.now() - 20_000) })
      .where(eq(quickPvpQueue.userId, "two"));
    await c.join();
    await a.join();
    const matched = await a.match();
    expect(matched.battleId).toBeTruthy();
    expect((await quickPlayer(db, "one"))?.battleId).toBe(matched.battleId ?? null);
    expect((await quickPlayer(db, "three"))?.battleId).toBe(matched.battleId ?? null);
    expect((await quickPlayer(db, "two"))?.status).toBe("QUEUED");
  });
  it("normalizes villageless players to Syndicate while allowing villager versus outlaw matches", async () => {
    const a = await player(),
      b = await staff(),
      db = await getTestDatabase();
    await b.setEnabled({ enabled: true });
    await db.update(userData).set({ villageId: null, isOutlaw: false });
    await a.join();
    await b.join();
    expect(await a.match()).toEqual({ inQueue: true });
    await db
      .update(userData)
      .set({ villageId: VILLAGE_SYNDICATE_ID, isOutlaw: true })
      .where(eq(userData.userId, "two"));
    expect(await a.match()).toEqual({ inQueue: true });
    expect(await b.match()).toEqual({ inQueue: true });
    await db
      .update(userData)
      .set({ villageId: "home", isOutlaw: false })
      .where(eq(userData.userId, "one"));
    expect((await a.match()).battleId).toBeTruthy();
  });
  it("lets outlaws of one faction meet, since their wins earn notoriety", async () => {
    const a = await player(),
      b = await staff(),
      db = await getTestDatabase();
    await b.setEnabled({ enabled: true });
    await db.update(userData).set({ villageId: "home", isOutlaw: true });
    await a.join();
    await b.join();
    expect((await a.match()).battleId).toBeTruthy();
  });
  it("matches different ranks once and keeps active fights on shutdown", async () => {
    const a = await player(),
      b = await staff(),
      db = await getTestDatabase();
    await b.setEnabled({ enabled: true });
    await a.join();
    await b.join();
    const results = await Promise.all([a.match(), b.match()]);
    expect(results.some((r) => !!r.battleId)).toBe(true);
    await b.setEnabled({ enabled: false });
    const rows = await db.query.battle.findMany();
    expect(rows).toHaveLength(1);
    const state = (await fetchBattle(db, rows[0]!.id))!;
    expect(state.battleType).toBe("QUICK_PVP");
    expect(state.usersState.filter((u) => !u.isAi)).toHaveLength(2);
    for (const u of state.usersState.filter((u) => !u.isAi))
      expect(u).toMatchObject(RANKED_PVP_STATS);
    expect((await quickPlayer(db, "one"))?.status).toBe("BATTLE");
  });
  it.each(["one", "two"])(
    "returns admission for the polling actor %s without changing combat sides",
    async (actorId) => {
      const a = await player(),
        b = await staff(),
        db = await getTestDatabase();
      await b.setEnabled({ enabled: true });
      await a.join();
      await b.join();
      await db
        .update(quickPvpQueue)
        .set({ createdAt: new Date(Date.now() - 10_000) })
        .where(eq(quickPvpQueue.userId, "one"));
      const caller = actorId === "one" ? a : b;
      const result = await caller.match({ originSocketId: "polling-tab" });
      expect(result).toMatchObject({
        success: true,
        inQueue: false,
        requiresUserRefresh: false,
        userPatch: { status: "BATTLE", battleId: result.battleId },
        userDelta: { pvpFights: 1 },
      });
      expect(
        "userPatch" in result && result.userPatch?.immunityUntil !== undefined,
      ).toBe(actorId === "one");
      const state = (await fetchBattle(db, result.battleId!))!;
      expect(state.usersState.find((user) => user.userId === "one")?.isAggressor).toBe(
        true,
      );
      expect(Pusher.prototype.trigger).toHaveBeenCalledWith(
        actorId,
        "event",
        expect.objectContaining({
          type: "battle",
          battleId: result.battleId,
          originSocketId: "polling-tab",
        }),
      );
      expect(await caller.match()).toEqual({
        inQueue: false,
        battleId: result.battleId,
      });
    },
  );
  it.each([
    ["QUICK_PVP", 5, false],
    ["QUICK_PVP", 61, true],
    ["COMBAT", 5, true],
  ] as const)(
    "checks reversed %s history from %i minutes ago for mission credit",
    async (battleType, minutes, eligible) => {
      const a = await player(),
        b = await staff(),
        db = await getTestDatabase();
      await insertQuests([
        {
          id: "first-blood",
          questType: "pvp",
          content: {
            objectives: [
              AllObjectives.parse({ id: "wins", task: "pvp_kills", value: 2 }),
            ],
          },
        },
      ]);
      await insertQuestHistory(
        ["one", "two"].map((userId) => ({
          userId,
          questId: "first-blood",
          questType: "pvp" as const,
        })),
      );
      await db.insert(battleHistory).values({
        battleId: "previous",
        battleType,
        attackedId: "two",
        defenderId: "one",
        createdAt: new Date(Date.now() - minutes * 60_000),
      });
      await b.setEnabled({ enabled: true });
      await a.join();
      await b.join();
      const matched = await a.match();
      const state = (await fetchBattle(db, matched.battleId!))!;
      expect(state.extraState.quickPvpMissionEligible).toBe(eligible);
      state.usersState.find((u) => u.userId === "two")!.curHealth = 0;
      const pusher = { trigger: vi.fn(async () => {}) } as unknown as PusherClient;
      for (const id of ["one", "two"]) {
        await updateUser(
          db,
          pusher,
          structuredClone(state),
          calcBattleResult(state, id)!,
          id,
        );
        const row = await db.query.userData.findFirst({
          where: eq(userData.userId, id),
          columns: { questData: true },
        });
        const mission = row?.questData?.find((t) => t.id === "first-blood");
        expect(mission?.goals.find((g) => g.id === "wins")?.value).toBe(
          id === "one" && eligible ? 1 : 0,
        );
      }
    },
  );

  it("settles against earned stats and spends the last daily Silver slot only once", async () => {
    const a = await player(),
      b = await staff(),
      db = await getTestDatabase();
    await db
      .update(userData)
      .set({ pvpSilverDay: "2000-01-01" })
      .where(eq(userData.userId, "two"));
    await b.setEnabled({ enabled: true });
    await a.join();
    await b.join();
    const matched = await a.match();
    expect(matched.battleId).toBeTruthy();
    const state = (await fetchBattle(db, matched.battleId!))!;
    state.usersState.find((u) => u.userId === "two")!.curHealth = 0;
    const win = calcBattleResult(state, "one")!;
    expect(win.seichiSilver).toBe(2);
    expect(win.experience).toBeGreaterThan(0);
    expect(win.curHealth).toBe(100);
    const loss = calcBattleResult(state, "two")!;
    expect(loss.seichiSilver).toBe(1);
    const pusher = { trigger: vi.fn(async () => {}) } as unknown as PusherClient;
    const retry = structuredClone(win);
    await Promise.all([
      updateUser(db, pusher, structuredClone(state), win, "one"),
      updateUser(db, pusher, structuredClone(state), retry, "one"),
      updateUser(db, pusher, state, loss, "two"),
    ]);
    expect(win.seichiSilver + retry.seichiSilver).toBe(1);
    expect((await quickPlayer(db, "one"))?.dailyPvpSilver).toBe(20);
    expect(await quickPlayer(db, "two")).toMatchObject({
      dailyPvpSilver: 1,
      status: "HOSPITALIZED",
    });
  });
});
