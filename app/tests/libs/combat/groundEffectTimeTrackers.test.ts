import { describe, expect, it } from "bun:test";
import { insertAction } from "@/libs/combat/actions";
import { maskBattle } from "@/libs/combat/masking";
import { applyEffects, expireGroundEffects } from "@/libs/combat/process";
import { move, redirection, swap } from "@/libs/combat/tags";
import type { CompleteBattle } from "@/libs/combat/types";
import { getBattleGrid } from "@/libs/combat/util";
import { DamageTag, WoundTag } from "@/validators/combat";
import {
  makeBattleUser,
  makeCombatAction,
  makeCompleteBattle,
  makeEffect,
} from "../../setup/combat";

const scenario = (radius = 0) => {
  const battle = makeCompleteBattle({
    width: 14,
    height: 10,
    round: 1,
    activeUserId: "hero",
    createdAt: new Date(0),
    updatedAt: new Date(0),
    roundStartAt: new Date(0),
    usersState: [
      makeBattleUser("hero", { longitude: 6, latitude: 4, direction: "left" }),
      makeBattleUser("first", {
        longitude: 8,
        latitude: 4,
        direction: "right",
        isAi: true,
        battleFootprintRadius: radius,
      }),
      makeBattleUser("second", { longitude: 10, latitude: 4, direction: "right" }),
    ],
  });
  const action = makeCombatAction({
    id: "ground-cast",
    target: "GROUND",
    method: "AOE_SPIRAL_SHOOT",
    range: 3,
    effects: [
      DamageTag.parse({ power: 100, calculation: "static", rounds: 3 }),
      WoundTag.parse({ power: 25, rounds: 3 }),
    ],
  });
  expect(
    insertAction({
      battle,
      grid: getBattleGrid(1, battle),
      action,
      actorId: "hero",
      longitude: 7,
      latitude: 4,
    }),
  ).toBe(true);
  const woundId = battle.groundEffects.find((effect) => effect.type === "wound")!
    .footprintEffectId!;
  battle.extraState.groundEffectTimeTrackers = {
    [woundId]: { first: { originalDamage: 100 }, second: { originalDamage: 50 } },
  };
  return { battle: applyEffects(battle, "hero").newBattle, woundId };
};

// Match the database's loss of shared references and hydration of battle clocks.
const roundTrip = (battle: CompleteBattle): CompleteBattle => {
  const parsed: CompleteBattle = JSON.parse(JSON.stringify(battle));
  parsed.createdAt = new Date(parsed.createdAt);
  parsed.updatedAt = new Date(parsed.updatedAt);
  parsed.roundStartAt = new Date(parsed.roundStartAt);
  return parsed;
};

describe("persistent ground-cast history", () => {
  it("stores each fighter's payload once and omits the cast history from responses", () => {
    const { battle } = scenario(1);
    expect(battle.groundEffects.length).toBeGreaterThan(20);
    expect(JSON.stringify(battle.groundEffects)).not.toContain("originalDamage");
    expect(JSON.stringify(battle.extraState).match(/originalDamage/g)).toHaveLength(2);
    expect(maskBattle(battle, "hero").extraState).not.toHaveProperty(
      "groundEffectTimeTrackers",
    );

    const health = battle.usersState.find((user) => user.userId === "first")!.curHealth;
    let next = applyEffects(roundTrip(battle), "first").newBattle;
    expect(next.usersState.find((user) => user.userId === "first")!.curHealth).toBe(
      health,
    );
    next.round++;
    next = applyEffects(roundTrip(next), "first").newBattle;
    // Every covered cell projects the cast tag only once onto the large fighter.
    const ordinary = scenario().battle;
    const ordinaryHealth = ordinary.usersState.find(
      (user) => user.userId === "first",
    )!.curHealth;
    ordinary.round++;
    const tick = applyEffects(roundTrip(ordinary), "first").newBattle;
    expect(
      health - next.usersState.find((user) => user.userId === "first")!.curHealth,
    ).toBe(
      ordinaryHealth -
        tick.usersState.find((user) => user.userId === "first")!.curHealth,
    );
  });

  it.each(["move", "redirection", "swap"] as const)(
    "preserves per-fighter payloads across cell expiry and %s departure/reentry",
    (method) => {
      let { battle, woundId } = scenario();
      const firstCell = battle.groundEffects.find(
        (effect) => effect.footprintEffectId === woundId,
      )!;
      firstCell.rounds = 0;
      expireGroundEffects(battle, []);
      expect(battle.groundEffects).not.toContain(firstCell);
      battle = roundTrip(battle);
      const relocate = (longitude: number, latitude: number, round: number) => {
        const target = battle.usersState.find((user) => user.userId === "first")!;
        if (method === "move") {
          move(
            makeEffect(
              "move",
              {},
              { creatorId: "first", longitude, latitude, createdRound: round },
            ),
            battle.usersEffects,
            battle.usersState,
            battle.groundEffects,
            battle,
            battle.extraState.groundEffectTimeTrackers,
          );
        } else if (method === "redirection") {
          const caster = { ...battle.usersState[0]!, longitude, latitude };
          redirection(
            battle,
            makeEffect(
              "redirection",
              { power: 10, direction: "pull", rounds: 0 },
              {
                creatorId: "hero",
                targetId: "first",
                createdRound: round,
                isNew: true,
                castThisRound: true,
              },
            ),
            battle.usersEffects,
            caster,
            target,
            battle.usersState,
            battle.groundEffects,
            battle.extraState.groundEffectTimeTrackers,
          );
        } else {
          const caster = {
            ...battle.usersState[0]!,
            longitude,
            latitude,
          };
          swap(
            battle,
            makeEffect(
              "swap",
              { power: 100, rounds: 0 },
              {
                creatorId: "hero",
                targetId: "first",
                createdRound: round,
                isNew: true,
                castThisRound: true,
              },
            ),
            battle.usersEffects,
            caster,
            target,
            battle.usersState,
            battle.groundEffects,
            battle.extraState.groundEffectTimeTrackers,
          );
        }
      };
      relocate(13, 9, 2);
      const timers = battle.extraState.groundEffectTimeTrackers![woundId]!;
      expect(timers.first).toEqual({ originalDamage: 100 });
      expect(timers.second!.originalDamage).toBe(50);
      relocate(7, 4, 3);
      expect(timers.first).toEqual({ originalDamage: 100, first: 3 });
      expect(timers.second!.originalDamage).toBe(50);

      // Dispelled cells cannot own the surviving cast's history.
      battle.groundEffects = battle.groundEffects.filter(
        (effect) => effect.footprintEffectId !== woundId || effect.longitude > 7,
      );
      battle = applyEffects(roundTrip(battle), "hero").newBattle;
      expect(
        battle.extraState.groundEffectTimeTrackers![woundId]!.first!.originalDamage,
      ).toBe(100);
      const dispelled = roundTrip(battle);
      dispelled.groundEffects = dispelled.groundEffects.filter(
        (effect) => effect.footprintEffectId !== woundId,
      );
      expect(
        applyEffects(dispelled, "hero").newBattle.extraState.groundEffectTimeTrackers,
      ).not.toHaveProperty(woundId);
      for (const effect of battle.groundEffects)
        if (effect.footprintEffectId === woundId) effect.rounds = 0;
      expireGroundEffects(battle, []);
      expect(battle.extraState.groundEffectTimeTrackers).not.toHaveProperty(woundId);
    },
  );
});
