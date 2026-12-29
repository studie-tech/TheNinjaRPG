import { afterEach, beforeEach, describe, expect, it, vi } from "bun:test";
import { eq } from "drizzle-orm";
import { Grid, rectangle } from "honeycomb-grid";
import { BALANCE_MIN_ROUNDS, BattleTypes } from "@/drizzle/constants";
import {
  aiProfile,
  battle,
  battleAction,
  battleHistory,
  dataBattleAction,
  jutsu,
  logBattleLengths,
  quest,
  questHistory,
  userData,
  userJutsu,
} from "@/drizzle/schema";
import { getTargetUser } from "@/libs/combat/actions";
import { COMBAT_SECONDS } from "@/libs/combat/constants";
import { saveUsage, updateBattle, updateUser } from "@/libs/combat/database";
import {
  advanceEncounterWave,
  captureEncounterSummonTemplates,
} from "@/libs/combat/encounters";
import { maskBattle } from "@/libs/combat/masking";
import { getBattleSpawnLocations, supportsNpcAllies } from "@/libs/combat/participants";
import { calcBattleResult } from "@/libs/combat/settlement";
import { alignBattle } from "@/libs/combat/turn";
import type { BattleUserState } from "@/libs/combat/types";
import { getDistanceToClosestEnemy } from "@/libs/combat/util";
import { TerrainHex } from "@/libs/hexgrid";
import { Pusher, type PusherClient } from "@/libs/pusher";
import { combatRouter, initiateBattle } from "@/server/api/routers/combat";
import { dataRouter } from "@/server/api/routers/data";
import { questsRouter } from "@/server/api/routers/quests";
import { AiRule } from "@/validators/ai";
import {
  type AllObjectivesType,
  DefeatOpponents,
  InstantStartBattleObjective,
  ObjectiveTracker,
  ProtectAllyObjective,
} from "@/validators/objectives";
import { storedBattle } from "../../setup/battles";
import {
  makeBattleUser,
  makeCompleteBattle,
  makeDamageEffect,
  makeEffect,
  makeTag,
} from "../../setup/combat";
import {
  insertDefaultAiProfile,
  insertJutsus,
  insertQuestHistory,
  insertQuests,
  insertUsers,
} from "../../setup/factories";
import { stubRateLimitTransport } from "../../setup/rateLimit";
import {
  callerFor,
  describeWithDatabase,
  getTestDatabase,
  resetTables,
} from "../../setup/testDatabase";

/** An ally from another village and a same-village enemy expose incorrect allegiance rules. */
const scenario = (battleType: "QUEST" | "OVERWORLD", enemyHealth = 100) =>
  makeCompleteBattle({
    battleType,
    rewardScaling: 1,
    usersState: [
      makeBattleUser("hero", {
        direction: "left",
        villageId: "home",
        longitude: 3,
        latitude: 1,
      }),
      makeBattleUser("guide", {
        direction: "left",
        isAi: true,
        villageId: "elsewhere",
        longitude: 3,
        latitude: 2,
      }),
      makeBattleUser("enemy", {
        direction: "right",
        isAi: true,
        villageId: "home",
        longitude: 8,
        latitude: 1,
        curHealth: enemyHealth,
      }),
    ],
  });

