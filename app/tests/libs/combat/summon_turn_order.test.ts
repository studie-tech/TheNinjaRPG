import { describe, expect, it } from "bun:test";
import { defendAwayPlayer } from "@/libs/combat/awayTakeover";
import { AWAY_TURN_RESTARTS, COMBAT_SECONDS } from "@/libs/combat/constants";
import { replaceLoadoutParticipant } from "@/libs/combat/summon";
import { clone, summon } from "@/libs/combat/tags";
import { alignBattle } from "@/libs/combat/turn";
import type {
  BattleUserState,
  CompleteBattle,
  GroundEffect,
} from "@/libs/combat/types";
import { makeBattleUser, makeCompleteBattle } from "../../setup/combat";

const TEMPLATE_AI_ID = "ai-summon-template";

const mkTemplate = (initiative = 5): BattleUserState =>
  makeBattleUser("tpl-instance", {
    controllerId: TEMPLATE_AI_ID,
    username: "Summoned Beast",
    isAi: true,
    isSummon: true,
    isSummonTemplate: true,
    curHealth: 0,
    maxHealth: 100,
    initiative,
    round: 0,
    actionPoints: 100,
    effects: [],
  });

const mkSummonEffect = (creatorId: string): GroundEffect =>
  ({
    id: `eff-summon-${creatorId}`,
    type: "summon",
    aiId: TEMPLATE_AI_ID,
    aiHp: 500,
    creatorId,
    isNew: true,
    castThisRound: true,
    rounds: 2,
    longitude: 4,
    latitude: 4,
    power: 100,
    level: 1,
    powerPerLevel: 0,
    calculation: "percentage",
  }) as unknown as GroundEffect;

const mkCloneEffect = (creatorId: string): GroundEffect =>
  ({
    id: `eff-clone-${creatorId}`,
    type: "clone",
    creatorId,
    isNew: true,
    castThisRound: true,
    rounds: 2,
    longitude: 4,
    latitude: 4,
    power: 100,
    level: 1,
    powerPerLevel: 0,
    calculation: "percentage",
  }) as unknown as GroundEffect;

/**
 * Finish the current actor's turn by spending all AP and advancing via alignBattle.
 * Returns the actor that took the turn and whether the round advanced.
 */
const endCurrentTurn = (battle: CompleteBattle) => {
  const actingId = battle.activeUserId;
  const acting = battle.usersState.find((u) => u.userId === actingId);
  if (!acting) throw new Error(`Missing active user: ${actingId}`);
  acting.actionPoints = 0;
  const res = alignBattle(battle, [battle.round], acting.userId);
  return {
    actedId: acting.userId,
    nextId: res.actor.userId,
    progressRound: res.progressRound,
  };
};

/** Play a complete round (stopping once progressRound fires) and return actor order. */
const playRound = (
  battle: CompleteBattle,
  onTurn?: (actorId: string, battle: CompleteBattle) => void,
): string[] => {
  const order: string[] = [];
  for (let guard = 0; guard < 12; guard++) {
    const actorId = battle.activeUserId;
    if (!actorId) throw new Error("Missing activeUserId");
    order.push(actorId);
    onTurn?.(actorId, battle);
    const { progressRound } = endCurrentTurn(battle);
    if (progressRound) return order;
  }
  throw new Error(`Round did not complete within 12 turns: ${order.join(" -> ")}`);
};

