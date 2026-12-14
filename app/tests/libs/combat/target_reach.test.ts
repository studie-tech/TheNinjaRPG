import { describe, expect, it } from "bun:test";
import {
  actionAimsAtFighter,
  getReachMiss,
  validateActionTarget,
} from "@/libs/combat/targetValidation";
import type { CombatAction, ReturnedBattle } from "@/libs/combat/types";
import { getBattleGrid } from "@/libs/combat/util";
import { DamageTag, HealTag } from "@/validators/combat";
import {
  makeBattleUser,
  makeCombatAction,
  makeCompleteBattle,
} from "../../setup/combat";

const scenario = (actorActionPoints: number, activeUserId = "actor") => {
  const actor = makeBattleUser("actor", {
    longitude: 1,
    latitude: 1,
    direction: "left",
    actionPoints: actorActionPoints,
  });
  const ally = makeBattleUser("ally", { longitude: 2, latitude: 1, direction: "left" });
  const enemy = makeBattleUser("enemy", {
    longitude: 3,
    latitude: 1,
    direction: "right",
  });
  const distant = makeBattleUser("distant", {
    longitude: 4,
    latitude: 1,
    direction: "left",
  });
  const battle = makeCompleteBattle({
    width: 5,
    height: 3,
    usersState: [actor, ally, enemy, distant],
    createdAt: new Date(0),
    updatedAt: new Date(0),
    roundStartAt: new Date(),
    activeUserId,
    round: 3,
  }) as ReturnedBattle;
  const grid = getBattleGrid(20, battle);
  const tile = (col: number) => {
    const hex = grid.getHex({ col, row: 1 });
    if (!hex) throw new Error("Missing fixture tile");
    return hex;
  };
  /** Check casting at the pointer and aiming at the hit fighter independently. */
  const check = (action: CombatAction, fighterId: string, pointerCol?: number) => {
    const fighter = battle.usersState.find((user) => user.userId === fighterId)!;
    const info = {
      user: battle.usersState.find((user) => user.userId === "actor")!,
      battle,
      action,
      grid,
      target: tile(pointerCol ?? fighter.longitude),
      timeDiff: 0,
    };
    return {
      valid: validateActionTarget(info).isValid,
      aims: actionAimsAtFighter(info, fighterId),
    };
  };
  /** Whether the action aims at the fighter when the tapped tile is another one. */
  const aimsFromTile = (action: CombatAction, fighterId: string, col: number) =>
    actionAimsAtFighter(
      {
        user: battle.usersState.find((user) => user.userId === "actor")!,
        battle,
        action,
        grid,
        target: tile(col),
        timeDiff: 0,
      },
      fighterId,
    );
  /** Why a tap with the action on the column did nothing, judged by the hit fighter. */
  const reachMiss = (action: CombatAction, col: number, fighterId?: string) =>
    getReachMiss(
      {
        user: battle.usersState.find((user) => user.userId === "actor")!,
        battle,
        action,
        grid,
        target: tile(col),
        timeDiff: 0,
      },
      fighterId,
    );
  return { check, aimsFromTile, reachMiss };
};

const heal = makeCombatAction({
  id: "heal",
  name: "Heal",
  target: "CHARACTER",
  method: "SINGLE",
  range: 1,
  actionCostPerc: 50,
  effects: [HealTag.parse({ power: 10, calculation: "static", rounds: 0 })],
});
const selfBuff = makeCombatAction({
  id: "self-buff",
  name: "Self buff",
  target: "SELF",
  method: "SINGLE",
  range: 0,
  actionCostPerc: 50,
  effects: [HealTag.parse({ power: 10, calculation: "static", rounds: 0 })],
});
const strike = makeCombatAction({
  id: "strike",
  name: "Strike",
  target: "OPPONENT",
  method: "SINGLE",
  range: 3,
  actionCostPerc: 50,
  effects: [DamageTag.parse({ power: 10, calculation: "static", rounds: 0 })],
});