describe("quest ally teams", () => {
  it("copies only the first AI in initiative order and its effects for a shared summon source", () => {
    const users = [4, 9, 9].map((initiative, index) =>
      makeBattleUser(`guide-${index}`, {
        isAi: true,
        controllerId: "guide",
        initiative,
      }),
    );
    const effects = users.map(({ userId }, index) =>
      makeEffect(
        "stun",
        { rounds: index + 1 },
        { id: userId, creatorId: userId, targetId: userId },
      ),
    );
    captureEncounterSummonTemplates(users, effects);
    expect(users).toHaveLength(4);
    const template = users[3]!;
    expect(template).toMatchObject({ isSummonTemplate: true, username: "guide-1" });
    expect(effects).toHaveLength(4);
    expect(effects[3]).toMatchObject({
      rounds: 2,
      creatorId: template.userId,
      targetId: template.userId,
    });
  });

  it("requires complete rounds and surviving allies, even on a simultaneous clear", () => {
    for (const casualty of ["guide", "hero", "none"]) {
      const battle = scenario("QUEST");
      battle.extraState.protection = {
        allyIds: ["guide"],
        waves: 1,
        survivalRounds: 2,
      };
      battle.round = 2;
      expect(calcBattleResult(battle, "hero", [])).toBeNull();
      battle.extraState.protection.deadlineReached = true;
      if (casualty !== "none") {
        battle.usersState.find((u) => u.userId === casualty)!.curHealth = 0;
        battle.usersState[2]!.curHealth = 0;
      }
      expect(calcBattleResult(battle, "hero", [])?.outcome).toBe(
        casualty === "none" ? "Won" : "Lost",
      );
    }
  });
  it.each([
    ["survival", 1, 0],
    ["survival", 1, 2],
    ["survival", 2, 0],
    ["defeat all", 1, 0],
    ["defeat all", 1, 2],
    ["defeat all", 2, 0],
  ] as const)(
    "%s gives reinforcements a turn in arrival round %i with initiative %i",
    (mode, arrivalRound, initiative) => {
      const battle = scenario("QUEST", 0);
      const hero = battle.usersState[0]!;
      const guide = battle.usersState[1]!;
      const arrival = makeBattleUser("reinforcement", {
        direction: "right",
        isAi: true,
        initiative,
      });
      const atBoundary = arrivalRound === 2;
      Object.assign(hero, { initiative: 3, round: atBoundary ? 1 : 0 });
      Object.assign(guide, { initiative: 1, round: 0 });
      Object.assign(battle, {
        width: 12,
        height: 10,
        activeUserId: atBoundary ? "guide" : "hero",
      });
      battle.extraState.protection = {
        allyIds: ["guide"],
        waves: 2,
        survivalRounds: mode === "survival" ? arrivalRound : undefined,
      };
      battle.extraState.encounter = {
        wave: 1,
        waveStartedRound: 0,
        pendingWaves: [{ users: [arrival], effects: [], delayRounds: 0 }],
      };
      const endTurn = (actor: BattleUserState) => {
        expect(battle.activeUserId).toBe(actor.userId);
        actor.actionPoints = 0;
        alignBattle(battle, [], "hero");
      };

      // The hero clears wave one mid-round or the guide clears it on the last turn.
      endTurn(atBoundary ? guide : hero);
      expect(battle.round).toBe(arrivalRound);
      expect(advanceEncounterWave(battle)).toBe(true);
      if (atBoundary) endTurn(hero);
      endTurn(guide);
      expect(calcBattleResult(battle, "hero", [])).toBeNull();
      expect(battle.round).toBe(arrivalRound);
      endTurn(arrival);
      expect(calcBattleResult(battle, "hero", [])?.outcome).toBe(
        mode === "survival" ? "Won" : undefined,
      );
    },
  );

  it("ends a protection attempt on ally loss with the hero still alive", () => {
    const battle = scenario("QUEST");
    battle.extraState.protection = { allyIds: ["guide"], waves: 1 };
    battle.usersState[1]!.curHealth = 0;
    expect(calcBattleResult(battle, "hero", [])?.outcome).toBe("Lost");
  });

  it.each([
    ["ordinary", "Draw"],
    ["protection", "Lost"],
  ] as const)("settles a full wipe during %s combat as %s", (mode, outcome) => {
    const battle = scenario("QUEST");
    if (mode === "protection") {
      battle.extraState.protection = { allyIds: ["guide"], waves: 1 };
    }
    for (const user of battle.usersState) user.curHealth = 0;
    expect(calcBattleResult(battle, "hero", [])?.outcome).toBe(outcome);
  });

  it("limits authored NPC allies to quest objectives and overworld fights", () => {
    expect(BattleTypes.filter(supportsNpcAllies)).toEqual(["QUEST", "OVERWORLD"]);
  });
  for (const type of ["QUEST", "OVERWORLD"] as const) {
    it(`${type} continues until enemies fall, ignoring ally village`, () => {
      expect(calcBattleResult(scenario(type), "hero", [])).toBeNull();
      expect(calcBattleResult(scenario(type, 0), "hero", [])?.didWin).toBe(1);
    });
    it(`${type} measures distance to enemies rather than nearby allies`, () => {
      expect(getDistanceToClosestEnemy(scenario(type), "hero")).toBeGreaterThan(1);
    });
  }
  it("allows ALLY actions on a different-village NPC but not a same-village enemy", () => {
    const { usersState } = scenario("QUEST");
    const guide = usersState[1];
    const enemy = usersState[2];
    const grid = new Grid(TerrainHex, rectangle({ width: 12, height: 10 }));
    if (!guide || !enemy) throw new Error("Expected NPC fixtures");
    guide.hex = grid.getHex({ col: guide.longitude, row: guide.latitude });
    enemy.hex = grid.getHex({ col: enemy.longitude, row: enemy.latitude });
    if (!guide.hex || !enemy.hex) throw new Error("Expected fixture hexes");
    expect(getTargetUser(usersState, "ALLY", guide.hex, "hero")?.userId).toBe("guide");
    expect(getTargetUser(usersState, "ALLY", enemy.hex, "hero")).toBeUndefined();
  });
  it("enumerates finite distinct spawn cells even on small fields", () => {
    for (const direction of ["left", "right"] as const) {
      const locations = getBattleSpawnLocations(9, 8, direction);
      expect(locations.length).toBeGreaterThan(0);
      expect(new Set(locations.map((l) => `${l.x},${l.y}`)).size).toBe(
        locations.length,
      );
      expect(locations.every((l) => (direction === "left" ? l.x <= 4 : l.x > 4))).toBe(
        true,
      );
    }
  });
});

