import { describe, expect, it } from "bun:test";
import type { AttackTarget } from "@/drizzle/constants";
import type { Jutsu } from "@/drizzle/schema";
import { userJutsuToAction } from "@/libs/combat/actions";
import { getEffectPower } from "@/libs/combat/power";
import type { BattleUserJutsu, UserEffect } from "@/libs/combat/types";
import {
  compareJutsuCosts,
  compareJutsuEffects,
  fillJutsuSentence,
  getJutsuEffectGroups,
  getJutsuGroupEffectTypes,
  getJutsuSummary,
  JUTSU_EFFECT_GROUPS,
  JUTSU_EFFECTS,
  type JutsuEffectRow,
} from "@/libs/jutsuDisplay";
import { tagTypes, type ZodAllTags } from "@/validators/combat";
import { makeCompleteBattle, makeJutsu, makeTag } from "../setup/combat";

const jutsuWith = (
  effects: ZodAllTags[],
  target: AttackTarget = "OPPONENT",
  overrides: Partial<Jutsu> = {},
) => makeJutsu({ effects, target, ...overrides });

const valuesOf = (rows: Pick<JutsuEffectRow, "from" | "to" | "tone">[]) =>
  rows.map(({ from, to, tone }) => [from, to, tone]);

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
    expect(getJutsuSummary(jutsu)).toMatchObject({ word: "Damage", others: [] });
    expect(compareJutsuEffects(jutsu, 1, 2)).toHaveLength(1);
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