describe("actionAimsAtFighter", () => {
  it("matches validation while the actor can act", () => {
    const { check } = scenario(100);
    expect(check(heal, "actor")).toEqual({ valid: true, aims: true });
    expect(check(heal, "ally")).toEqual({ valid: true, aims: true });
    expect(check(strike, "enemy")).toEqual({ valid: true, aims: true });
  });

  it("aims on the actor's turn without the action points for it", () => {
    const { check } = scenario(30);
    expect(check(heal, "actor")).toEqual({ valid: false, aims: true });
    expect(check(heal, "ally")).toEqual({ valid: false, aims: true });
    expect(check(selfBuff, "actor")).toEqual({ valid: false, aims: true });
  });

  it("aims on the actor's turn while the action cools down", () => {
    const { check } = scenario(100);
    const cooling = { ...heal, cooldown: 3, lastUsedRound: 2 };
    expect(check(cooling, "ally")).toEqual({ valid: false, aims: true });
  });

  it("aims at nothing outside the actor's turn", () => {
    const { check } = scenario(100, "enemy");
    expect(check(heal, "actor")).toEqual({ valid: false, aims: false });
    expect(check(heal, "ally")).toEqual({ valid: false, aims: false });
  });

  it("does not aim at a fighter the action cannot target", () => {
    const { check } = scenario(100);
    expect(check(strike, "ally")).toEqual({ valid: false, aims: false });
    expect(check(selfBuff, "ally")).toEqual({ valid: false, aims: false });
    expect(check(heal, "distant")).toEqual({ valid: false, aims: false });
  });

  it("judges the fighter's own tile, not the tile under the tap", () => {
    const { aimsFromTile } = scenario(30);
    expect(aimsFromTile(selfBuff, "actor", 2)).toBe(true);
    expect(aimsFromTile(heal, "distant", 2)).toBe(false);
  });

  it("validates the pointer tile separately when the hit sprite stands out of reach", () => {
    const { check } = scenario(100);
    // The heal lands on the ally's tile; the sprite hit is a teammate out of its reach.
    expect(check(heal, "distant", 2)).toEqual({ valid: true, aims: false });
    expect(check(heal, "distant", 4)).toEqual({ valid: false, aims: false });
  });
});

describe("getReachMiss", () => {
  const jab = { ...strike, id: "jab", name: "Jab", range: 1 };

  it("names the reach and the distance of a fighter beyond it", () => {
    const { reachMiss } = scenario(100);
    expect(reachMiss(jab, 3, "enemy")).toEqual({
      range: 1,
      distance: 2,
      fighterName: "enemy",
    });
    expect(reachMiss(jab, 4, "distant")).toMatchObject({ range: 1, distance: 3 });
  });

  it("names the distance of an empty tile beyond reach", () => {
    const { reachMiss } = scenario(100);
    expect(reachMiss(jab, 4)).toEqual({
      range: 1,
      distance: 3,
      fighterName: undefined,
    });
  });

  it("stays quiet within reach", () => {
    const { reachMiss } = scenario(100);
    expect(reachMiss(jab, 2, "ally")).toBeUndefined();
    expect(reachMiss(strike, 3, "enemy")).toBeUndefined();
  });

  it("judges a tapped fighter by where it stands, not the tile under the tap", () => {
    const { reachMiss } = scenario(100);
    // A tall sprite drawn over a tile in reach is still out of reach.
    expect(reachMiss(jab, 2, "enemy")).toMatchObject({ distance: 2 });
    expect(reachMiss(jab, 4, "ally")).toBeUndefined();
  });

  it("leaves taps the actor cannot act on to other feedback", () => {
    expect(scenario(100, "enemy").reachMiss(jab, 3, "enemy")).toBeUndefined();
    expect(scenario(30).reachMiss(jab, 3, "enemy")).toBeUndefined();
    const cooling = { ...jab, cooldown: 3, lastUsedRound: 2 };
    expect(scenario(100).reachMiss(cooling, 3, "enemy")).toBeUndefined();
  });

  it("names a reach of the actor's own tile", () => {
    const { reachMiss } = scenario(100);
    expect(reachMiss(selfBuff, 3, "enemy")).toMatchObject({ range: 0, distance: 2 });
  });

  it("ignores actions whose reach is not limited", () => {
    const { reachMiss } = scenario(100);
    expect(
      reachMiss({ ...strike, method: "ALL", range: 1 }, 4, "distant"),
    ).toBeUndefined();
  });
});
