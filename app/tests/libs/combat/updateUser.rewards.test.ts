import { afterEach, beforeEach, expect, it, vi } from "bun:test";
import { eq } from "drizzle-orm";
import { captureCombatCacheSnapshot } from "@/deltas/combat";
import type { BattleType } from "@/drizzle/constants";
import {
  ENERGY_QUEST_REWARDS,
  MAP_WAR_TORN_BATTLEGROUND_SECTOR,
} from "@/drizzle/constants";
import { battle, item, jutsu, userData, userItem, userJutsu } from "@/drizzle/schema";
import { updateUser } from "@/libs/combat/database";
import { calcBattleResult } from "@/libs/combat/settlement";
import type { BattleUserState, CompleteBattle } from "@/libs/combat/types";
import type { PusherClient } from "@/libs/pusher";
import * as quest from "@/libs/quest";
import * as time from "@/utils/time";
import {
  makeBattleUser,
  makeBattleUserItem,
  makeCompleteBattle,
  makeJutsu,
} from "../../setup/combat";
import {
  insertItems,
  insertJutsus,
  insertUserItems,
  insertUsers,
} from "../../setup/factories";
import { trackerQuest, trackerUser } from "../../setup/quest";
import {
  describeWithDatabase,
  getTestDatabase,
  recordQueries,
  resetTables,
} from "../../setup/testDatabase";
import { soloPveResult } from "./helpers/profileCache";

const pusher = { trigger: async () => {} } as unknown as PusherClient;

const standing = {
  rank: "JONIN",
  rankedLp: 100,
  rankedStreak: 0,
  rankedWins: 0,
  money: 1000,
  pvpStreak: 0,
} as const;

const scenario = (battleType: BattleType, player: Partial<BattleUserState> = {}) =>
  makeCompleteBattle({
    id: "rewards",
    battleType,
    rewardScaling: 1,
    usersState: [
      makeBattleUser("player", {
        direction: "left",
        ...standing,
        villageId: "red",
        isAi: false,
        isSummon: false,
        curHealth: 100,
        sector: 1,
        ...player,
      }),
      makeBattleUser("foe", {
        ...standing,
        villageId: "blue",
        direction: "right",
        isAi: true,
        isSummon: false,
        curHealth: 0,
        sector: 1,
        leftBattle: true,
      }),
    ],
  });

const settle = async (
  state: CompleteBattle,
  outcome: { didWin: number; outcome: "Won" | "Lost" } = { didWin: 1, outcome: "Won" },
) => {
  const result = { ...calcBattleResult(structuredClone(state), "player")!, ...outcome };
  const {
    statements,
    result: { updatedQuestIds },
  } = await recordQueries(async () =>
    updateUser(await getTestDatabase(), pusher, state, result, "player"),
  );
  return { result, statements, updatedQuestIds };
};

const carried = (battleItem: Parameters<typeof makeBattleUserItem>[0]) =>
  makeBattleUserItem({ itemId: "gear", ...battleItem });

const gearCatalog = (maxDurability = 100, itemType = "ARMOR") =>
  ({
    gear: { id: "gear", name: "Gear", itemType, maxDurability },
  }) as unknown as NonNullable<CompleteBattle["extraState"]["items"]>;

