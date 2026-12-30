import { afterEach, beforeEach, expect, it, setSystemTime, vi } from "bun:test";
import { eq } from "drizzle-orm";
import * as nextServer from "next/server";
import { TEMPORAL_AP_DELTA } from "@/drizzle/constants";
import {
  aiProfile,
  battle,
  battleAction,
  battleHistory,
  jutsu,
  userData,
  userJutsu,
} from "@/drizzle/schema";
import * as ai from "@/libs/combat/ai_v2";
import { COMBAT_SECONDS } from "@/libs/combat/constants";
import type { BattleUserState } from "@/libs/combat/types";
import { Pusher } from "@/libs/pusher";
import { combatRouter, initiateBattle } from "@/server/api/routers/combat";
import { AiRule } from "@/validators/ai";
import { makeEffect, makeTag } from "../../../../setup/combat";
import { dungeonBattleState } from "../../../../setup/dungeon";
import {
  insertDefaultAiProfile,
  insertJutsus,
  insertUsers,
} from "../../../../setup/factories";
import { stubRateLimitTransport } from "../../../../setup/rateLimit";
import {
  callerFor,
  describeWithDatabase,
  getTestDatabase,
  resetTables,
} from "../../../../setup/testDatabase";

const HERO = "hero";

describeWithDatabase("an AI-driven turn nobody was there to run", () => {
  beforeEach(async () => {
    await resetTables(
      battleAction,
      battleHistory,
      battle,
      aiProfile,
      userData,
      userJutsu,
      jutsu,
    );
    vi.spyOn(Pusher.prototype, "trigger").mockResolvedValue(undefined);
    vi.spyOn(nextServer, "after").mockImplementation(() => {});
    stubRateLimitTransport({ answerOtherRequests: true });
  });
  afterEach(() => {
    setSystemTime();
    vi.restoreAllMocks();
  });

  /** A player next to one opponent whose turn starts now, on a clock the test moves. */
  const startFight = async ({
    battleType = "ARENA",
    active = "foe",
    hero = {},
    foe = {},
  }: {
    battleType?: "ARENA" | "COMBAT";
    active?: "hero" | "foe";
    hero?: Partial<BattleUserState>;
    foe?: Partial<BattleUserState>;
  } = {}) => {
    const db = await getTestDatabase();
    const isArena = battleType === "ARENA";
    await insertUsers(
      [HERO, "foe"].map((userId) => ({
        userId,
        username: userId,
        status: "AWAKE",
        rank: "JONIN",
        level: 100,
        isAi: isArena && userId === "foe",
        inArena: isArena && userId === "foe",
        villageId: userId === HERO ? "red" : "blue",
        experience: 1000,
        sector: 335,
        curHealth: 5000,
        maxHealth: 5000,
        curChakra: 5000,
        maxChakra: 5000,
        curStamina: 5000,
        maxStamina: 5000,
        defaultAutoCombat: false,
      })),
    );
    const started = await initiateBattle(
      { client: db, userIds: [HERO], targetIds: ["foe"] },
      battleType,
    );
    expect(started.success, started.message).toBe(true);
    const battleId = started.battleId!;
    const stored = async () => {
      const row = await db.query.battle.findFirst({ where: eq(battle.id, battleId) });
      if (!row) throw new Error("missing battle");
      const self = row.usersState.find((u) => u.userId === HERO)!;
      const opponent = row.usersState.find((u) => u.userId !== HERO)!;
      return {
        row,
        self,
        opponent,
        active: row.activeUserId === HERO ? "hero" : "foe",
      };
    };
    const { row, self, opponent } = await stored();
    Object.assign(self, { longitude: 4, latitude: 4, initiative: 20 }, hero);
    Object.assign(opponent, { longitude: 5, latitude: 4, initiative: 10 }, foe);
    let now = Date.now();
    await db
      .update(battle)
      .set({
        usersState: row.usersState,
        groundEffects: [],
        activeUserId: active === "hero" ? HERO : opponent.userId,
        createdAt: new Date(now - COMBAT_SECONDS * 1000),
        roundStartAt: new Date(now),
        updatedAt: new Date(now),
      })
      .where(eq(battle.id, battleId));
    setSystemTime(new Date(now));
    return {
      battleId,
      stored,
      caller: await callerFor(combatRouter, HERO),
      pass: (seconds: number) => {
        now += seconds * 1000;
        setSystemTime(new Date(now));
      },
      log: async () =>
        (await db.query.battleAction.findMany())
          .filter((entry) => entry.battleVersion > 0)
          .sort((a, b) => a.battleVersion - b.battleVersion),
    };
  };

  it("cannot be skipped by reading the fight late, round after round", async () => {
    await insertDefaultAiProfile();
    const fight = await startFight({ active: "hero" });
    for (const round of [1, 2, 3]) {
      // The player keeps action points, so the opponent does not answer in this request.
      const before = await fight.stored();
      await fight.caller.performAction({
        battleId: fight.battleId,
        version: before.row.version,
        actionId: "basicAttack",
        longitude: 5,
        latitude: 4,
      });
      fight.pass(COMBAT_SECONDS);
      await fight.caller.getBattle({ battleId: fight.battleId });
      const handedOver = await fight.stored();
      expect(handedOver).toMatchObject({ active: "foe", row: { round } });

      for (const seconds of [COMBAT_SECONDS, 10 * COMBAT_SECONDS]) {
        fight.pass(seconds);
        const seen = await fight.caller.getBattle({ battleId: fight.battleId });
        expect(seen.battle?.activeUserId).toBe(handedOver.opponent.userId);
        expect((await fight.stored()).row.version).toBe(handedOver.row.version);
      }

      await fight.caller.performAction({ battleId: fight.battleId });
      const answered = await fight.stored();
      expect(answered).toMatchObject({ active: "hero", row: { round: round + 1 } });
      expect(answered.self.curHealth).toBeLessThan(handedOver.self.curHealth);
    }
    const versions = (await fight.log()).map((entry) => entry.battleVersion);
    expect(new Set(versions).size).toBe(versions.length);
  });

  it("is played before a late attack of the player", async () => {
    await insertDefaultAiProfile();
    const fight = await startFight();
    fight.pass(COMBAT_SECONDS + 5);
    const { row, self, opponent } = await fight.stored();
    await fight.caller.performAction({
      battleId: fight.battleId,
      version: row.version,
      actionId: "basicAttack",
      longitude: 5,
      latitude: 4,
    });
    const after = await fight.stored();
    expect(after).toMatchObject({ active: "hero", self: { actionPoints: 100 } });
    expect(after.self.curHealth).toBeLessThan(self.curHealth);
    expect(after.opponent.curHealth).toBe(opponent.curHealth);
  });

  it("waits for a player on auto combat whose opponent only reads the fight", async () => {
    await insertDefaultAiProfile();
    const fight = await startFight({
      battleType: "COMBAT",
      foe: { isAutoCombat: true },
    });
    fight.pass(COMBAT_SECONDS + 5);
    await fight.caller.getBattle({ battleId: fight.battleId });
    expect(await fight.stored()).toMatchObject({ active: "foe", row: { version: 1 } });
    const { self } = await fight.stored();
    await fight.caller.performAction({ battleId: fight.battleId });
    expect((await fight.stored()).self.curHealth).toBeLessThan(self.curHealth);
  });

  it("still times out a player who fights by hand", async () => {
    await insertDefaultAiProfile();
    const fight = await startFight({
      battleType: "COMBAT",
      foe: { iAmHere: true },
    });
    fight.pass(COMBAT_SECONDS - 1);
    await fight.caller.getBattle({ battleId: fight.battleId });
    expect((await fight.stored()).active).toBe("foe");
    fight.pass(1);
    await fight.caller.getBattle({ battleId: fight.battleId });
    expect((await fight.stored()).active).toBe("hero");
  });

  it.each(["player", "piloted summon", "puppet"])(
    "cannot revive an expired manual turn by enabling auto combat for a %s",
    async (actor) => {
      await insertDefaultAiProfile();
      const fight = await startFight({ active: "hero" });
      const { row, opponent } = await fight.stored();
      if (actor === "piloted summon") {
        const summon = {
          ...opponent,
          userId: "summon",
          controllerId: HERO,
          isSummon: true,
          isPiloted: true,
          longitude: 3,
        };
        row.usersState.push(summon);
        row.activeUserId = summon.userId;
      } else if (actor === "puppet") {
        row.usersEffects.push(
          makeEffect(
            "puppet",
            { power: 100, apControl: 50, rounds: 2 },
            { creatorId: HERO, targetId: opponent.userId },
          ),
        );
        row.activeUserId = opponent.userId;
      }
      await (await getTestDatabase())
        .update(battle)
        .set({
          activeUserId: row.activeUserId,
          usersState: row.usersState,
          usersEffects: row.usersEffects,
        })
        .where(eq(battle.id, fight.battleId));
      fight.pass(COMBAT_SECONDS);
      const input = { battleId: fight.battleId, enabled: true };
      expect((await fight.caller.toggleAutoCombat(input)).success).toBe(false);
      expect((await fight.stored()).row.version).toBe(row.version);
    },
  );

  it("allows a handover on an untimed tutorial turn", async () => {
    await insertDefaultAiProfile();
    const fight = await startFight({ active: "hero" });
    const { row } = await fight.stored();
    await (await getTestDatabase())
      .update(battle)
      .set({ extraState: { ...row.extraState, tutorialGuided: true } })
      .where(eq(battle.id, fight.battleId));
    fight.pass(COMBAT_SECONDS);
    const input = { battleId: fight.battleId, enabled: true };
    expect((await fight.caller.toggleAutoCombat(input)).success).toBe(true);
  });

  it("passes once its time is up when the rules find nothing to do", async () => {
    await insertDefaultAiProfile();
    // Without a profile there are no rules, and auto combat never gives up for the player.
    const fight = await startFight({
      battleType: "COMBAT",
      active: "hero",
      foe: { isAutoCombat: true, aiProfileId: null },
    });
    fight.pass(COMBAT_SECONDS);
    await fight.caller.performAction({ battleId: fight.battleId });
    expect(await fight.stored()).toMatchObject({ active: "foe", row: { version: 2 } });
    fight.pass(COMBAT_SECONDS - 1);
    const tick = { battleId: fight.battleId, version: 2 };
    expect(await fight.caller.performAction(tick)).toEqual({ updateClient: false });
    for (const version of [undefined, 1]) {
      expect(await fight.caller.performAction({ ...tick, version })).toMatchObject({
        updateClient: true,
        battleUpdate: { version: 2 },
      });
    }
    expect(await fight.stored()).toMatchObject({ active: "foe", row: { version: 2 } });
    fight.pass(1);
    await fight.caller.performAction(tick);
    expect(await fight.stored()).toMatchObject({
      active: "hero",
      row: { version: 3, round: 2 },
      opponent: { curHealth: 5000 },
    });
    expect((await fight.log()).map((entry) => entry.description)).toEqual([
      "Battlefield advances.",
      expect.stringContaining("foe stands and does nothing"),
    ]);
  });

  it.each(["timeout", "end_turn"] as const)(
    "credits dungeon activity only for a chosen wait in auto combat (%s)",
    async (reason) => {
      await insertDefaultAiProfile({
        rules: [AiRule.parse({ conditions: [], action: { type: "end_turn" } })],
      });
      const fight = await startFight({
        active: "hero",
        hero: {
          isAutoCombat: true,
          aiProfileId: reason === "timeout" ? null : "Default",
        },
      });
      const { row } = await fight.stored();
      row.extraState.dungeon = dungeonBattleState({ lastActionRound: { [HERO]: 0 } });
      await (await getTestDatabase())
        .update(battle)
        .set({ extraState: row.extraState })
        .where(eq(battle.id, fight.battleId));
      fight.pass(COMBAT_SECONDS);
      await fight.caller.performAction({ battleId: fight.battleId });
      expect(await fight.log()).toMatchObject([{ actionId: "wait", userId: HERO }]);
      const after = await fight.stored();
      expect(after.active).toBe("foe");
      expect(after.row.extraState.dungeon?.lastActionRound[HERO]).toBe(
        reason === "timeout" ? 0 : row.round,
      );
    },
  );

  it("moves on to an absent player when the AI has nothing left to spend", async () => {
    await insertDefaultAiProfile();
    const fight = await startFight({
      battleType: "COMBAT",
      foe: { isAutoCombat: true, actionPoints: 0 },
    });
    const { self, opponent } = await fight.stored();
    const third = {
      ...structuredClone(opponent),
      userId: "third",
      controllerId: "third",
      isAutoCombat: false,
      actionPoints: 100,
      longitude: 7,
    };
    const db = await getTestDatabase();
    await db
      .update(battle)
      // A new battle starts in random order; the third player must follow the AI
      .set({ usersState: [self, opponent, third] })
      .where(eq(battle.id, fight.battleId));
    // Nobody can act for the third player, but the reader must learn whose turn it is
    expect(await fight.caller.performAction({ battleId: fight.battleId })).toEqual({
      updateClient: true,
    });
    await fight.caller.getBattle({ battleId: fight.battleId });
    expect((await fight.stored()).row.activeUserId).toBe("third");
  });

  it.each(["teammate", HERO])(
    "saves the AI action when a stunned opponent passes the turn to %s",
    async (nextPlayer) => {
      await insertDefaultAiProfile({
        rules: [AiRule.parse({ conditions: [], action: { type: "end_turn" } })],
      });
      const fight = await startFight();
      const { row, self, opponent } = await fight.stored();
      const stunned = {
        ...opponent,
        userId: "stunned",
        controllerId: "stunned",
        longitude: 6,
      };
      const teammate = {
        ...self,
        userId: "teammate",
        controllerId: "teammate",
        longitude: 3,
      };
      const players = nextPlayer === HERO ? [self, teammate] : [teammate, self];
      await (await getTestDatabase())
        .update(battle)
        .set({
          usersState: [opponent, stunned, ...players],
          usersEffects: [
            makeEffect(
              "stun",
              { rounds: 2, apReduction: 100 },
              { creatorId: HERO, targetId: stunned.userId },
            ),
          ],
        })
        .where(eq(battle.id, fight.battleId));
      fight.pass(COMBAT_SECONDS);
      await fight.caller.performAction({
        battleId: fight.battleId,
        ...(nextPlayer === HERO && {
          version: row.version,
          actionId: "basicAttack",
          longitude: 5,
          latitude: 4,
        }),
      });
      expect((await fight.stored()).row.activeUserId).toBe(nextPlayer);
      expect(await fight.log()).toMatchObject([
        { actionId: "wait", userId: opponent.userId },
      ]);
    },
  );

  it("passes once its time is up when the AI fails", async () => {
    await insertDefaultAiProfile();
    const fight = await startFight();
    vi.spyOn(ai, "performAIaction").mockImplementation(() => {
      throw new Error("broken rule");
    });
    fight.pass(COMBAT_SECONDS - 1);
    expect(await fight.caller.performAction({ battleId: fight.battleId })).toEqual({
      updateClient: false,
      notification: "broken rule",
    });
    expect((await fight.stored()).active).toBe("foe");
    fight.pass(1);
    await fight.caller.performAction({ battleId: fight.battleId });
    expect((await fight.stored()).active).toBe("hero");
  });

  it("saves the turns before a failing AI, whose own time then runs out", async () => {
    await insertDefaultAiProfile();
    const fight = await startFight();
    const { row, self, opponent } = await fight.stored();
    // A second opponent acts after the first one.
    const broken = { ...structuredClone(opponent), userId: "broken", longitude: 3 };
    broken.controllerId = broken.userId;
    await (await getTestDatabase())
      .update(battle)
      .set({ usersState: [self, opponent, broken] })
      .where(eq(battle.id, fight.battleId));
    const perform = ai.performAIaction;
    vi.spyOn(console, "error").mockImplementation(() => {});
    vi.spyOn(ai, "performAIaction").mockImplementation((...args) => {
      if (args[2] === broken.userId) throw new Error("broken rule");
      return perform(...args);
    });
    const act = async () => {
      await fight.caller.performAction({ battleId: fight.battleId });
      return (await fight.stored()).row;
    };
    const played = await act();
    expect(played.activeUserId).toBe(broken.userId);
    expect(played.version).toBeGreaterThan(row.version);
    fight.pass(COMBAT_SECONDS - 1);
    expect((await act()).activeUserId).toBe(broken.userId);
    fight.pass(1);
    expect((await act()).activeUserId).toBe(HERO);
  });

  it("starts the clock of a failing AI that follows a player's lapsed turn", async () => {
    await insertDefaultAiProfile();
    const fight = await startFight({ active: "hero" });
    vi.spyOn(console, "error").mockImplementation(() => {});
    vi.spyOn(ai, "performAIaction").mockImplementation(() => {
      throw new Error("broken rule");
    });
    fight.pass(COMBAT_SECONDS);
    await fight.caller.performAction({ battleId: fight.battleId });
    const handedOver = await fight.stored();
    expect(handedOver.active).toBe("foe");
    fight.pass(COMBAT_SECONDS);
    await fight.caller.performAction({ battleId: fight.battleId });
    expect(await fight.stored()).toMatchObject({ active: "hero", row: { round: 2 } });
  });

  const equipOpener = async (
    actionCostPerc: number,
    cooldown: number,
    chakraCost = 0,
  ) => {
    await insertDefaultAiProfile({
      rules: [
        AiRule.parse({ conditions: [], action: { type: "use_highest_power_jutsu" } }),
        AiRule.parse({
          conditions: [],
          action: { type: "use_basic_action", actionId: "basicAttack" },
        }),
      ],
    });
    await insertJutsus([
      {
        id: "free-hit",
        actionCostPerc,
        cooldown,
        chakraCost,
        range: 3,
        target: "OTHER_USER",
        effects: [makeTag("damage", { power: 1, rounds: 0 })],
      },
    ]);
    await (await getTestDatabase()).insert(userJutsu).values({
      id: "owned-free-hit",
      userId: "foe",
      jutsuId: "free-hit",
      equipped: true,
    });
  };

  it.each([
    [0, 2, 0],
    [COMBAT_SECONDS, 2, 0],
    [0, 0, 3000],
    [COMBAT_SECONDS, 0, 3000],
  ] as const)(
    "follows a free opener with a basic attack after %i seconds (cooldown %i, chakra %i)",
    async (delay, cooldown, chakraCost) => {
      await equipOpener(TEMPORAL_AP_DELTA, cooldown, chakraCost);
      // Auto combat limits playback to one action per request.
      const fight = await startFight({ hero: { isAutoCombat: true } });
      const { opponent } = await fight.stored();
      await (await getTestDatabase())
        .update(battle)
        .set({
          usersEffects: [
            makeEffect(
              "timedilation",
              { rounds: 2 },
              { creatorId: opponent.userId, targetId: opponent.userId },
            ),
          ],
        })
        .where(eq(battle.id, fight.battleId));
      fight.pass(delay);
      await fight.caller.performAction({ battleId: fight.battleId });
      const opened = await fight.stored();
      expect(opened.active).toBe("foe");
      expect(opened.opponent.actionPoints).toBe(100);
      await fight.caller.performAction({ battleId: fight.battleId });
      expect((await fight.log()).map((entry) => entry.actionId)).toEqual([
        "free-hit",
        "basicAttack",
      ]);
    },
  );

  it("does not repeat a free action forever", async () => {
    await equipOpener(0, 0);
    const fight = await startFight();
    await fight.caller.performAction({ battleId: fight.battleId });
    const during = await fight.stored();
    expect(during).toMatchObject({ active: "foe", opponent: { actionPoints: 100 } });
    expect(during.opponent.usedActions.length).toBeGreaterThan(1);
    fight.pass(COMBAT_SECONDS);
    await fight.caller.performAction({ battleId: fight.battleId });
    const after = await fight.stored();
    expect(after.active).toBe("hero");
    expect(after.opponent.usedActions).toHaveLength(
      during.opponent.usedActions.length + 1,
    );
  });
});