describeWithDatabase("NPC ally battle initiation", () => {
  beforeEach(async () => {
    await resetTables(
      battle,
      battleHistory,
      battleAction,
      userData,
      aiProfile,
      jutsu,
      userJutsu,
      quest,
      questHistory,
      dataBattleAction,
      logBattleLengths,
    );
    vi.spyOn(Pusher.prototype, "trigger").mockResolvedValue(undefined);
    // Keep the statistics middleware active without contacting external Redis.
    stubRateLimitTransport({ answerOtherRequests: true });
    await insertDefaultAiProfile({ userId: "template" });
    await insertUsers([
      {
        userId: "hero",
        username: "hero",
        status: "AWAKE",
        level: 50,
        experience: 20000000,
        rank: "JONIN",
      },
      {
        userId: "template",
        username: "template",
        isAi: true,
        level: 10,
        rank: "GENIN",
      },
      {
        userId: "friendly",
        username: "friendly",
        isAi: true,
        level: 10,
        rank: "GENIN",
      },
      { userId: "other-player", username: "other-player", status: "AWAKE" },
    ]);
  });
  afterEach(() => vi.restoreAllMocks());

  for (const type of ["QUEST", "OVERWORLD"] as const) {
    it(`${type} records enemy levels with no ally and either ally ordering`, async () => {
      const client = await getTestDatabase();
      for (const order of ["no-ally", "hero-first", "ally-first"] as const) {
        const snapshot = scenario(type, 0);
        snapshot.version = 1;
        for (const user of snapshot.usersState) {
          user.level = user.userId === "hero" ? 50 : user.userId === "guide" ? 10 : 40;
        }
        if (order === "no-ally")
          snapshot.usersState = snapshot.usersState.filter((u) => u.userId !== "guide");
        if (order === "ally-first")
          snapshot.usersState = [
            snapshot.usersState[1]!,
            snapshot.usersState[0]!,
            snapshot.usersState[2]!,
          ];
        await client.insert(battle).values(snapshot);
        const result = calcBattleResult(snapshot, "hero", []);
        expect(result?.didWin).toBe(1);
        const claim = await updateBattle(
          client,
          result,
          "hero",
          snapshot,
          snapshot.version,
        );
        expect(claim).not.toBeNull();
        await claim?.finishBattle();
      }
      const rows = await client.query.logBattleLengths.findMany();
      expect(rows).toHaveLength(1);
      expect(rows[0]).toMatchObject({
        battleType: type,
        winnerLevel: 50,
        loserLevel: 40,
        count: 3,
      });
      const caller = await callerFor(dataRouter, "hero");
      const statistics = await caller.getBattleLengthStatistics({
        battleTypes: [type],
        minLoserLevel: 40,
        maxLoserLevel: 40,
      });
      expect(statistics[0]?.count).toBe(3);
      expect(
        await caller.getBattleLengthStatistics({
          battleTypes: [type],
          minLoserLevel: 10,
          maxLoserLevel: 10,
        }),
      ).toEqual([]);
    });
  }

  it("clones the same template onto both teams, preloads AI profiles and excludes allies from reward scaling", async () => {
    const client = await getTestDatabase();
    const result = await initiateBattle(
      {
        client,
        userIds: ["hero"],
        allyAiIds: ["template", "template"],
        targetIds: ["template"],
      },
      "QUEST",
    );
    expect(result.success).toBe(true);
    const saved = await storedBattle(client);
    if (!saved) throw new Error("Expected battle");
    const allies = saved.usersState.filter((u) => u.isAi && u.direction === "left");
    const enemies = saved.usersState.filter((u) => u.direction === "right");
    expect(allies).toHaveLength(2);
    expect(enemies).toHaveLength(1);
    expect(new Set(saved.usersState.map((u) => u.userId)).size).toBe(4);
    expect(allies.every((u) => u.longitude <= Math.floor(saved.width / 2))).toBe(true);
    expect(enemies.every((u) => u.longitude > Math.floor(saved.width / 2))).toBe(true);
    expect(saved.extraState.aiProfiles.Default).toBeDefined();
    expect(saved.rewardScaling).toBe(1);
    expect(await client.query.battleHistory.findMany()).toHaveLength(1);
    const npc = await client.query.userData.findFirst({
      where: (u, { eq }) => eq(u.userId, "template"),
    });
    expect(npc?.battleId).toBeNull();
  });

  it("preloads every wave with allies, masks future enemies and settles only the final clear", async () => {
    const client = await getTestDatabase();
    const result = await initiateBattle(
      {
        client,
        userIds: ["hero"],
        allyAiIds: ["template", "friendly", "friendly"],
        targetIds: ["template", "template", "template"],
        questBattleSource: { questId: "quest", objectiveId: "protect" },
        protection: {
          waves: [
            { aiIds: ["template"], delayRounds: 0 },
            { aiIds: ["template", "template"], delayRounds: 0 },
          ],
        },
      },
      "QUEST",
    );
    expect(result.success).toBe(true);
    const saved = await storedBattle(client);
    if (!saved) throw new Error("Missing protection battle");
    expect(saved.usersState).toHaveLength(5);
    expect(saved.extraState.encounter?.pendingWaves[0]?.users).toHaveLength(2);
    const publicBattle = maskBattle(saved, "hero");
    expect(publicBattle.extraState.encounter).toEqual({ wave: 1 });
    const ids = publicBattle.extraState.protection!.allyIds;
    expect(new Set(ids).size).toBe(3);
    expect(
      publicBattle.usersState
        .filter((u) => u.direction === "left" && u.isAi)
        .every((u) => ids.includes(u.userId)),
    ).toBe(true);
    const foes = () =>
      saved.usersState.filter((u) => !u.isSummon && u.direction === "right");
    expect(foes()).toHaveLength(1);
    foes()[0]!.curHealth = 0;
    expect(calcBattleResult(saved, "hero", [])).toBeNull();
    expect(advanceEncounterWave(saved)).toBe(true);
    expect(foes()).toHaveLength(3);
    for (const u of foes()) u.curHealth = 0;
    expect(calcBattleResult(saved, "hero", [])?.outcome).toBe("Won");
  });

  const startDefense = async (survivalRounds: number, targetIds = ["template"]) => {
    const client = await getTestDatabase();
    await initiateBattle(
      {
        client,
        userIds: ["hero"],
        allyAiIds: ["friendly"],
        targetIds,
        questBattleSource: { questId: "quest", objectiveId: "protect" },
        protection: {
          waves: targetIds.map((id) => ({ aiIds: [id], delayRounds: 0 })),
          survivalRounds,
        },
      },
      "QUEST",
    );
    const saved = (await storedBattle(client))!;
    const hero = saved.usersState.find((u) => u.userId === "hero")!;
    const guide = saved.usersState.find((u) => u.direction === "left" && u.isAi)!;
    const enemy = saved.usersState.find((u) => u.direction === "right")!;
    return { client, saved, hero, guide, enemy };
  };

  it("stores only the three fighters for a single wave without matching summons", async () => {
    await insertJutsus([
      {
        id: "unrelated",
        injectableInBattle: true,
        effects: [makeTag("summon", { aiId: "absent" })],
        target: "EMPTY_GROUND",
      },
    ]);
    const { saved } = await startDefense(1);
    expect(saved.usersState).toHaveLength(3);
    expect(saved.extraState.protection?.waves).toBe(1);
  });

  const equipSummon = async (userId: string, aiId: string, injected: boolean) => {
    const client = await getTestDatabase();
    const callId = `call-${userId}`;
    const grantId = `grant-${userId}`;
    await insertJutsus([
      {
        id: callId,
        injectableInBattle: injected,
        effects: [makeTag("summon", { aiId })],
        target: "EMPTY_GROUND",
        range: 3,
      },
      {
        id: grantId,
        effects: [makeTag("injectjutsus", { jutsuIds: [callId] })],
      },
    ]);
    await client.insert(userJutsu).values({
      id: `owned-${userId}`,
      userId,
      jutsuId: injected ? grantId : callId,
      equipped: true,
    });
  };

  const templateIds = (users: BattleUserState[]): readonly string[] =>
    users
      .filter((u) => u.isSummonTemplate)
      .map((u) => u.controllerId)
      .sort();

  it.each(["equipped", "injected"])(
    "retains only the referenced ally for a single wave's %s summon",
    async (source) => {
      await equipSummon("friendly", "friendly", source === "injected");
      const { saved } = await startDefense(1);
      expect(templateIds(saved.usersState)).toEqual(["friendly"]);
    },
  );

  for (const [source, target, opening, pending] of [
    ["equipped", "friendly", ["friendly"], ["friendly"]],
    ["injected", "later", [], ["later"]],
    ["nested", "parent", ["friendly"], ["friendly", "parent"]],
  ] as const) {
    it(`keeps only referenced templates across waves for a later fighter's ${source} summon`, async () => {
      await insertUsers([
        { userId: "later", username: "later", isAi: true, level: 10, rank: "GENIN" },
        { userId: "parent", username: "parent", isAi: true, level: 10, rank: "GENIN" },
      ]);
      await equipSummon("later", target, source === "injected");
      if (source === "nested") await equipSummon("parent", "friendly", false);
      const { saved } = await startDefense(3, ["template", "later"]);
      const next = saved.extraState.encounter!.pendingWaves[0]!;
      expect(templateIds(saved.usersState)).toEqual(opening);
      expect(templateIds(next.users)).toEqual(pending);
    });
  }

  it("rejects spectator requests to run the guide's AI turn", async () => {
    const { client, saved, guide } = await startDefense(1);
    await client
      .update(battle)
      .set({ activeUserId: guide.userId, roundStartAt: new Date() })
      .where(eq(battle.id, saved.id));
    const spectator = await callerFor(combatRouter, "other-player");
    expect(await spectator.performAction({ battleId: saved.id })).toEqual({
      updateClient: false,
      notification: "You are not in this battle",
    });
    expect((await storedBattle(client))?.version).toBe(saved.version);
  });

  it("keeps an idle defender recognizable across polls before timeout", async () => {
    const { client, saved, hero } = await startDefense(2);
    const start = new Date(Date.now() - 1_000);
    await client
      .update(battle)
      .set({ activeUserId: hero.userId, roundStartAt: start, updatedAt: start })
      .where(eq(battle.id, saved.id));
    const defender = await callerFor(combatRouter, "hero");
    const response = await defender.getBattle({ battleId: saved.id });
    expect(response.battle?.version).toBe(saved.version);
    expect(response.battle?.updatedAt).toEqual(start);
  });

  it("preserves the final timeout for the defender when a spectator polls first", async () => {
    const { client, saved, hero, guide, enemy } = await startDefense(1);
    // The hero is the last one to act and lets the turn run out.
    Object.assign(hero, { round: 0, actionPoints: 100, isAutoCombat: false });
    Object.assign(enemy, { round: 1, actionPoints: 0 });
    Object.assign(guide, { round: 1, actionPoints: 0 });
    const expired = new Date(Date.now() - (COMBAT_SECONDS + 1) * 1000);
    await client
      .update(battle)
      .set({
        round: 1,
        activeUserId: hero.userId,
        roundStartAt: expired,
        updatedAt: expired,
        usersState: [hero, enemy, guide],
      })
      .where(eq(battle.id, saved.id));
    const input = { battleId: saved.id };
    const spectator = await callerFor(combatRouter, "other-player");
    const observed = await spectator.getBattle(input);
    const stored = await storedBattle(client);
    const defender = await callerFor(combatRouter, "hero");
    const response = await defender.getBattle(input);
    expect(response.result?.outcome).toBe("Won");
    expect(response.battle?.round).toBe(1);
    expect(observed.result).toBeNull();
    expect(observed.battle).toEqual(maskBattle(stored!, "other-player"));
    expect(stored?.activeUserId).toBe(hero.userId);
    expect(stored?.version).toBe(saved.version);
  });

  it.each([
    ["wait", 1, 2, "Lost"],
    ["wait", 2, 2, "Won"],
    ["stun in batch", 1, 2, "Lost"],
    ["stun in batch", 2, 2, "Won"],
    ["stun before enemy", 1, 2, "Lost"],
    ["stun before enemy", 2, 2, "Won"],
    ["poll before enemy", 1, 2, "Lost"],
    ["stun on poll", 1, 2, "Lost"],
    ["stun on poll", 2, 2, "Won"],
    ["toggle before poll", 1, 2, "Lost"],
    ["stun in batch", 1, 3, "Lost"],
    ["stun in batch", 2, 3, undefined],
    ["stun on poll", 1, 3, "Lost"],
    ["stun on poll", 2, 3, undefined],
  ] as const)(
    "settles defense turns before another attack (%s, damage cast round %i, deadline %i)",
    async (mode, createdRound, deadline, outcome) => {
      const idle =
        mode === "stun on poll" ||
        mode === "poll before enemy" ||
        mode === "toggle before poll";
      const enemyPending = mode === "stun before enemy" || mode === "poll before enemy";
      const { client, saved, hero, guide, enemy } = await startDefense(deadline);
      Object.assign(enemy, { round: 2, actionPoints: 0, longitude: 2, latitude: 0 });
      Object.assign(hero, { round: 1, isAutoCombat: false, longitude: 0, latitude: 0 });
      Object.assign(guide, { round: 1, longitude: 1, latitude: 0 });
      if (enemyPending)
        Object.assign(enemy, { round: 1, actionPoints: 100, longitude: 8 });
      if (enemyPending || deadline === 3) {
        for (const profile of Object.values(saved.extraState.aiProfiles)) {
          profile.rules = [
            AiRule.parse({ conditions: [], action: { type: "end_turn" } }),
          ];
          profile.includeDefaultRules = false;
        }
      }
      const targetActor = mode === "wait" ? hero : guide;
      targetActor.curHealth = 1;
      if (mode === "wait") guide.round = 2;
      if (idle) hero.round = 2;
      const target = {
        creatorId: enemy.userId,
        targetId: targetActor.userId,
        targetType: "user" as const,
        isNew: false,
        castThisRound: false,
      };
      const usersEffects = [
        // A one-round delayed hit is due on the target's turn after the cast.
        makeDamageEffect({
          ...target,
          rounds: 1,
          calculation: "static",
          fromType: "jutsu",
          createdRound,
          castThisRound: createdRound === 2,
          timeTracker: { [targetActor.userId]: createdRound },
        }),
      ];
      if (mode !== "wait")
        usersEffects.push(makeEffect("stun", { rounds: 2, apReduction: 100 }, target));
      const now = new Date();
      await client
        .update(battle)
        .set({
          round: 2,
          activeUserId: idle ? guide.userId : hero.userId,
          roundStartAt: now,
          updatedAt: now,
          createdAt: new Date(Date.now() - 60_000),
          usersState: enemyPending ? [hero, guide, enemy] : [enemy, hero, guide],
          extraState: saved.extraState,
          groundEffects: [],
          usersEffects,
        })
        .where(eq(battle.id, saved.id));
      const api = await callerFor(combatRouter, "hero");
      if (idle) {
        if (mode === "toggle before poll") {
          const toggle = await api.toggleAutoCombat({
            battleId: saved.id,
            enabled: true,
          });
          expect(toggle.success).toBe(true);
        }
        expect(await api.performAction({ battleId: saved.id })).toEqual({
          updateClient: true,
        });
        const response = await api.getBattle({ battleId: saved.id });
        expect(response.result?.outcome).toBe(outcome);
        expect(response.battle?.round).toBe(outcome ? 2 : 3);
        return;
      }
      const response = await api.performAction({
        battleId: saved.id,
        version: saved.version,
        actionId: "wait",
        longitude: hero.longitude,
        latitude: hero.latitude,
      });
      expect(response.result?.outcome).toBe(outcome);
      expect(response.battleUpdate?.round).toBe(outcome ? 2 : 3);
      expect(
        response.logEntries
          ?.filter((entry) => entry.userId === targetActor.userId)
          .map((entry) => entry.battleRound),
      ).toEqual([2]);
      expect(response.logEntries?.some((entry) => entry.userId === enemy.userId)).toBe(
        (enemyPending && outcome === "Won") || !outcome,
      );
    },
  );

  it("rejects player accounts and missing NPC templates before writing", async () => {
    const client = await getTestDatabase();
    for (const id of ["other-player", "missing"]) {
      const result = await initiateBattle(
        { client, userIds: ["hero"], allyAiIds: [id], targetIds: ["template"] },
        "QUEST",
      );
      expect(result.success).toBe(false);
    }
    expect(await client.query.battle.findMany()).toHaveLength(0);
  });

  it("rejects teams that exceed the spawn capacity without hanging or writing", async () => {
    const client = await getTestDatabase();
    const result = await initiateBattle(
      {
        client,
        userIds: ["hero"],
        allyAiIds: Array(100).fill("template"),
        targetIds: ["template"],
      },
      "QUEST",
    );
    expect(result).toEqual({
      success: false,
      message: "Too many NPCs for this battlefield",
    });
    expect(await client.query.battle.findMany()).toHaveLength(0);
  });

  it("records opposite outcomes when the same NPC template fights on both teams", async () => {
    const client = await getTestDatabase();
    const snapshot = scenario("QUEST", 0);
    for (const npc of snapshot.usersState.filter((u) => u.isAi))
      npc.controllerId = "template";
    // Pass the balance activity filter: a long enough battle where the hero acted.
    snapshot.round = BALANCE_MIN_ROUNDS;
    snapshot.usersState[0]!.usedActions = [{ id: "basicAttack", type: "basic" }];
    const result = calcBattleResult(snapshot, "hero", []);
    await saveUsage(client, snapshot, result, "hero");
    const rows = await client.query.dataBattleAction.findMany();
    expect(
      rows
        .filter((r) => r.type === "ai")
        .map((r) => r.battleWon)
        .sort(),
    ).toEqual([0, 1]);
  });

  const protection = ProtectAllyObjective.parse({
    task: "protect_ally",
    id: "protect",
    allyAIs: [{ ids: ["friendly"] }],
    opponentAIs: [{ ids: ["template"] }],
  });

  /** Track each mission on the hero before battle initiation preloads its goals. */
  const trackMissions = async (
    missions: {
      id: string;
      objectives: AllObjectivesType[];
      consecutiveObjectives?: boolean;
    }[],
    recentlyDied = false,
  ) => {
    const client = await getTestDatabase();
    await insertQuests(
      missions.map(({ objectives, ...mission }) => ({
        ...mission,
        questType: "mission",
        hidden: false,
        content: { objectives },
      })),
    );
    await insertQuestHistory(
      missions.map(({ id }) => ({
        userId: "hero",
        questId: id,
        questType: "mission",
      })),
    );
    await client
      .update(userData)
      .set({
        questData: missions.map(({ id, objectives }) => ({
          id,
          startAt: new Date().toISOString(),
          goals: objectives.map(({ id }) =>
            ObjectiveTracker.parse({ id, recentlyDied }),
          ),
        })),
      })
      .where(eq(userData.userId, "hero"));
    return client;
  };

  it("retries only the selected lost protection objective", async () => {
    const client = await trackMissions(
      [
        {
          id: "escort",
          consecutiveObjectives: false,
          objectives: [protection, { ...protection, id: "second" }],
        },
      ],
      true,
    );
    const api = await callerFor(questsRouter, "hero");
    expect((await api.retryBattle({ questId: "escort" })).success).toBe(false);
    expect(
      (await api.retryBattle({ questId: "escort", objectiveId: "other" })).success,
    ).toBe(false);
    const request = { questId: "escort", objectiveId: "second" };
    expect((await api.retryBattle(request)).success).toBe(true);
    const saved = await storedBattle(client);
    expect(saved?.extraState.questBattleSource).toEqual(request);
    const player = await client.query.userData.findFirst({
      where: eq(userData.userId, "hero"),
    });
    expect(player?.questData?.[0]?.goals.map((goal) => goal.recentlyDied)).toEqual([
      true,
      false,
    ]);
  });

  it.each(["ordinary", "protection"])(
    "%s combat credits only enemies and leaves any rematch open",
    async (mode) => {
      const protecting = mode === "protection";
      const rematch = InstantStartBattleObjective.parse({
        task: "start_battle",
        id: "rematch",
        opponentAIs: protection.opponentAIs,
      });
      const client = await trackMissions([
        {
          id: "escort",
          consecutiveObjectives: true,
          objectives: protecting
            ? [{ ...protection, nextObjectiveId: rematch.id }, rematch]
            : [rematch],
        },
        ...["friendly", "template"].map((id) => ({
          id: `defeat-${id}`,
          objectives: [
            DefeatOpponents.parse({
              id: "goal",
              task: "defeat_opponents",
              opponentAIs: [{ ids: [id], number: 1 }],
              sector: 999,
              longitude: 0,
              latitude: 0,
            }),
          ],
        })),
      ]);
      await initiateBattle(
        {
          client,
          userIds: ["hero"],
          allyAiIds: ["friendly"],
          targetIds: ["template"],
          questBattleSource: {
            questId: "escort",
            objectiveId: protecting ? protection.id : rematch.id,
          },
          protection: protecting
            ? { waves: [{ aiIds: ["template"], delayRounds: 0 }] }
            : undefined,
        },
        "QUEST",
      );
      const snapshot = await storedBattle(client);
      if (!snapshot) throw new Error("Expected battle");
      for (const npc of snapshot.usersState)
        npc.curHealth = npc.direction === "left" ? 100 : 0;
      const result = calcBattleResult(snapshot, "hero", []);
      const pusher = { trigger: vi.fn(async () => {}) } as unknown as PusherClient;
      await updateUser(client, pusher, snapshot, result, "hero");
      const saved = await client.query.userData.findFirst({
        where: (u, { eq }) => eq(u.userId, "hero"),
      });
      expect(
        saved?.questData?.find((q) => q.id === "escort")?.goals.map((g) => g.done),
      ).toEqual(protecting ? [true, false] : [true]);
      expect(
        saved?.questData?.find((q) => q.id === "defeat-friendly")?.goals[0]?.done,
      ).toBe(false);
      expect(
        saved?.questData?.find((q) => q.id === "defeat-template")?.goals[0]?.done,
      ).toBe(true);
    },
  );
});
