import { describe, expect, it } from "bun:test";
import type { AttackTarget } from "@/drizzle/constants";
import type { Jutsu } from "@/drizzle/schema";
import { userJutsuToAction } from "@/libs/combat/actions";
import { getEffectPower } from "@/libs/combat/power";
import type { BattleUserJutsu, UserEffect } from "@/libs/combat/types";
import {
  compareJutsuLevels,
  getJutsuEffectGroups,
  getJutsuGroupEffectTypes,
  getJutsuShortLine,
  JUTSU_EFFECT_GROUPS,
  JUTSU_EFFECTS,
} from "@/libs/jutsuDisplay";
import { tagTypes, type ZodAllTags } from "@/validators/combat";
import { makeCompleteBattle, makeJutsu, makeTag } from "../setup/combat";

const jutsuWith = (
  effects: ZodAllTags[],
  target: AttackTarget = "OPPONENT",
  overrides: Partial<Jutsu> = {},
) => makeJutsu({ effects, target, ...overrides });

const rowsOf = (jutsu: Jutsu, from: number, to: number | null) =>
  compareJutsuLevels(jutsu, from, to).map(({ label, from: a, to: b, tone }) => [
    label,
    a,
    b,
    tone,
  ]);

describe("the groups of an effect", () => {
  it("covers every effect type, with a reason where none of the groups fits", () => {
    expect(Object.keys(JUTSU_EFFECTS).sort()).toEqual([...tagTypes].sort());
    for (const effect of Object.values(JUTSU_EFFECTS)) {
      if (effect.group === null) expect(effect.reason.length).toBeGreaterThan(0);
      else expect(JUTSU_EFFECT_GROUPS).toContain(effect.group);
    }
  });

  it("lists the groups of all effects once, in the order of the strip", () => {
    const jutsu = jutsuWith([
      makeTag("stun"),
      makeTag("shield", { target: "SELF" }),
      makeTag("damage"),
      makeTag("pierce"),
      makeTag("move"),
    ]);
    expect(getJutsuEffectGroups(jutsu)).toEqual(["Damage", "Guard", "Control"]);
  });

  it.each([
    ["recoil on the opponent", "recoil", "INHERIT", "OPPONENT", ["Weaken"]],
    ["recoil on yourself", "recoil", "SELF", "OPPONENT", []],
    ["recoil of a jutsu used on yourself", "recoil", "INHERIT", "SELF", []],
    ["a buff on yourself", "increasestat", "SELF", "OPPONENT", ["Boost"]],
    ["a buff on an ally", "increasestat", "INHERIT", "ALLY", ["Boost"]],
    ["a buff on the opponent", "increasestat", "INHERIT", "OPPONENT", []],
    ["a buff on anyone", "increasestat", "INHERIT", "OTHER_USER", ["Boost"]],
    ["a debuff on anyone", "decreasestat", "INHERIT", "CHARACTER", ["Weaken"]],
    ["damage to yourself", "damage", "SELF", "OPPONENT", []],
    ["damage on the ground", "damage", "INHERIT", "EMPTY_GROUND", ["Damage"]],
    ["a summon", "summon", "INHERIT", "EMPTY_GROUND", ["Summon"]],
  ] as const)("reads %s", (_name, type, target, jutsuTarget, groups) => {
    const effect = makeTag(type, { target });
    expect(getJutsuEffectGroups(jutsuWith([effect], jutsuTarget))).toEqual([...groups]);
  });

  it("follows who an area effect spares", () => {
    const onGround = (friendlyFire: "ENEMIES" | "FRIENDLY") =>
      getJutsuEffectGroups(
        jutsuWith([makeTag("increaseheal", { friendlyFire })], "EMPTY_GROUND"),
      );
    expect(onGround("FRIENDLY")).toEqual(["Guard"]);
    expect(onGround("ENEMIES")).toEqual([]);
    // Summons carry the setting for what they do, not for whom they help.
    const summon = makeTag("summon", { friendlyFire: "ENEMIES" });
    expect(getJutsuEffectGroups(jutsuWith([summon], "EMPTY_GROUND"))).toEqual([
      "Summon",
    ]);
  });

  it("ignores stored effects of an unknown type", () => {
    const unknown = { type: "gone" } as unknown as ZodAllTags;
    const jutsu = jutsuWith([unknown, makeTag("damage")]);
    expect(getJutsuEffectGroups(jutsu)).toEqual(["Damage"]);
    expect(getJutsuShortLine(jutsu)).toBe("Damage");
    expect(compareJutsuLevels(jutsu, 1, 2)).toHaveLength(1);
  });

  it("names the effect types of a group for the server's effect filter", () => {
    expect(getJutsuGroupEffectTypes("Summon").sort()).toEqual(["clone", "summon"]);
    expect(getJutsuGroupEffectTypes("Damage")).toContain("pierce");
    expect(
      JUTSU_EFFECT_GROUPS.flatMap(getJutsuGroupEffectTypes).every((type) =>
        tagTypes.includes(type),
      ),
    ).toBe(true);
  });
});

