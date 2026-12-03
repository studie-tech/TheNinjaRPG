import { expect, it } from "bun:test";
import { applyEffects } from "@/libs/combat/process";
import { afterburn, parry, recoil, reflect, wound } from "@/libs/combat/tags";
import type { GroundEffect } from "@/libs/combat/types";
import { makeBattleUser, makeCompleteBattle, makeEffect } from "../../setup/combat";

const cases = [
  ["reflect", reflect, "orange", "defender"],
  ["parry", parry, "orange", "defender"],
  ["recoil", recoil, "orange", "attacker"],
  ["afterburn", afterburn, "pink", "defender"],
  ["wound", wound, "pink", "defender"],
] as const;

it.each(cases)(
  "colors the %s announcement and damage consistently",
  (type, handler, color, targetId) => {
    const effect = makeEffect(
      type,
      { power: 25, calculation: "percentage", rounds: 5 },
      {
        creatorId: "attacker",
        targetId,
        targetType: "user",
        createdRound: 1,
        isNew: true,
        castThisRound: true,
        timeTracker: { originalDamage: 1000 },
      },
    );
    expect(handler(effect, [], new Map(), makeBattleUser(targetId))).toMatchObject({
      color,
    });
    effect.isNew = false;
    effect.castThisRound = false;
    const damage = makeEffect(
      "damage",
      { power: 1000, calculation: "static", rounds: 0 },
      {
        id: "hit",
        creatorId: "attacker",
        targetId: "defender",
        targetType: "user",
        isNew: true,
        createdRound: 3,
        fromType: "jutsu",
      },
    );
    const { actionEffects } = applyEffects(
      makeCompleteBattle({
        round: 3,
        usersState: [makeBattleUser("attacker"), makeBattleUser("defender")],
        usersEffects: [damage, effect],
      }),
      type === "wound" ? "defender" : "attacker",
    );
    if (type === "parry") {
      expect(
        actionEffects.find((entry) => entry.txt.startsWith("Parry redirects")),
      ).toMatchObject({ color: "orange" });
    }
    const taggedDamage = actionEffects.filter((entry) =>
      entry.txt.includes(` ${type} damage`),
    );
    expect(taggedDamage).toHaveLength(1);
    expect(taggedDamage[0]).toMatchObject({
      color,
      hp: { amount: expect.any(Number) },
    });
    expect(
      actionEffects.find((entry) => /takes [\d.]+ damage$/.test(entry.txt)),
    ).toMatchObject({ color: "red" });
  },
);

it.each([...cases, ["stun", undefined, "blue", "defender"]] as const)(
  "colors %s placed on the ground like its on-person announcement",
  (type, _handler, color) => {
    const ground = makeEffect(
      type,
      type === "stun"
        ? { power: 25, rounds: 3 }
        : { power: 25, calculation: "percentage", rounds: 3 },
      {
        creatorId: "attacker",
        createdRound: 1,
        isNew: true,
        castThisRound: true,
        longitude: 4,
        latitude: 0,
      },
    ) as unknown as GroundEffect;
    const { actionEffects } = applyEffects(
      makeCompleteBattle({
        usersState: [makeBattleUser("attacker"), makeBattleUser("defender")],
        groundEffects: [ground],
      }),
      "attacker",
    );
    expect(
      actionEffects.find((entry) => entry.txt.includes("marked the ground")),
    ).toMatchObject({
      txt: `attacker marked the ground with ${type} for the next 3 rounds`,
      color,
    });
  },
);