describeWithDatabase("combat player settlement rewards", () => {
  beforeEach(async () => {
    await resetTables(battle, userJutsu, jutsu, userItem, item, userData);
    await insertUsers([
      {
        userId: "player",
        username: "player",
        status: "BATTLE",
        battleId: "rewards",
        regeneration: 0,
      },
    ]);
  });

  afterEach(() => vi.restoreAllMocks());

  it.each([
    ["QUICK_PVP", "pvp_kills"],
    ["COMBAT", "pvp_kills"],
    ["ARENA", "arena_kills"],
    ["RANDOM_ENCOUNTER", "random_encounter_wins"],
    ["SPARRING", "spars_won"],
  ] as const)(
    "counts a %s win as %s only when the player won",
    async (battleType, task) => {
      const trackers = vi.spyOn(quest, "getNewTrackers");
      await settle(scenario(battleType));
      await settle(scenario(battleType), { didWin: 0, outcome: "Lost" });
      const [won, lost] = trackers.mock.calls.map(([, tasks]) => tasks);
      expect(won).toContainEqual({ task, increment: 1 });
      expect(lost?.some((entry) => entry.task === task)).toBe(false);
    },
  );

  it.each([
    ["mission", "Won", true],
    ["mission", "Lost", false],
    ["special", "Won", false],
    ["special", "Lost", false],
  ] as const)(
    "shows the source quest’s Energy guidance on a %s %s",
    async (type, outcome, offers) => {
      const state = scenario("QUEST");
      const objective = {
        id: "duel",
        task: "start_battle",
        opponentAIs: [{ ids: ["foe"], number: 1, quantity: 1 }],
        nextObjectiveId: "won",
        failObjectiveId: "lost",
      };
      const run = trackerQuest(
        "source",
        [
          objective,
          { id: "won", task: "win_quest" },
          { id: "lost", task: "fail_quest" },
        ],
        type,
        { consecutiveObjectives: true },
      );
      const owner = trackerUser(
        [run],
        [
          {
            id: run.id,
            startAt: new Date(),
            goals: [{ id: objective.id, done: false }],
          },
        ],
      );
      state.extraState.questBattleSource = {
        questId: run.id,
        objectiveId: objective.id,
      };
      state.extraState.userQuests = { player: owner.userQuests ?? [] };
      state.extraState.questData = { player: owner.questData ?? [] };
      const { result } = await settle(state, {
        outcome,
        didWin: Number(outcome === "Won"),
      });
      const lines = result.notifications.filter((n) => n.includes("Energy"));
      expect(lines).toEqual(
        offers
          ? [
              `When you complete this quest, claiming its rewards restores up to ${ENERGY_QUEST_REWARDS.mission} Energy.`,
            ]
          : [],
      );
    },
  );

  it.each([0, 10])(
    "leaves a closed failure with %i ryo in the results without hiding another quest's progress",
    async (money) => {
      const state = scenario("QUEST");
      const objective = {
        id: "duel",
        task: "defeat_opponents",
        opponentAIs: [{ ids: ["foe"], number: 1, quantity: 1 }],
        nextObjectiveId: "won",
        failObjectiveId: "lost",
      };
      const source = trackerQuest(
        "source",
        [
          objective,
          { id: "won", task: "win_quest" },
          {
            id: "lost",
            task: "fail_quest",
            description: "The beach stays closed.",
            reward_money: money,
          },
        ],
        "event",
        { consecutiveObjectives: true },
      );
      const practice = trackerQuest(
        "practice",
        [
          { ...objective, completionOutcome: "Any", failObjectiveId: undefined },
          { id: "won", task: "dialog" },
        ],
        "story",
        { consecutiveObjectives: true },
      );
      const quests = [source, practice];
      const owner = trackerUser(
        quests,
        quests.map(({ id }) => ({
          id,
          startAt: new Date(),
          goals: [{ id: objective.id, done: false }],
        })),
      );
      state.extraState.questBattleSource = {
        questId: source.id,
        objectiveId: objective.id,
      };
      state.extraState.userQuests = { player: owner.userQuests ?? [] };
      state.extraState.questData = { player: owner.questData ?? [] };
      const { result, updatedQuestIds } = await settle(state, {
        outcome: "Lost",
        didWin: 0,
      });
      expect(result.notifications).toContain("The beach stays closed.");
      expect(updatedQuestIds).toEqual(["practice"]);
    },
  );

  it("emits no win task for battle types without one", async () => {
    const trackers = vi.spyOn(quest, "getNewTrackers");
    await settle(scenario("RANKED_PVP"));
    const tasks = trackers.mock.calls[0]![1].map((entry) => entry.task);
    for (const task of [
      "pvp_kills",
      "arena_kills",
      "random_encounter_wins",
      "spars_won",
    ])
      expect(tasks).not.toContain(task);
  });

  it.each([
    {
      initial: 100,
      final: 0,
      message: "Gear has broken and cannot be used until repaired!",
    },
    {
      initial: 60,
      final: 24,
      message:
        "Gear durability is critically low at 24%! Repair it soon to prevent it from breaking!",
    },
    {
      initial: 60,
      final: 40,
      message: "Gear durability is now 40%. Consider repairing it soon!",
    },
    { initial: 60, final: 51, message: undefined },
    { initial: 25, final: 20, message: undefined },
    { initial: 0, final: 0, message: undefined },
  ])(
    "warns when durability falls from $initial to $final",
    async ({ initial, final, message }) => {
      const state = scenario("ARENA", {
        items: [carried({ id: "armor", equipped: "CHEST", durability: final })],
      });
      state.extraState.items = gearCatalog();
      state.extraState.initialDurability = { player: { armor: initial } };
      const { result } = await settle(state);
      const warnings = result.notifications.filter((text) => text.startsWith("Gear"));
      expect(warnings).toEqual(message ? [message] : []);
    },
  );

  it("ignores items without a recorded starting durability or a durability limit", async () => {
    const state = scenario("ARENA", {
      items: [carried({ id: "armor", equipped: "CHEST", durability: 0 })],
    });
    state.extraState.items = gearCatalog();
    state.extraState.initialDurability = { player: {} };
    expect((await settle(state)).result.notifications).toEqual([]);
    const limitless = scenario("ARENA", {
      items: [carried({ id: "armor", equipped: "CHEST", durability: 0 })],
    });
    limitless.extraState.items = gearCatalog(0);
    limitless.extraState.initialDurability = { player: { armor: 100 } };
    expect((await settle(limitless)).result.notifications).toEqual([]);
  });

  it("charges the war-torn death penalty to equipped durable gear before warning", async () => {
    const state = scenario("COMBAT", {
      sector: MAP_WAR_TORN_BATTLEGROUND_SECTOR,
      items: [
        carried({ id: "worn", equipped: "CHEST", durability: 70 }),
        carried({ id: "stored", equipped: "NONE", durability: 70 }),
        carried({ id: "nearly-gone", equipped: "LEGS", durability: 30 }),
      ],
    });
    state.extraState.items = gearCatalog();
    state.extraState.initialDurability = {
      player: { worn: 70, stored: 70, "nearly-gone": 30 },
    };
    const { result } = await settle(state, { didWin: 0, outcome: "Lost" });
    expect(state.usersState[0]!.items.map((entry) => entry.durability)).toEqual([
      20, 70, 0,
    ]);
    expect(result.notifications).toEqual(
      expect.arrayContaining([
        "Gear durability is critically low at 20%! Repair it soon to prevent it from breaking!",
        "Gear has broken and cannot be used until repaired!",
      ]),
    );
  });

  it.each([
    { curHealth: 100, durability: 70 },
    { curHealth: 0, durability: 20 },
  ])(
    "charges the war-torn penalty only for a fallen defender after losing an ally ($curHealth HP)",
    async ({ curHealth, durability }) => {
      const db = await getTestDatabase();
      await insertItems([{ id: "gear", name: "Gear" }]);
      await insertUserItems([
        { id: "worn", itemId: "gear", userId: "player", quantity: 1, durability: 80 },
      ]);
      const state = scenario("QUEST", {
        sector: MAP_WAR_TORN_BATTLEGROUND_SECTOR,
        curHealth,
        items: [carried({ id: "worn", equipped: "CHEST", durability: 70 })],
      });
      state.usersState[1]!.curHealth = 100;
      state.usersState[1]!.leftBattle = false;
      state.usersState.push(
        makeBattleUser("guide", { direction: "left", isAi: true, curHealth: 0 }),
      );
      state.extraState.protection = { allyIds: ["guide"], waves: 1 };
      state.extraState.items = gearCatalog();
      state.extraState.initialDurability = { player: { worn: 80 } };

      const result = calcBattleResult(state, "player")!;
      expect(result.outcome).toBe("Lost");
      await updateUser(db, pusher, state, result, "player");
      const worn = await db.query.userItem.findFirst({
        where: eq(userItem.id, "worn"),
      });
      expect(worn?.durability).toBe(durability);
      expect(result.notifications.some((text) => text.startsWith("Gear"))).toBe(
        curHealth === 0,
      );
    },
  );

  it.each([
    { didWin: 1, outcome: "Won" as const, sector: 1 },
    { didWin: 1, outcome: "Won" as const, sector: MAP_WAR_TORN_BATTLEGROUND_SECTOR },
    { didWin: 0, outcome: "Lost" as const, sector: 1 },
  ])(
    "keeps durability outside a war-torn defeat ($outcome, sector $sector)",
    async ({ sector, ...outcome }) => {
      const state = scenario("COMBAT", {
        sector,
        items: [carried({ id: "worn", equipped: "CHEST", durability: 70 })],
      });
      state.extraState.items = gearCatalog();
      await settle(state, outcome);
      expect(state.usersState[0]!.items[0]!.durability).toBe(70);
    },
  );

  it("spares consumables and limitless gear from the war-torn penalty", async () => {
    const consumable = scenario("COMBAT", {
      sector: MAP_WAR_TORN_BATTLEGROUND_SECTOR,
      items: [carried({ id: "worn", equipped: "CHEST", durability: 70 })],
    });
    consumable.extraState.items = gearCatalog(100, "CONSUMABLE");
    await settle(consumable, { didWin: 0, outcome: "Lost" });
    expect(consumable.usersState[0]!.items[0]!.durability).toBe(70);
    const limitless = scenario("COMBAT", {
      sector: MAP_WAR_TORN_BATTLEGROUND_SECTOR,
      items: [carried({ id: "worn", equipped: "CHEST", durability: 70 })],
    });
    limitless.extraState.items = gearCatalog(0);
    await settle(limitless, { didWin: 0, outcome: "Lost" });
    expect(limitless.usersState[0]!.items[0]!.durability).toBe(70);
  });

  it.each([
    { rankedStreak: 0, rankedWins: 0, bonus: 0 },
    { rankedStreak: 2, rankedWins: 0, bonus: 1 },
    { rankedStreak: 0, rankedWins: 5, bonus: 1 },
    { rankedStreak: 2, rankedWins: 5, bonus: 2 },
  ])(
    "grants ranked milestones at streak $rankedStreak and wins $rankedWins",
    async ({ rankedStreak, rankedWins, bonus }) => {
      const state = scenario("RANKED_PVP", { rankedStreak, rankedWins });
      const base = calcBattleResult(structuredClone(state), "player")!.seichiSilver;
      const { result } = await settle(state);
      expect(result.seichiSilver).toBe(base + bonus);
    },
  );

  it("shares the UTC allowance across ranked milestones, war-torn drops and Quick PvP", async () => {
    const db = await getTestDatabase();
    const day = time.getUtcDayKey();
    const initial = { dailyPvpSilver: 19, pvpSilverDay: day };
    await db
      .update(userData)
      .set({ ...initial, seichiSilver: 50 })
      .where(eq(userData.userId, "player"));
    const ranked = scenario("RANKED_PVP", {
      ...initial,
      rankedStreak: 2,
      rankedWins: 5,
    });
    expect((await settle(ranked)).result.seichiSilver).toBe(1);
    for (const type of ["COMBAT", "QUICK_PVP"] as const) {
      const stored = (await db.query.userData.findFirst())!;
      expect(stored).toMatchObject({ dailyPvpSilver: 20, seichiSilver: 51 });
      const state = scenario(type, {
        dailyPvpSilver: stored.dailyPvpSilver,
        pvpSilverDay: stored.pvpSilverDay,
        sector: MAP_WAR_TORN_BATTLEGROUND_SECTOR,
      });
      state.id = type;
      await db
        .update(userData)
        .set({ status: "BATTLE", battleId: state.id })
        .where(eq(userData.userId, "player"));
      vi.spyOn(Math, "random").mockReturnValue(0);
      expect(
        calcBattleResult(structuredClone(state), "player")!.seichiSilver,
      ).toBeGreaterThan(0);
      expect((await settle(state)).result.seichiSilver).toBe(0);
    }
    expect(await db.query.userData.findFirst()).toMatchObject({
      dailyPvpSilver: 20,
      seichiSilver: 51,
      battleId: null,
    });
  });

  it("grants no ranked milestone on a loss or outside ranked battles", async () => {
    const lost = scenario("RANKED_PVP", { rankedStreak: 2, rankedWins: 2 });
    const lostBase = calcBattleResult(structuredClone(lost), "player")!.seichiSilver;
    expect(
      (await settle(lost, { didWin: 0, outcome: "Lost" })).result.seichiSilver,
    ).toBe(lostBase);
    const unranked = scenario("COMBAT", { rankedStreak: 2, rankedWins: 2 });
    const unrankedBase = calcBattleResult(
      structuredClone(unranked),
      "player",
    )!.seichiSilver;
    expect((await settle(unranked)).result.seichiSilver).toBe(unrankedBase);
  });

  it("groups jutsu experience once per progression cap and skips unknown jutsu", async () => {
    await insertJutsus([
      { id: "plain" },
      { id: "plain-2" },
      { id: "elite", requiredRank: "ELITE JONIN" },
    ]);
    const database = await getTestDatabase();
    await database.insert(userJutsu).values(
      ["plain", "plain-2", "elite"].map((jutsuId) => ({
        id: `owned-${jutsuId}`,
        userId: "player",
        jutsuId,
        level: 1,
        experience: 0,
      })),
    );
    const state = scenario("COMBAT", {
      usedActions: [
        { id: "plain", type: "jutsu" },
        { id: "plain", type: "jutsu" },
        { id: "plain-2", type: "jutsu" },
        { id: "elite", type: "jutsu" },
        { id: "unknown", type: "jutsu" },
        { id: "gear", type: "item" },
      ],
    });
    state.extraState.jutsus = {
      plain: { id: "plain", requiredRank: "GENIN" },
      "plain-2": { id: "plain-2", requiredRank: "GENIN" },
      elite: { id: "elite", requiredRank: "ELITE JONIN" },
    } as unknown as CompleteBattle["extraState"]["jutsus"];
    const { statements } = await settle(state);
    expect(
      statements.filter((statement) => /update\s+`?UserJutsu/i.test(statement)),
    ).toHaveLength(2);
    const saved = await database.query.userJutsu.findMany({
      where: eq(userJutsu.userId, "player"),
    });
    expect(saved.map((row) => row.experience > 0)).toEqual([true, true, true]);
  });

  it.each([false, true])(
    "awards distinct owned raid jutsu at live progression thresholds (boosted=%s)",
    async (boosted) => {
      const database = await getTestDatabase();
      const definitions = await insertJutsus([
        { id: "plain" },
        { id: "progress" },
        { id: "capped" },
        { id: "unused" },
        { id: "unknown" },
        { id: "unowned" },
        { id: "elite", requiredRank: "ELITE JONIN" },
        { id: "advanced", requiredRank: "ELITE JONIN" },
        { id: "elite-capped", requiredRank: "ELITE JONIN" },
      ]);
      const rows = [
        { jutsuId: "plain", level: 24, experience: 990 },
        { jutsuId: "progress", level: 1, experience: 0 },
        { jutsuId: "capped", level: 25, experience: 7 },
        { jutsuId: "elite", level: 24, experience: 4990 },
        { jutsuId: "advanced", level: 25, experience: 9990 },
        { jutsuId: "elite-capped", level: 30, experience: 8 },
        { jutsuId: "unused", level: 1, experience: 9 },
        { jutsuId: "unknown", level: 1, experience: 10 },
      ];
      await database
        .insert(userJutsu)
        .values(rows.map((row) => ({ ...row, id: row.jutsuId, userId: "player" })));
      const state = scenario("RAID", {
        pvpBoostPercent: boosted ? 15 : 0,
        usedActions: [
          ...rows
            .filter((row) => row.jutsuId !== "unused")
            .map(({ jutsuId }) => ({ id: jutsuId, type: "jutsu" as const })),
          { id: "plain", type: "jutsu" },
          { id: "unowned", type: "jutsu" },
        ],
      });
      state.rewardScaling = 0;
      state.extraState.jutsus = Object.fromEntries(
        definitions.filter((j) => j.id !== "unknown").map((j) => [j.id, makeJutsu(j)]),
      );
      if (boosted)
        state.extraState.settings = [
          {
            id: "boost",
            name: "jutsuExpMultiplier",
            value: 1.53,
            time: new Date(Date.now() + 60000),
          },
        ];
      await settle(state);
      const saved = await database.query.userJutsu.findMany();
      for (const id of ["plain", "elite", "advanced"])
        expect(saved.find((row) => row.jutsuId === id)).toMatchObject({
          level: id === "advanced" ? 26 : 25,
          experience: 0,
        });
      for (const row of rows.filter((row) =>
        ["capped", "elite-capped", "unused", "unknown"].includes(row.jutsuId),
      ))
        expect(saved.find((entry) => entry.jutsuId === row.jutsuId)).toMatchObject(row);
      expect(saved.find((row) => row.jutsuId === "progress")?.experience).toBe(
        boosted ? 27 : 16,
      );
    },
  );

  it("groups equipped item experience by level curve and credits the source row", async () => {
    await insertItems([
      { id: "default-curve", name: "Default" },
      { id: "fast-curve", name: "Fast", xpToLevel: 10 },
    ]);
    await insertUserItems(
      [
        ["sword", "default-curve"],
        ["shield", "default-curve"],
        ["ring", "fast-curve"],
        ["source", "fast-curve"],
        ["unequipped", "default-curve"],
        ["spent", "default-curve"],
      ].map(([id, itemId]) => ({
        id: id!,
        itemId: itemId!,
        userId: "player",
        quantity: 1,
        durability: 100,
      })),
    );
    const state = scenario("COMBAT", {
      items: [
        makeBattleUserItem({
          id: "sword",
          itemId: "default-curve",
          equipped: "HAND_1",
        }),
        makeBattleUserItem({
          id: "shield",
          itemId: "default-curve",
          equipped: "HAND_2",
        }),
        makeBattleUserItem({ id: "ring", itemId: "fast-curve", equipped: "ITEM_1" }),
        makeBattleUserItem({
          id: "forced",
          itemId: "fast-curve",
          equipped: "ITEM_2",
          progressionRowId: "source",
        }),
        makeBattleUserItem({
          id: "unequipped",
          itemId: "default-curve",
          equipped: "NONE",
        }),
        makeBattleUserItem({
          id: "spent",
          itemId: "default-curve",
          equipped: "ITEM_3",
          quantity: 0,
        }),
      ],
    });
    state.extraState.items = {
      "default-curve": { id: "default-curve", itemType: "WEAPON" },
      "fast-curve": { id: "fast-curve", itemType: "WEAPON", xpToLevel: 10 },
    } as unknown as CompleteBattle["extraState"]["items"];
    const before = await (await getTestDatabase()).query.userItem.findMany();
    const { statements } = await settle(state);
    const after = await (await getTestDatabase()).query.userItem.findMany();
    const gained = (id: string) => {
      const row = (rows: typeof before) => rows.find((entry) => entry.id === id);
      return (
        row(after)!.experience + 10 * row(after)!.level >
        row(before)!.experience + 10 * row(before)!.level
      );
    };
    expect(
      statements.filter((statement) =>
        /^update `UserItem` .*experience/is.test(statement),
      ).length,
    ).toBeGreaterThanOrEqual(2);
    expect(["sword", "shield", "ring", "source"].map(gained)).toEqual([
      true,
      true,
      true,
      true,
    ]);
    expect(gained("unequipped")).toBe(false);
  });

  it("keeps an isolated pyramid fighter in the run at one health", async () => {
    const database = await getTestDatabase();
    const original = (await database.query.userData.findFirst({
      where: eq(userData.userId, "player"),
      with: { items: { with: { item: true } } },
    }))!;
    const state = makeCompleteBattle({
      id: "rewards",
      battleType: "ARENA",
      rewardScaling: 1,
      usersState: [
        makeBattleUser("player", {
          direction: "left",
          rank: "NONE",
          isAi: false,
          isSummon: false,
          curHealth: 0,
          sector: 1,
          items: [],
        }),
        makeBattleUser("foe", {
          direction: "right",
          isAi: true,
          curHealth: 0,
          sector: 1,
          leftBattle: true,
        }),
      ],
      extraState: {
        profileCacheSnapshots: { player: captureCombatCacheSnapshot(original) },
        energyCapacity: { player: 100 },
        energyRegeneration: { player: 0 },
        userQuests: {
          player: [
            {
              questId: "pyramid",
              isolated: true,
              endAt: null,
              completed: 0,
              quest: {
                id: "pyramid",
                questType: "battlepyramid",
                content: { objectives: [] },
              },
            },
          ],
        } as unknown as CompleteBattle["extraState"]["userQuests"],
      },
    });
    const result = soloPveResult(state, "player");
    result.curHealth = 0;
    await updateUser(database, pusher, state, result, "player");
    expect(result.curHealth).toBe(1);
    expect(result.profileUpdate?.userPatch.status).toBe("BATTLE");
  });

  it("releases an ordinary fighter to the awake status in the profile patch", async () => {
    const database = await getTestDatabase();
    const original = (await database.query.userData.findFirst({
      where: eq(userData.userId, "player"),
      with: { items: { with: { item: true } } },
    }))!;
    const state = makeCompleteBattle({
      id: "rewards",
      battleType: "ARENA",
      rewardScaling: 1,
      usersState: [
        makeBattleUser("player", {
          immunityUntil: original.immunityUntil,
          direction: "left",
          rank: "NONE",
          isAi: false,
          isSummon: false,
          curHealth: 100,
          sector: 1,
          items: [],
        }),
        makeBattleUser("foe", {
          direction: "right",
          isAi: true,
          curHealth: 0,
          sector: 1,
          leftBattle: true,
        }),
      ],
      extraState: {
        profileCacheSnapshots: { player: captureCombatCacheSnapshot(original) },
        energyCapacity: { player: 100 },
        energyRegeneration: { player: 0 },
      },
    });
    const result = soloPveResult(state, "player");
    await updateUser(database, pusher, state, result, "player");
    expect(result.profileUpdate?.userPatch.status).toBe("AWAKE");
  });
});

describeWithDatabase("resource silo combat settlement", () => {
  beforeEach(async () => {
    await resetTables(battle, userJutsu, jutsu, userItem, item, userData);
    await insertUsers([
      {
        userId: "player",
        username: "player",
        status: "BATTLE",
        battleId: "rewards",
        regeneration: 0,
      },
    ]);
  });
  afterEach(() => vi.restoreAllMocks());

  it("credits the battle's window once within the existing write phase", async () => {
    const active = {
      active: true,
      id: "2026-11-13T12:00:00.000Z",
      start: new Date(),
      end: new Date(),
      next: new Date(),
    };
    vi.spyOn(time, "getResourceSiloWindow").mockReturnValue(active);
    const state = scenario("COMBAT", { sector: 335 });
    state.usersState[1]!.isAi = false;
    state.extraState.resourceSiloWindowId = active.id;
    const first = await settle(state);
    expect(
      first.statements.filter((statement) => /^select\b/i.test(statement)),
    ).toHaveLength(0);
    const db = await getTestDatabase();
    expect(
      (await db.query.userData.findFirst({ where: eq(userData.userId, "player") }))
        ?.resourceSiloProgress,
    ).toEqual({ windowId: active.id, points: 10, claimed: false });
    await settle(state);
    expect(
      (await db.query.userData.findFirst({ where: eq(userData.userId, "player") }))
        ?.resourceSiloProgress?.points,
    ).toBe(10);
  });

  it("preserves the War-Torn death choice at the village hospital", async () => {
    const state = scenario("COMBAT", { sector: 335, curHealth: 0, allyVillage: true });
    state.usersState[1]!.isAi = false;
    state.usersState[1]!.curHealth = 100;
    state.extraState.villages = { red: { id: "red", sector: 77 } } as never;
    await settle(state, { didWin: 0, outcome: "Lost" });
    const db = await getTestDatabase();
    const saved = await db.query.userData.findFirst({
      where: eq(userData.userId, "player"),
    });
    expect(saved?.warTornRespawn).toBe(true);
    expect(saved?.status).toBe("HOSPITALIZED");
    expect(saved?.sector).toBe(77);
  });
});