describe("the short line of a tile", () => {
  const line = (...types: ZodAllTags["type"][]) =>
    getJutsuShortLine(
      jutsuWith(
        types.map((type) => makeTag(type)),
        "OTHER_USER",
      ),
    );

  it("names as many different effects as fit, then counts the rest", () => {
    expect(line("damage")).toBe("Damage");
    expect(line("damage", "heal")).toBe("Damage, Heal");
    expect(line("damage", "increasedamagetaken", "stun")).toBe("Damage +2");
    expect(line("pierce", "reflect")).toBe("Pierce +1");
  });

  it("says the same word once", () => {
    expect(line("damage", "damage")).toBe("Damage");
    expect(line("damage", "elementaldamage", "heal")).toBe("Damage, Heal");
  });

  it("puts what works against the player last", () => {
    const jutsu = jutsuWith([
      makeTag("recoil", { target: "SELF" }),
      makeTag("damage"),
      makeTag("stun"),
    ]);
    expect(getJutsuShortLine(jutsu)).toBe("Damage, Stun +1");
    const drawback = jutsuWith([makeTag("recoil", { target: "SELF" })]);
    expect(getJutsuShortLine(drawback)).toBe("Drawback");
  });

  it("is empty when the jutsu does nothing", () => {
    expect(line()).toBe("");
    expect(line("visual")).toBe("");
  });

  it("has a readable word that fits for every effect that shows in battle", () => {
    for (const [type, { short }] of Object.entries(JUTSU_EFFECTS)) {
      if (short === null) continue;
      expect(short.length).toBeLessThanOrEqual(13);
      expect(short).toMatch(/^[A-Z]/);
      // Joined tag names such as "moveprevent" are no words.
      if (/^(increase|decrease)|.prevent$/.test(type))
        expect(short.toLowerCase()).not.toBe(type);
    }
  });
});

