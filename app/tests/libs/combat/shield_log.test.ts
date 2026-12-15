import { expect, it } from "bun:test";
import { applyEffects } from "@/libs/combat/process";
import { makeBattleUser, makeCompleteBattle, makeEffect } from "../../setup/combat";

const shield = (id: string, hp: number) =>
  makeEffect(
    "shield",
    { power: hp, health: hp, rounds: 3 },
    {
      id,
      creatorId: "defender",
      targetId: "defender",
      targetType: "user",
      createdRound: 1,
      isNew: false,
      castThisRound: false,
    },
  );

const hit = (id: string, damage: number) =>
  makeEffect(
    "damage",
    { power: damage, calculation: "static", rounds: 0 },
    {
      id,
      creatorId: "attacker",
      targetId: "defender",
      targetType: "user",
      isNew: true,
      createdRound: 3,
      fromType: "jutsu",
    },
  );

it("announces a depleted shield once, not again on the holder's next action", () => {
  const first = applyEffects(
    makeCompleteBattle({
      round: 3,
      usersState: [
        makeBattleUser("attacker", { curHealth: 10000, maxHealth: 10000 }),
        makeBattleUser("defender", { curHealth: 10000, maxHealth: 10000 }),
      ],
      usersEffects: [shield("shield-a", 45), shield("shield-b", 49), hit("hit", 1000)],
    }),
    "attacker",
  );
  const destroyed = first.actionEffects.filter((effect) =>
    effect.txt.endsWith("damage and is destroyed"),
  );
  expect(destroyed.map((effect) => effect.txt)).toEqual([
    "defender's shield absorbs 45.00 damage and is destroyed",
    "defender's shield absorbs 49.00 damage and is destroyed",
  ]);

  // The shield holder's next action resolves their effects again.
  const next = applyEffects({ ...first.newBattle, round: 4 }, "defender");
  expect(
    next.actionEffects.filter((effect) => effect.txt.includes("shield was destroyed")),
  ).toEqual([]);
  expect(next.newBattle.usersEffects.some((effect) => effect.type === "shield")).toBe(
    false,
  );
});

it("still reports a shield emptied without an absorption line", () => {
  const empty = { ...shield("shield-empty", 50), power: 0 };
  const { actionEffects } = applyEffects(
    makeCompleteBattle({
      round: 3,
      usersState: [
        makeBattleUser("attacker", { curHealth: 10000, maxHealth: 10000 }),
        makeBattleUser("defender", { curHealth: 10000, maxHealth: 10000 }),
      ],
      usersEffects: [empty],
    }),
    "defender",
  );
  expect(actionEffects.map((effect) => effect.txt)).toContain(
    "defender's shield was destroyed",
  );
});
