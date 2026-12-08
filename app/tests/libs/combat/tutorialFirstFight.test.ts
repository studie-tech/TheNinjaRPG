import { describe, expect, it } from "bun:test";
import { BLACKSTEEL_DOUBLE_AI_ID } from "@/drizzle/constants";
import {
  availableUserActions,
  getDefaultBasicActions,
  performBattleAction,
} from "@/libs/combat/actions";
import { dmgConfig } from "@/libs/combat/constants";
import {
  FIRST_FIGHT_STRIKES,
  fitFirstFightHealth,
} from "@/libs/combat/tutorialFirstFight";
import type { CompleteBattle, ReturnedBattle, UserEffect } from "@/libs/combat/types";
import { getBattleGrid } from "@/libs/combat/util";
import {
  flatCombatStats,
  makeBattleUser,
  makeCompleteBattle,
  makeEffect,
} from "../../setup/combat";

/** The double's authored health. */
const DOUBLE_HEALTH = 14;

/** A level-1 student beside the smoke double, as the guided fight opens after its step. */
const firstFight = (
  stats: number,
  usersEffects: UserEffect[] = [],
  config = dmgConfig,
) => {
  const player = makeBattleUser("player", {
    ...flatCombatStats(stats),
    level: 1,
    rank: "STUDENT",
    longitude: 1,
    latitude: 1,
    direction: "left",
    actionPoints: 100,
    curStamina: 100,
    maxStamina: 100,
  });
  const double = makeBattleUser("double", {
    ...flatCombatStats(10),
    controllerId: BLACKSTEEL_DOUBLE_AI_ID,
    level: 1,
    rank: "STUDENT",
    isAi: true,
    longitude: 2,
    latitude: 1,
    curHealth: DOUBLE_HEALTH,
    maxHealth: DOUBLE_HEALTH,
  });
  const battle = makeCompleteBattle({
    width: 6,
    height: 6,
    usersState: [player, double],
    usersEffects,
    createdAt: new Date(0),
    updatedAt: new Date(0),
    roundStartAt: new Date(),
    activeUserId: "player",
    round: 1,
    battleType: "QUEST",
    extraState: { dmgConfig: config, tutorialGuided: true },
  });
  fitFirstFightHealth({
    usersState: battle.usersState,
    usersEffects: battle.usersEffects,
    playerIds: ["player"],
    preBattleGearModifiers: {},
    config,
  });
  return battle;
};

const doubleOf = (battle: CompleteBattle) =>
  battle.usersState.find((u) => u.userId === "double")!;

/** The double's health after the player's basic strikes, played through combat. */
const healthAfterStrikes = (battle: CompleteBattle, strikes: number) => {
  let current = battle;
  for (let i = 0; i < strikes && doubleOf(current).curHealth > 0; i++) {
    const strike = availableUserActions(current, "player").find(
      (action) => action.id === "basicAttack",
    );
    if (!strike) throw new Error("No basic attack left");
    current = performBattleAction({
      battle: current,
      action: strike,
      grid: getBattleGrid(20, current as ReturnedBattle),
      actorId: "player",
      longitude: 2,
      latitude: 1,
    }).newBattle;
  }
  return doubleOf(current).curHealth;
};

describe("fitFirstFightHealth", () => {
  it("counts the strikes the first turn holds after its one step", () => {
    const { basicAttack, basicMove } = getDefaultBasicActions({ rank: "STUDENT" });
    expect(FIRST_FIGHT_STRIKES).toBe(
      Math.floor((100 - basicMove.actionCostPerc) / basicAttack.actionCostPerc),
    );
  });

  it.each([10, 25, 60])(
    "lets a student with %d in every stat win with the turn's fourth strike",
    (stats) => {
      const battle = firstFight(stats);
      expect(healthAfterStrikes(battle, FIRST_FIGHT_STRIKES)).toBeLessThanOrEqual(0);
    },
  );

  it("needs every strike of the turn from a new student", () => {
    const battle = firstFight(10);
    expect(doubleOf(battle).maxHealth).toBeLessThan(DOUBLE_HEALTH);
    expect(healthAfterStrikes(battle, FIRST_FIGHT_STRIKES - 1)).toBeGreaterThan(0);
  });

  it("counts the effects the double carries into the fight", () => {
    const guard = makeEffect(
      "decreasedamagetaken",
      { power: 30, calculation: "percentage", rounds: 100 },
      {
        creatorId: "double",
        targetId: "double",
        targetType: "user",
        createdRound: 0,
        isNew: false,
        castThisRound: false,
        level: 0,
      },
    );
    const battle = firstFight(10, [guard]);
    const unguarded = doubleOf(firstFight(10));
    expect(doubleOf(battle).maxHealth).toBeLessThan(unguarded.maxHealth);
    expect(healthAfterStrikes(battle, FIRST_FIGHT_STRIKES)).toBeLessThanOrEqual(0);
  });

  it("follows the battle's damage configuration", () => {
    const battle = firstFight(10, [], { ...dmgConfig, base_hits: 20 });
    expect(healthAfterStrikes(battle, FIRST_FIGHT_STRIKES)).toBeLessThanOrEqual(0);
  });

  it("never raises the double above its authored health", () => {
    const battle = firstFight(400);
    expect(doubleOf(battle).maxHealth).toBe(DOUBLE_HEALTH);
    expect(doubleOf(battle).curHealth).toBe(DOUBLE_HEALTH);
  });

  it("leaves other opponents as authored", () => {
    const battle = firstFight(10);
    const other = makeBattleUser("other", {
      isAi: true,
      controllerId: "another-ai",
      curHealth: DOUBLE_HEALTH,
      maxHealth: DOUBLE_HEALTH,
    });
    fitFirstFightHealth({
      usersState: [battle.usersState[0]!, other],
      usersEffects: [],
      playerIds: ["player"],
      preBattleGearModifiers: {},
      config: dmgConfig,
    });
    expect(other.maxHealth).toBe(DOUBLE_HEALTH);
  });
});