describe("the summary on a tile", () => {
  const summary = (...types: ZodAllTags["type"][]) =>
    getJutsuSummary(
      jutsuWith(
        types.map((type) => makeTag(type)),
        "OTHER_USER",
      ),
    );

  it("names the first effect of a group and marks each other kind once", () => {
    expect(summary("damage")).toEqual({ mark: "Damage", word: "Damage", others: [] });
    expect(summary("pierce", "reflect", "shield", "stun")).toEqual({
      mark: "Damage",
      word: "Pierce",
      others: ["Guard", "Control"],
    });
    expect(summary("move", "damage")).toMatchObject({
      word: "Damage",
      others: ["Move"],
    });
    expect(summary("rob")).toMatchObject({ mark: "Ryo" });
  });

  it("puts what works against the player last", () => {
    const recoil = makeTag("recoil", { target: "SELF" });
    expect(getJutsuSummary(jutsuWith([recoil, makeTag("damage")]))).toEqual({
      mark: "Damage",
      word: "Damage",
      others: ["Drawback"],
    });
    expect(getJutsuSummary(jutsuWith([recoil]))?.word).toBe("Drawback");
  });

  it("is missing when the jutsu does nothing", () => {
    expect(summary()).toBeUndefined();
    expect(summary("visual")).toBeUndefined();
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

describe("the sentences of the effects", () => {
  it("make a whole sentence for every effect, on the player as on a target", () => {
    for (const type of tagTypes) {
      if (type === "unknown" || JUTSU_EFFECTS[type].short === null) continue;
      for (const target of ["SELF", "INHERIT"] as const) {
        const [row] = compareJutsuEffects(jutsuWith([makeTag(type, { target })]), 1, 2);
        const text = row ? fillJutsuSentence(row) : "";
        expect(text, type).toMatch(/^[A-Z0-9].* .*[^.]$/);
        expect(text, type).not.toContain("{");
      }
    }
  });

  it("say whom an effect touches and set its strength in", () => {
    const effects = [
      makeTag("decreasedamagetaken", { target: "SELF", power: 20 }),
      makeTag("increasedamagetaken", { power: 20, rounds: 2 }),
      makeTag("recoil", { target: "SELF", power: 10 }),
      makeTag("increasestat", {
        target: "SELF",
        power: 25,
        direction: "offence",
        generalTypes: ["Strength"],
      }),
      makeTag("damage", { calculation: "static", power: 50, powerPerLevel: 0 }),
    ];
    const rows = compareJutsuEffects(jutsuWith(effects), 1, null);
    expect(
      rows.map(fillJutsuSentence).map((text) => text.replace(/[\d.]+/, "N")),
    ).toEqual([
      "You take N% less damage",
      "The target takes N% more damage",
      "You are hurt by N% of the damage you deal",
      "You have N% higher offence and Strength",
      "Deals N damage",
    ]);
    expect(rows[1]?.notes).toEqual(["For 2 rounds"]);
  });

  it("note the element, what damage follows and what is held beside the strength", () => {
    const [damage] = compareJutsuEffects(
      jutsuWith([
        makeTag("damage", {
          calculation: "formula",
          elements: ["Water", "None"],
          generalTypes: ["Strength", "Speed"],
          rounds: 1,
        }),
      ]),
      1,
      null,
    );
    expect(damage?.notes).toEqual(["Water", "Scales with Strength and Speed"]);
    const [stun] = compareJutsuEffects(
      jutsuWith([
        makeTag("stun", {
          power: 99.5,
          powerPerLevel: 0.5,
          apReduction: 20,
          rounds: 1,
        }),
      ]),
      10,
      11,
    );
    // Battles cap a chance at 100%.
    expect(stun).toMatchObject({
      from: "100%",
      to: "100%",
      changed: false,
      notes: ["\u221220 AP", "For 1 round"],
    });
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
    expect(valuesOf(compareJutsuEffects(thunderboltSpear, 2, 4))).toEqual([
      ["38.8", "39.6", "better"],
      ["25.8%", "26.6%", "better"],
    ]);
    expect(compareJutsuCosts(thunderboltSpear, 2, 4)).toMatchObject([
      { label: "Chakra", from: "330", to: "310", changed: true, tone: "better" },
      { label: "Stamina", from: "80", to: "80", changed: false, tone: undefined },
    ]);
  });

  it("shows one level alone when there is nothing to compare with", () => {
    const rows = [
      ...compareJutsuEffects(thunderboltSpear, 25, null),
      ...compareJutsuCosts(thunderboltSpear, 25, null),
    ];
    expect(rows.map(({ from, to, changed }) => [from, to, changed])).toEqual([
      ["48", null, false],
      ["35%", null, false],
      ["100", null, false],
      ["80", null, false],
    ]);
  });

  it("gives every row its own key and the full effect at the first level", () => {
    const twice = jutsuWith([makeTag("damage"), makeTag("damage")]);
    const rows = compareJutsuEffects(twice, 3, 4);
    expect(new Set(rows.map(({ key }) => key)).size).toBe(2);
    const [pierce] = compareJutsuEffects(thunderboltSpear, 2, 4);
    expect(pierce?.effect?.power).toBe(38.8);
    expect(pierce?.effect?.description).toBe("Deals piercing damage to target");
  });

  it("calls growth worse where the effect works against the player", () => {
    const jutsu = jutsuWith([
      makeTag("recoil", { power: 10, powerPerLevel: 0.5, target: "SELF", rounds: 2 }),
      makeTag("buffprevent", { power: 70, powerPerLevel: 1, target: "SELF" }),
    ]);
    expect(valuesOf(compareJutsuEffects(jutsu, 1, 3))).toEqual([
      ["10.5%", "11.5%", "worse"],
      ["71%", "73%", "worse"],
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
      const [shield] = compareJutsuEffects(jutsu, 1, 2);
      const texts = [
        shield?.from,
        ...(shield?.notes ?? []),
        ...compareJutsuCosts(jutsu, 1, 2).flatMap(({ from, to }) => [from, to]),
      ];
      expect(texts.join(" ")).toContain("1,500 health");
      expect(texts).toContain("1,200");
      expect(texts.join(" ")).not.toMatch(/1\.[25]00|20,5/);
    } finally {
      Number.prototype.toLocaleString = original;
    }
  });

  it("leaves out costs of zero and names a cost its level has used up", () => {
    const jutsu = jutsuWith([], "OPPONENT", {
      chakraCost: 20,
      chakraCostReducePerLvl: 10,
      healthCost: 1200,
    });
    expect(valuesOf(compareJutsuCosts(jutsu, 1, 2))).toEqual([
      ["10", "None", "better"],
      ["1,200", "1,200", undefined],
    ]);
    expect(compareJutsuCosts(jutsu, 2, 3).map(({ label }) => label)).toEqual([
      "Health",
    ]);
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
      const shown = [
        ...compareJutsuEffects(jutsu, level, null),
        ...compareJutsuCosts(jutsu, level, null),
      ].map(({ from }) => (from === "None" ? 0 : Number.parseFloat(from)));
      const costs = [action.chakraCost, action.staminaCost, action.healthCost];
      const expected = [...powers, ...costs.filter((cost) => cost > 0)];
      expect(shown).toHaveLength(expected.length);
      shown.forEach((value, index) => {
        expect(value).toBeCloseTo(expected[index] ?? Number.NaN, 2);
      });
    }
  });
});