describe("AI summons and clones never flip player turn order", () => {
  it("preserves 1v1 PvP turn order after P1 swaps loadouts in lobby and P2 summons an AI", () => {
    const p1 = makeBattleUser("p1", { initiative: 20, round: 0, direction: "left" });
    const p2 = makeBattleUser("p2", { initiative: 10, round: 0, direction: "right" });
    const tpl = mkTemplate(8);

    const battle = makeCompleteBattle({
      battleType: "COMBAT",
      usersState: [p1, p2, tpl],
      round: 1,
      activeUserId: "p1",
      roundStartAt: new Date(),
      updatedAt: new Date(),
    });

    // P1 swaps loadout in the lobby before round 1 begins.
    const rebuiltP1 = makeBattleUser("p1", {
      initiative: 20,
      round: 0,
      direction: "left",
    });
    battle.usersState = replaceLoadoutParticipant(battle.usersState, "p1", [rebuiltP1]);

    // Round 1: P1 acts, then P2 summons an AI.
    let summonId = "";
    const r1 = playRound(battle, (actorId, b) => {
      if (actorId === "p2") {
        const eff = mkSummonEffect("p2");
        summon(b.usersState, eff, b.usersEffects, b);
        b.groundEffects.push(eff);
        summonId = eff.summonedUserId ?? "";
      }
    });
    expect(summonId).not.toBe("");
    expect(r1).toEqual(["p1", "p2", summonId]);
    expect(battle.activeUserId).toBe("p1");

    // Round 2: summon is active; P1 still leads.
    const r2 = playRound(battle);
    expect(r2).toEqual(["p1", "p2", summonId]);
    expect(battle.activeUserId).toBe("p1");

    // Kill summon during P1's round 3 turn; P1 still starts round 4.
    const r3 = playRound(battle, (actorId, b) => {
      if (actorId === "p1") {
        const spawned = b.usersState.find((u) => u.userId === summonId);
        if (spawned) spawned.curHealth = 0;
      }
    });
    expect(r3).toEqual(["p1", "p2"]);
    expect(battle.activeUserId).toBe("p1");
  });

  it("preserves 1v1 PvP turn order after P2 swaps loadouts with a low-initiative template present", () => {
    const p1 = makeBattleUser("p1", { initiative: 20, round: 0, direction: "left" });
    const p2 = makeBattleUser("p2", { initiative: 10, round: 0, direction: "right" });
    const lowTpl = mkTemplate(5);

    const battle = makeCompleteBattle({
      battleType: "COMBAT",
      usersState: [p1, p2, lowTpl],
      round: 1,
      activeUserId: "p1",
      roundStartAt: new Date(),
      updatedAt: new Date(),
    });

    const rebuiltP2 = makeBattleUser("p2", {
      initiative: 10,
      round: 0,
      direction: "right",
    });
    battle.usersState = replaceLoadoutParticipant(battle.usersState, "p2", [rebuiltP2]);

    let summonId = "";
    const r1 = playRound(battle, (actorId, b) => {
      if (actorId === "p2") {
        const eff = mkSummonEffect("p2");
        summon(b.usersState, eff, b.usersEffects, b);
        summonId = eff.summonedUserId ?? "";
      }
    });

    expect(r1).toEqual(["p1", "p2", summonId]);
    expect(battle.activeUserId).toBe("p1");
    expect(playRound(battle)).toEqual(["p1", "p2", summonId]);
  });

  it("does not flip turn order even on an already-unsorted in-flight battle", () => {
    // Simulates a pre-existing battle whose usersState is [p2(10), p1(20)] with p1 active.
    const p2 = makeBattleUser("p2", { initiative: 10, round: 0, direction: "right" });
    const p1 = makeBattleUser("p1", { initiative: 20, round: 0, direction: "left" });
    const tpl = mkTemplate(5);

    const battle = makeCompleteBattle({
      battleType: "COMBAT",
      usersState: [p2, p1, tpl],
      round: 1,
      activeUserId: "p1",
      roundStartAt: new Date(),
      updatedAt: new Date(),
    });

    let summonId = "";
    const r1 = playRound(battle, (actorId, b) => {
      if (actorId === "p2") {
        const eff = mkSummonEffect("p2");
        summon(b.usersState, eff, b.usersEffects, b);
        summonId = eff.summonedUserId ?? "";
      }
    });

    expect(r1).toEqual(["p1", "p2", summonId]);
    expect(battle.activeUserId).toBe("p1");
    expect(playRound(battle)).toEqual(["p1", "p2", summonId]);
  });

  it("preserves PvE attackerFirst order when an AI with tied initiative summons", () => {
    const ai = makeBattleUser("ai", {
      initiative: 10,
      round: 0,
      isAi: true,
      direction: "right",
    });
    const player = makeBattleUser("player", {
      initiative: 10,
      round: 0,
      direction: "left",
    });
    const tpl = mkTemplate(5);

    const battle = makeCompleteBattle({
      battleType: "ARENA",
      usersState: [ai, player, tpl],
      round: 1,
      activeUserId: "player",
      roundStartAt: new Date(),
      updatedAt: new Date(),
    });

    let summonId = "";
    const r1 = playRound(battle, (actorId, b) => {
      if (actorId === "ai") {
        const eff = mkSummonEffect("ai");
        summon(b.usersState, eff, b.usersEffects, b);
        summonId = eff.summonedUserId ?? "";
      }
    });

    expect(r1).toEqual(["player", "ai", summonId]);
    expect(battle.activeUserId).toBe("player");
    expect(playRound(battle)).toEqual(["player", "ai", summonId]);
  });

  it("gives a clone its own turn restarts in the round its caster used theirs", () => {
    const defender = makeBattleUser("defender", {
      round: 0,
      isAutoCombat: true,
      isAwayTakeover: true,
      awayTurnRestarts: { round: 1, count: AWAY_TURN_RESTARTS },
    });
    const battle = makeCompleteBattle({
      usersState: [makeBattleUser("attacker", { round: 1 }), defender],
      activeUserId: defender.userId,
      roundStartAt: new Date(),
      updatedAt: new Date(),
    });
    const effect = mkCloneEffect(defender.userId);
    clone(battle.usersState, effect);

    expect(endCurrentTurn(battle).nextId).toBe(effect.creatorId);
    expect(battle.round).toBe(1);
    const now = battle.roundStartAt.getTime() + COMBAT_SECONDS * 1000;
    expect(defendAwayPlayer(battle, now)?.missed).toMatchObject({
      userId: effect.creatorId,
      isAwayTakeover: true,
      awayTurnRestarts: { round: 1, count: 1 },
    });
  });

  it("preserves PvE attackerFirst order when a higher-initiative AI casts clone", () => {
    const ai = makeBattleUser("ai", {
      initiative: 20,
      round: 0,
      isAi: true,
      direction: "right",
    });
    const player = makeBattleUser("player", {
      initiative: 10,
      round: 0,
      direction: "left",
    });

    const battle = makeCompleteBattle({
      battleType: "ARENA",
      usersState: [ai, player],
      round: 1,
      activeUserId: "player",
      roundStartAt: new Date(),
      updatedAt: new Date(),
    });

    let cloneId = "";
    const r1 = playRound(battle, (actorId, b) => {
      if (actorId === "ai") {
        const eff = mkCloneEffect("ai");
        clone(b.usersState, eff, { jutsus: {} });
        cloneId = eff.creatorId;
      }
    });

    expect(r1).toEqual(["player", "ai", cloneId]);
    expect(battle.activeUserId).toBe("player");
    expect(playRound(battle)).toEqual(["player", "ai", cloneId]);
  });

  it("preserves 3-player attackerFirst order when an earlier player casts clone", () => {
    const p1 = makeBattleUser("p1", { initiative: 20, round: 0, direction: "left" });
    const p2 = makeBattleUser("p2", { initiative: 15, round: 0, direction: "left" });
    const p3 = makeBattleUser("p3", { initiative: 10, round: 0, direction: "left" });

    const battle = makeCompleteBattle({
      battleType: "RAID",
      usersState: [p1, p2, p3],
      round: 1,
      activeUserId: "p3",
      roundStartAt: new Date(),
      updatedAt: new Date(),
    });

    let cloneId = "";
    const r1 = playRound(battle, (actorId, b) => {
      if (actorId === "p1") {
        const eff = mkCloneEffect("p1");
        clone(b.usersState, eff, { jutsus: {} });
        cloneId = eff.creatorId;
      }
    });

    expect(r1).toEqual(["p3", "p1", cloneId, "p2"]);
    expect(battle.activeUserId).toBe("p3");
    expect(playRound(battle)).toEqual(["p3", "p1", cloneId, "p2"]);
  });

  it("preserves PvE attackerFirst order when an AI summon dies on its own turn", () => {
    const ai = makeBattleUser("ai", {
      initiative: 20,
      round: 2,
      actionPoints: 0,
      isAi: true,
      direction: "right",
    });
    const aiSummon = makeBattleUser("ai-summon", {
      controllerId: "ai",
      initiative: 20,
      round: 1,
      actionPoints: 100,
      isAi: true,
      isSummon: true,
      isOriginal: true,
      curHealth: 0, // died to recoil/reflect on its own turn
      direction: "right",
    });
    const player = makeBattleUser("player", {
      initiative: 10,
      round: 2,
      actionPoints: 0,
      direction: "left",
    });

    const battle = makeCompleteBattle({
      battleType: "ARENA",
      usersState: [ai, aiSummon, player],
      round: 2,
      activeUserId: "ai-summon",
      roundStartAt: new Date(),
      updatedAt: new Date(),
    });

    const { actor, progressRound } = alignBattle(battle, [2], "player");

    expect(progressRound).toBe(true);
    expect(battle.round).toBe(3);
    expect(actor.userId).toBe("player");
    expect(battle.activeUserId).toBe("player");
  });
});