describe("comparing two levels", () => {
  const thunderboltSpear = jutsuWith(
    [
      makeTag("pierce", { power: 38, powerPerLevel: 0.4, rounds: 0 }),
      makeTag("reflect", {
        power: 25,
        powerPerLevel: 0.4,
        rounds: 2,
        target: "SELF",
      }),
    ],
    "OPPONENT",
    { chakraCost: 350, chakraCostReducePerLvl: 10, staminaCost: 80 },
  );

  it("lists effects and costs with the value at both levels", () => {
    expect(rowsOf(thunderboltSpear, 2, 4)).toEqual([
      ["Piercing damage", "38.8", "39.6", "better"],
      ["Reflect damage, 2 rounds", "25.8%", "26.6%", "better"],
      ["Chakra cost", "330", "310", "better"],
      ["Stamina cost", "80", "80", undefined],
    ]);
    expect(
      compareJutsuLevels(thunderboltSpear, 2, 4).map(({ changed }) => changed),
    ).toEqual([true, true, true, false]);
  });

  it("shows one level alone when there is nothing to compare with", () => {
    const rows = compareJutsuLevels(thunderboltSpear, 25, null);
    expect(rows.map(({ from, to, changed }) => [from, to, changed])).toEqual([
      ["48", null, false],
      ["35%", null, false],
      ["100", null, false],
      ["80", null, false],
    ]);
  });

  it("gives every row its own key and the full effect at the first level", () => {
    const twice = jutsuWith([makeTag("damage"), makeTag("damage")]);
    const rows = compareJutsuLevels(twice, 3, 4);
    expect(new Set(rows.map(({ key }) => key)).size).toBe(2);
    const [pierce] = compareJutsuLevels(thunderboltSpear, 2, 4);
    expect(pierce?.effect?.power).toBe(38.8);
    expect(pierce?.effect?.description).toBe("Deals piercing damage to target");
  });

  it("calls growth worse where the effect works against the player", () => {
    const jutsu = jutsuWith([
      makeTag("recoil", { power: 10, powerPerLevel: 0.5, target: "SELF", rounds: 2 }),
      makeTag("buffprevent", { power: 70, powerPerLevel: 1, target: "SELF" }),
    ]);
    expect(rowsOf(jutsu, 1, 3)).toEqual([
      ["Recoil on you, 2 rounds", "10.5%", "11.5%", "worse"],
      ["Stops buffs on you", "71%", "73%", "worse"],
    ]);
  });

  it("writes numbers one way, whatever the browser's language", () => {
    const original = Number.prototype.toLocaleString;
    Number.prototype.toLocaleString = function (locale = "de-DE", options) {
      return original.call(this, locale, options);
    };
    try {
      const jutsu = jutsuWith(
        [makeTag("shield", { power: 20.5, powerPerLevel: 0, health: 1500 })],
        "SELF",
        { chakraCost: 1200, chakraCostReducePerLvl: 0 },
      );
      const texts = compareJutsuLevels(jutsu, 1, 2).flatMap(({ from, to }) => [
        from,
        to,
      ]);
      expect(texts.join(" ")).toContain("1,500 health");
      expect(texts).toContain("1,200");
      expect(texts.join(" ")).not.toMatch(/1\.[25]00|20,5/);
    } finally {
      Number.prototype.toLocaleString = original;
    }
  });

  it("names whose damage changes", () => {
    const effects = [
      makeTag("increasedamagegiven", { target: "SELF", power: 20 }),
      makeTag("decreasedamagetaken", { target: "SELF", power: 20 }),
      makeTag("increasedamagetaken", { power: 20 }),
      makeTag("decreasedamagegiven", { power: 20 }),
    ];
    expect(rowsOf(jutsuWith(effects), 1, null).map(([label]) => label)).toEqual([
      "Your damage up",
      "You take less",
      "Target takes more",
      "Target deals less",
    ]);
    const [forAlly] = compareJutsuLevels(
      jutsuWith([effects[3] as ZodAllTags], "SELF"),
      1,
      null,
    );
    expect(forAlly?.label).toBe("Your damage down");
  });

  it("stops where battles cap a percentage or a chance", () => {
    const jutsu = jutsuWith([
      makeTag("stun", { power: 99.5, powerPerLevel: 0.5, apReduction: 20, rounds: 1 }),
      makeTag("increasedamagetaken", { power: 90, powerPerLevel: 1, rounds: 1 }),
    ]);
    expect(rowsOf(jutsu, 10, 11)).toEqual([
      ["Stun, 1 round", "100%, \u221220 AP", "100%, \u221220 AP", undefined],
      ["Target takes more, 1 round", "100%", "100%", undefined],
    ]);
  });

  it("shows what a shield or summon holds beside its chance", () => {
    const jutsu = jutsuWith([
      makeTag("shield", { power: 100, health: 1500, target: "SELF", rounds: 3 }),
    ]);
    expect(rowsOf(jutsu, 1, null)).toEqual([
      ["Shield, 3 rounds", "100%, 1,500 health", null, undefined],
    ]);
  });

  it("leaves out costs of zero and names a cost its level has used up", () => {
    const jutsu = jutsuWith([], "OPPONENT", {
      chakraCost: 20,
      chakraCostReducePerLvl: 10,
      healthCost: 1200,
    });
    expect(rowsOf(jutsu, 1, 2)).toEqual([
      ["Chakra cost", "10", "None", "better"],
      ["Health cost", "1,200", "1,200", undefined],
    ]);
    expect(rowsOf(jutsu, 2, 3)).toEqual([["Health cost", "1,200", "1,200", undefined]]);
  });

  it("agrees with the power and pool costs of a battle at each level", () => {
    const jutsu = makeJutsu({
      target: "OPPONENT",
      effects: thunderboltSpear.effects,
      chakraCost: 350,
      chakraCostReducePerLvl: 12.5,
      staminaCost: 90,
      staminaCostReducePerLvl: 5,
      healthCost: 40,
      healthCostReducePerLvl: 1,
    });
    const battle = makeCompleteBattle({});
    battle.extraState.jutsus = { [jutsu.id]: jutsu };
    for (const level of [1, 7, 20, 25]) {
      const action = userJutsuToAction(
        { jutsuId: jutsu.id, level } as unknown as BattleUserJutsu,
        battle,
      );
      const powers = jutsu.effects.map((effect) =>
        getEffectPower({ ...effect, level } as unknown as UserEffect),
      );
      const shown = compareJutsuLevels(jutsu, level, null).map(({ from }) =>
        from === "None" ? 0 : Number.parseFloat(from),
      );
      const costs = [action.chakraCost, action.staminaCost, action.healthCost];
      const expected = [...powers, ...costs.filter((cost) => cost > 0)];
      expect(shown).toHaveLength(expected.length);
      shown.forEach((value, index) => {
        expect(value).toBeCloseTo(expected[index] ?? Number.NaN, 2);
      });
    }
  });
});
