import { describe, expect, it } from "bun:test";
import { ElementNames, MAX_ACTIVITY_REDUCTION_PERCENT } from "@/drizzle/constants";
import { damageDerivedTagTypes } from "@/libs/combat/constants";
import { getEffectPower } from "@/libs/combat/power";
import { heal } from "@/libs/combat/tags";
import type { Consequence } from "@/libs/combat/types";
import {
  asUserItem,
  type ComparedItem,
  compareItems,
  compareUserItems,
  type DetailedItem,
  effectLabel,
  effectRows,
  effectText,
  fortificationRows,
  itemDetailRows,
  mealEffectRows,
  passiveGearEffects,
  shortDifferences,
  shownEffectRows,
  userItemEffectRows,
  wornComparisons,
} from "@/libs/itemStats";
import { KESSEN_PACK_IDS } from "@/libs/kessen/packs";
import { literalType } from "@/validators/base";
import type { ZodAllTags } from "@/validators/combat";
import { AllTags, activityBonusTypes, isActivityBonus } from "@/validators/combat";
import {
  REWARD_CHOICE_AMOUNT_FIELDS,
  REWARD_CHOICE_CONTENT_FIELDS,
} from "@/validators/rewards";
import { makeBattleUser, makeEffect } from "../setup/combat";

const tag = (fields: Record<string, unknown>) => fields as unknown as ZodAllTags;
const damage = (power: number, powerPerLevel = 0) =>
  tag({ type: "damage", power, powerPerLevel, calculation: "formula" });
const item = (effects: ZodAllTags[], extra: Record<string, number> = {}) => ({
  effects,
  level: 1,
  actionCostPerc: 40,
  range: 2,
  cooldown: 2,
  chakraCost: 0,
  staminaCost: 0,
  ...extra,
});

describe("effectLabel", () => {
  it("names effects in words", () => {
    expect(effectLabel("damage")).toBe("Damage");
    expect(effectLabel("increasedamagegiven")).toBe("Increase damage given");
    expect(effectLabel("stunprevent")).toBe("Stun prevention");
    expect(effectLabel("noncombatconsumereward")).toBe("Rewards on use");
    expect(effectLabel("elementaldamage")).toBe("Elemental damage");
  });
});

describe("effectRows", () => {
  it("shows power at the item's level, with the tag's explanation", () => {
    const [row] = effectRows([damage(20, 0.5)], 4);
    expect(row?.stat).toBe("Damage");
    expect(row?.power).toBe(22);
    expect(row?.unit).toBe("power");
    expect(row?.description.length).toBeGreaterThan(0);
  });
});

describe("activity bonuses", () => {
  it.each([...activityBonusTypes])(
    "explains %s to the player, not the editor",
    (type) => {
      const [row] = effectRows([tag({ type, power: 5 })], 0);
      expect(row?.description).toContain("together with your bloodline, skills");
      expect(row?.description).not.toMatch(/power|units/);
    },
  );
});

describe("shownEffectRows", () => {
  it.each([
    ["WEAPON", "blade", ["20%, 3 rounds"]],
    ["MEAL", "ramen", ["20%"]],
    ["MATERIAL", "ore", []],
    ["CONSUMABLE", KESSEN_PACK_IDS.paper, []],
  ])("shows of a %s what its card does", (itemType, id, values) => {
    const owned = asUserItem({
      ...item([tag({ type: "increasedamagegiven", power: 20, rounds: 3 })]),
      id,
      itemType,
      maxDurability: 0,
    }) as unknown as Parameters<typeof shownEffectRows>[0];
    expect(shownEffectRows(owned).map(({ value }) => value)).toEqual(
      values.map((value) => `+${value}`),
    );
  });
});

describe("mealEffectRows", () => {
  const texts = (fields: Record<string, unknown>) =>
    mealEffectRows([
      tag({ powerPerLevel: 0, rounds: 10, target: "SELF", ...fields }),
    ]).map(({ stat, value, description }) => [stat, value, description]);

  it.each([
    {
      fields: { type: "increaseregeneration", power: 30, calculation: "percentage" },
      row: ["Regeneration", "+30%", "Out of battle"],
    },
    {
      fields: { type: "increaseregeneration", power: 10, calculation: "static" },
      row: ["Regeneration", "+10", "Out of battle"],
    },
    {
      fields: { type: "increasedamagegiven", power: 2.5, calculation: "percentage" },
      row: ["Damage given", "+2.5%", "In battle"],
    },
    {
      fields: { type: "decreasedamagetaken", power: 5, calculation: "percentage" },
      row: ["Damage taken", "\u22125%", "In battle"],
    },
    {
      fields: {
        type: "increasepotency",
        power: 5,
        calculation: "percentage",
        affectedTag: "increasedamagegiven",
        affectedElements: ["Ice", "None"],
      },
      row: [
        "Potency",
        "+5%",
        "For increase damage given effects of your Ice or non-elemental jutsu",
      ],
    },
  ])("names $row", ({ fields, row }) => {
    expect(texts(fields)).toEqual([[...row]]);
  });

  it("leaves out an effect without power, such as pet food's", () => {
    expect(texts({ type: "increaseregeneration", power: 0 })).toEqual([]);
  });

  it("says what a crafting meal shortens and what it does not", () => {
    expect(
      texts({ type: "decreasecraftingtime", power: 10, calculation: "percentage" }),
    ).toEqual([
      [
        "Faster crafting",
        "10%",
        `Items you start crafting take less time, up to ${MAX_ACTIVITY_REDUCTION_PERCENT}% together with your bloodline, skills, gear and meal. Imbuing is not faster`,
      ],
    ]);
  });
});

describe("compareItems", () => {
  const percent = (type: string, power: number, extra: Record<string, unknown> = {}) =>
    tag({ type, power, powerPerLevel: 0, calculation: "percentage", ...extra });

  it("gives both values of effects and of the costs that differ", () => {
    expect(
      compareItems(
        item([damage(20)], { actionCostPerc: 30, chakraCost: 40, staminaCost: 40 }),
        item([damage(24)], { chakraCost: 50, staminaCost: 50 }),
      ),
    ).toEqual([
      {
        key: "damage-0",
        label: "Damage",
        value: "20",
        worn: "24",
        change: "changed",
        tone: "worse",
      },
      {
        key: "actionCostPerc",
        label: "Action cost",
        value: "30%",
        worn: "40%",
        change: "changed",
        tone: "better",
      },
      {
        key: "poolCost",
        label: "Chakra and stamina",
        value: "40 each",
        worn: "50 each",
        change: "changed",
        tone: "better",
      },
    ]);
  });

  it("reads plain and elemental damage as one stat", () => {
    const fire = tag({
      type: "damage",
      power: 27,
      calculation: "formula",
      elements: ["Fire"],
    });
    const elemental = tag({
      type: "elementaldamage",
      power: 25,
      calculation: "formula",
    });
    expect(compareItems(item([fire]), item([elemental]))).toEqual([
      {
        key: "damage-0",
        label: "Damage",
        value: "27 Fire",
        worn: "25 Elemental",
        change: "changed",
        tone: "better",
      },
    ]);
  });

  it("keeps a damage amount apart from a count of elements", () => {
    const [stat] = compareItems(
      item([
        tag({
          type: "damage",
          power: 24,
          calculation: "formula",
          elements: ["Fire", "Wind", "Ice", "Wood", "Lava"],
        }),
      ]),
      item([damage(22)]),
    );
    expect(stat?.value).toBe("24 in 5 elements");
  });

  it("lists effects only one of the two items has, equal ones included", () => {
    const result = compareItems(
      item([damage(20), percent("afterburn", 15, { rounds: 2 })]),
      item([damage(20), percent("increasepoolcost", 60, { rounds: 2 })]),
    );
    expect(
      result.map(({ label, value, worn, change }) => [label, value, worn, change]),
    ).toEqual([
      ["Damage", "20", "20", "same"],
      ["Afterburn", "15%, 2 rounds", null, "gained"],
      ["Pool cost", null, "+60%, 2 rounds", "lost"],
    ]);
  });

  it("says whose stat a used item changes", () => {
    const weaken = percent("decreasedamagegiven", 25);
    const weapon = { itemType: "WEAPON", target: "OPPONENT" };
    const [used] = effectRows([weaken], 1, weapon);
    const [worn] = effectRows([weaken], 1, { itemType: "ARMOR", target: "OPPONENT" });
    const [own] = effectRows(
      [percent("increasedamagegiven", 25, { target: "SELF" })],
      1,
      weapon,
    );
    expect([used?.stat, used?.value]).toEqual(["Opponent's damage given", "\u221225%"]);
    expect(worn?.stat).toBe("Damage given");
    expect([own?.stat, own?.value]).toEqual(["Damage given", "+25%"]);
  });

  it("spells out equal amounts that apply to different things", () => {
    const given = (elements: string[]) =>
      percent("increasedamagegiven", 5, { elements });
    const [stat] = compareItems(
      item([given(["Fire", "Wind", "Ice", "Wood"])]),
      item([given(["Fire", "Wind", "Ice", "Lava"])]),
    );
    expect(stat?.change).toBe("changed");
    expect(stat?.value).toContain("Wood");
    expect(stat?.worn).toContain("Lava");
  });

  it("stands beside nothing when no item is worn", () => {
    expect(compareItems(item([damage(20)]), undefined)).toEqual([
      {
        key: "damage-0",
        label: "Damage",
        value: "20",
        worn: null,
        change: "gained",
        tone: "better",
      },
    ]);
  });
});

describe("comparing worn gear", () => {
  it.each(["ARMOR", "ACCESSORY", "KEYSTONE"])(
    "leaves out what only using an item costs: %s",
    (itemType) => {
      const piece = (over: Partial<ComparedItem>) => ({
        ...item([]),
        itemType,
        battleUsageType: "BOTH" as const,
        ...over,
      });
      const stats = compareItems(
        piece({ cooldown: 10, actionCostPerc: 60, range: 3, chakraCost: 5 }),
        piece({ battleUsageType: "PVE" }),
      );
      expect(stats.map(({ key }) => key)).toEqual(["battleUsageType"]);
    },
  );
});

describe("whether a change helps the player", () => {
  const percent = (type: string, power: number, extra: Record<string, unknown> = {}) =>
    tag({ type, power, powerPerLevel: 0, calculation: "percentage", ...extra });
  const weapon = (...effects: ZodAllTags[]) => ({
    ...item(effects),
    itemType: "WEAPON",
    target: "OPPONENT",
  });
  const armor = (...effects: ZodAllTags[]) => ({
    ...item(effects),
    itemType: "ARMOR",
    target: "SELF",
  });
  const tones = (...args: Parameters<typeof compareItems>) =>
    compareItems(...args).map(({ label, tone }) => [label, tone]);

  it("reads more range and lower costs as better", () => {
    expect(
      tones(
        { ...weapon(), range: 4, cooldown: 6, actionCostPerc: 60 },
        { ...weapon(), range: 3, cooldown: 3, actionCostPerc: 40 },
      ),
    ).toEqual([
      ["Action cost", "worse"],
      ["Range", "better"],
      ["Cooldown", "worse"],
    ]);
  });

  it.each(["ARMOR", "ACCESSORY", "KEYSTONE"] as const)(
    "compares no use costs with %s, whichever of the two is worn",
    (itemType) => {
      const used = { ...weapon(), range: 4, cooldown: 6, battleUsageType: "BOTH" };
      const passive = {
        ...used,
        itemType,
        actionCostPerc: 60,
        range: 1,
        cooldown: 0,
        chakraCost: 5,
        healthCost: 5,
        battleUsageType: "PVE",
      };
      const labels = (...pair: object[]) =>
        tones(...(pair as unknown as Parameters<typeof compareItems>)).map(
          ([label]) => label,
        );
      expect(labels(used, passive)).toEqual(["Battle type"]);
      expect(labels(passive, used)).toEqual(["Battle type"]);
    },
  );

  it("goes by whom an effect lands on, not by the bigger number", () => {
    const poolCost = (power: number, target = "INHERIT") =>
      percent("increasepoolcost", power, { target });
    // Costlier for the wearer, but costlier for the opponent a weapon hits.
    expect(tones(armor(poolCost(20)), armor(poolCost(10)))[0]?.[1]).toBe("worse");
    expect(tones(weapon(poolCost(20)), weapon(poolCost(10)))[0]?.[1]).toBe("better");
    expect(
      tones(weapon(poolCost(20, "SELF")), weapon(poolCost(10, "SELF")))[0]?.[1],
    ).toBe("worse");
  });

  it("turns around for what is lost", () => {
    expect(
      tones(
        armor(),
        armor(percent("decreasedamagetaken", 5), percent("increasedamagetaken", 5)),
      ).map(([, tone]) => tone),
    ).toEqual(["worse", "better"]);
  });

  it("stays silent where power and duration disagree or the effect is a matter of play", () => {
    const taken = (power: number, rounds: number, extra = {}) =>
      percent("decreasedamagetaken", power, { rounds, ...extra });
    expect(tones(armor(taken(10, 2)), armor(taken(5, 4)))[0]?.[1]).toBeUndefined();
    expect(tones(armor(taken(5, 4)), armor(taken(5, 2)))[0]?.[1]).toBe("better");
    expect(
      tones(
        armor(taken(10, 2, { elements: ["Fire"] })),
        armor(taken(5, 2, { elements: ["Ice"] })),
      )[0]?.[1],
    ).toBeUndefined();
    expect(tones(armor(percent("increaseaggro", 5)), armor())[0]?.[1]).toBeUndefined();
    expect(
      tones(
        { ...weapon(percent("stun", 5)), target: "CHARACTER" },
        { ...weapon(), target: "CHARACTER" },
      )[0]?.[1],
    ).toBeUndefined();
  });
});

describe("shortDifferences", () => {
  const stat = (key: string, change: "same" | "gained" | "lost") => ({
    key,
    label: key,
    value: "1",
    worn: "1",
    change,
  });

  it("keeps a loss among the lines shown and counts the rest", () => {
    const { shown, more } = shortDifferences([
      stat("same", "same"),
      stat("a", "gained"),
      stat("b", "gained"),
      stat("c", "gained"),
      stat("d", "gained"),
      stat("loss", "lost"),
    ]);
    expect(shown.map(({ key }) => key)).toEqual(["a", "b", "loss"]);
    expect(more).toBe(2);
  });

  it("shows nothing for equal items", () => {
    expect(shortDifferences([stat("same", "same")])).toEqual({ shown: [], more: 0 });
  });
});

describe("passiveGearEffects", () => {
  const reduce = tag({
    type: "decreasedamagetaken",
    power: 10,
    powerPerLevel: 0,
    rounds: 10,
    calculation: "percentage",
  });
  const worn = (
    equipped: string,
    itemType: string,
    effects: ZodAllTags[],
    extra: Record<string, unknown> = {},
  ) =>
    ({
      equipped,
      level: 1,
      durability: 100,
      experience: 0,
      imbuements: [],
      item: { itemType, effects, bloodlineId: null, canBeImbued: false, ...extra },
    }) as never;
  const slots = [
    { slot: "CHEST" as const, label: "Chest" },
    { slot: "HAND_1" as const, label: "Hand 1" },
    { slot: "KEYSTONE" as const, label: "Keystone" },
    { slot: "ITEM_1" as const, label: "Pouch 1" },
    { slot: "ITEM_2" as const, label: "Pouch 2" },
  ];

  it("lists armour, accessory and keystone passives, never weapon attacks or consumables", () => {
    const rows = passiveGearEffects(
      [
        worn("CHEST", "ARMOR", [reduce]),
        worn("HAND_1", "WEAPON", [damage(20)]),
        worn("KEYSTONE", "KEYSTONE", [reduce]),
        worn("ITEM_1", "CONSUMABLE", [
          tag({ type: "heal", power: 10, calculation: "percentage" }),
        ]),
        worn("ITEM_2", "ARMOR", [reduce]),
      ],
      slots,
      null,
    );
    expect(rows.map((row) => row.slot)).toEqual(["Chest", "Keystone", "Pouch 2"]);
  });

  it("leaves out activity bonuses and bloodline gear the wearer cannot use", () => {
    const hunting = tag({
      type: "increasehuntingyield",
      power: 1,
      calculation: "static",
    });
    const rows = passiveGearEffects(
      [
        worn("CHEST", "ARMOR", [reduce, hunting]),
        worn("KEYSTONE", "KEYSTONE", [reduce], { bloodlineId: "uchiha" }),
      ],
      slots,
      "hyuga",
    );
    expect(rows).toHaveLength(1);
    expect(rows[0]?.type).toBe("decreasedamagetaken");
  });
});

describe("wornComparisons", () => {
  const owned = (id: string, itemType: string, slot: string, equipped = "NONE") =>
    ({
      id,
      equipped,
      level: 1,
      durability: 100,
      experience: 0,
      imbuements: [],
      item: {
        itemType,
        slot,
        effects: [damage(10)],
        actionCostPerc: 40,
        range: 2,
        cooldown: 2,
        chakraCost: 0,
        staminaCost: 0,
        healthCost: 0,
        chakraCostReducePerLvl: 0,
        staminaCostReducePerLvl: 0,
        healthCostReducePerLvl: 0,
      },
    }) as never;

  it("counts costs at each item's level", () => {
    const costing = (cost: number, reducePerLevel: number, level: number) =>
      asUserItem(
        {
          itemType: "WEAPON",
          maxDurability: 80,
          effects: [],
          actionCostPerc: 40,
          range: 2,
          cooldown: 2,
          chakraCost: cost,
          staminaCost: cost,
          healthCost: 0,
          chakraCostReducePerLvl: reducePerLevel,
          staminaCostReducePerLvl: reducePerLevel,
          healthCostReducePerLvl: 0,
        },
        { level },
      ) as unknown as Parameters<typeof compareUserItems>[0];
    const costs = (
      next: ReturnType<typeof costing>,
      worn: ReturnType<typeof costing>,
    ) =>
      compareUserItems(next, worn).map(({ value, worn: other, tone }) => [
        value,
        other,
        tone,
      ]);
    expect(costs(costing(50, 40, 1), costing(40, 0, 1))).toEqual([
      ["10 each", "40 each", "better"],
    ]);
    // Never below nothing, and without the rounding errors of fractions.
    expect(costs(costing(50, 40, 5), costing(1, 0.1, 3))).toEqual([
      ["None", "0.7 each", "better"],
    ]);
  });

  it("counts finished imbuements of both items, as battles do", () => {
    const imbued = (power: number, crystals: ZodAllTags[]) => {
      const copy = owned("sword", "WEAPON", "HAND") as Parameters<
        typeof compareUserItems
      >[0];
      return {
        ...copy,
        item: { ...copy.item, effects: [damage(power)], canBeImbued: true },
        imbuements: crystals.map((effect) => ({
          craftingFinishedAt: null as Date | null,
          item: { effects: [effect] },
        })),
      };
    };
    const compare = (...items: Parameters<typeof compareUserItems>) =>
      compareUserItems(...items).map(({ value, worn, tone }) => [value, worn, tone]);
    const fire = tag({ type: "damage", power: 15, elements: ["Fire"] });
    const worn = imbued(20, [fire]);
    expect(compare(imbued(22, []), worn)).toEqual([
      ["22", "20", "better"],
      [null, "15 Fire", "worse"],
    ]);
    expect(compare(imbued(20, [fire]), imbued(20, []))).toEqual([
      ["20", "20", undefined],
      ["15 Fire", null, "better"],
    ]);
    // Own effects only: imbuements are listed under their own names.
    expect(userItemEffectRows(worn).map(({ value }) => value)).toEqual(["20"]);
    // Those still being made, or on an item that no longer allows them, do nothing.
    const [crystal] = worn.imbuements;
    const unfinished = {
      ...worn,
      imbuements: [{ ...crystal!, craftingFinishedAt: new Date(Date.now() + 60_000) }],
    };
    const refused = { ...worn, item: { ...worn.item, canBeImbued: false } };
    for (const other of [unfinished, refused])
      expect(compare(imbued(22, []), other)).toEqual([["22", "20", "better"]]);
  });

  it("compares equipment with what it would replace, and nothing else", () => {
    const worn = owned("kunai", "WEAPON", "THROWN", "THROWN");
    const carried = [worn];
    expect(wornComparisons(owned("knife", "WEAPON", "THROWN"), carried)).toHaveLength(
      1,
    );
    // A thrown consumable fits the same slot but is used up, not worn.
    expect(wornComparisons(owned("bomb", "CONSUMABLE", "THROWN"), carried)).toEqual([]);
    // Worn gear summarises itself without a comparison.
    expect(wornComparisons(worn, carried)).toEqual([]);
  });

  it("offers both hands while either holds something", () => {
    const sword = owned("sword", "WEAPON", "HAND");
    expect(wornComparisons(sword, [])).toEqual([]);
    const compared = wornComparisons(sword, [
      owned("staff", "WEAPON", "HAND", "HAND_1"),
    ]);
    expect(compared.map(({ slot, worn }) => [slot, !!worn])).toEqual([
      ["HAND_1", true],
      ["HAND_2", false],
    ]);
  });
});

describe("every effect type", () => {
  const schemas = AllTags.options.map((option) => option.unwrap());
  const types = schemas.map(literalType);
  /** Everything the item card says about an effect of a weapon aimed at an opponent. */
  const textOf = (fields: Record<string, unknown>) => {
    const [row] = effectRows([tag(fields)], 1, {
      itemType: "WEAPON",
      target: "OPPONENT",
    });
    const { title, text } = effectText(row!);
    return `${title}: ${text}`;
  };

  it("has a name in words", () => {
    const unnamed = types.filter(
      (type) =>
        !ONE_WORD_TYPES.includes(type) &&
        effectLabel(type).toLowerCase().replaceAll(" ", "") === type &&
        !effectLabel(type).includes(" "),
    );
    expect(unnamed).toEqual([]);
  });

  it("says something else as soon as one of its settings changes", () => {
    const silent = schemas.flatMap((schema) => {
      const type = literalType(schema);
      return Object.keys(schema.shape).flatMap((field) => {
        if (UNSAID_FIELDS.includes(field)) return [];
        if (UNSAID_BY_TYPE[field]?.(type)) return [];
        const values = FIELD_VALUES[field];
        if (!values) return [`${type}.${field} has no example`];
        // Some settings count only while an effect lasts, but not every effect can.
        const lasting = schema.safeParse({ type, rounds: 3 }).success
          ? { rounds: 3 }
          : {};
        const texts = values
          .map((value) => ({
            type,
            ...lasting,
            ...FIELD_CONTEXT[field],
            [field]: value,
          }))
          .filter((fields) => schema.safeParse(fields).success)
          .map(textOf);
        if (texts.length === 0) return [`${type}.${field} has no valid example`];
        // A setting with a single possible value has nothing to tell apart.
        return new Set(texts).size === texts.length ? [] : [`${type}.${field}`];
      });
    });
    expect(silent).toEqual([]);
  }, 20_000);

  it("says that damage grows with generals only where it does, and never with elements", () => {
    const hit = {
      type: "damage",
      power: 27,
      elements: ["Fire"],
      generalTypes: ["Highest"],
    };
    const grows = "scales with your highest general";
    expect(textOf({ ...hit, calculation: "formula" })).toEndWith(`, ${grows}`);
    for (const type of ["damage", "pierce", "elementaldamage"])
      for (const calculation of ["static", "percentage"]) {
        const text = textOf({ ...hit, type, calculation });
        expect(text).toContain("A fixed amount");
        expect(text).not.toContain("scales with");
        // Battles take the number as points either way.
        expect(text).not.toContain("%");
      }
  });

  it("names generals and elements only as limits that battles apply", () => {
    const scope = { power: 20, elements: ["Fire"], generalTypes: ["Speed"], rounds: 1 };
    const limitsOf = (type: string) =>
      ["Fire", "Speed"].filter((name) => textOf({ type, ...scope }).includes(name));
    for (const type of ["afterburn", "lifesteal", "recoil", "absorb", "reflect"])
      expect([type, limitsOf(type)]).toEqual([type, ["Speed"]]);
    for (const type of ["parry", "wound", "increasestat", "decreasestat"])
      expect([type, limitsOf(type)]).toEqual([type, ["Speed"]]);
    for (const type of ["increasedamagegiven", "timecompression", "timedilation"])
      expect([type, limitsOf(type)]).toEqual([type, ["Fire"]]);
    for (const type of ["rob", "redirection"])
      expect([type, limitsOf(type)]).toEqual([type, []]);
    expect(limitsOf("weakness")).toEqual(["Fire", "Speed"]);
  });

  it("names hits without an element as the limit they are", () => {
    const given = (elements: string[]) => ({
      type: "increasedamagegiven",
      power: 10,
      calculation: "percentage",
      elements,
    });
    expect(textOf(given(["None"]))).toContain("+10% for non-elemental: ");
    expect(textOf(given(["None"]))).toEndWith(", for non-elemental");
    expect(textOf(given(["None", "Fire"]))).toContain("for non-elemental and Fire");
    const [stat] = compareItems(item([tag(given(["None"]))]), item([tag(given([]))]));
    expect(stat?.change).toBe("changed");
    // Every element still leaves out the hits that have none.
    const elemental = ElementNames.filter((name) => name !== "None");
    expect(textOf(given(elemental))).toContain(`+10% for ${elemental.length} elements`);
    expect(textOf(given([...ElementNames]))).toContain("damage given +10%: ");
    // Damage that names no element has none anyway.
    const hit = { type: "damage", power: 20 };
    expect(textOf({ ...hit, elements: ["None"] })).toBe(textOf(hit));
  });

  it("mentions later rounds only where they deal something else", () => {
    const burn = { type: "damage", power: 20, rounds: 3 };
    const text = textOf({ ...burn, residualModifier: 1 });
    // Battles take 0 as not set.
    expect(textOf({ ...burn, residualModifier: 0 })).toBe(text);
    expect(textOf({ ...burn, residualModifier: 0.5 })).toContain(
      "Later rounds deal 50%",
    );
  });

  it("explains effects that upgrades raise above what can be authored", () => {
    const fortified = asUserItem(
      {
        maxDurability: 80,
        effects: [
          tag({ type: "finalstand", power: 100, rounds: 1, fortifyId: "a" }),
          tag({ type: "swap", power: 100, fortifyId: "b" }),
        ],
      },
      {
        fortification: {
          a: { type: "finalstand", level: 2, failures: 0 },
          b: { type: "swap", level: 1, failures: 0 },
        },
      },
    ) as unknown as Parameters<typeof userItemEffectRows>[0];
    const [finalStand, swap] = userItemEffectRows(fortified);
    expect(finalStand?.value).toBe("100%, 1 round");
    expect(finalStand?.description).not.toBe("");
    expect(swap?.value).toStartWith("100%");
  });

  it("ends percentages and chances where battles do", () => {
    const fields = { power: 200, calculation: "percentage", rounds: 5 } as const;
    const applied = getEffectPower(makeEffect("increasedamagetaken", fields));
    const taken = (power: number, powerPerLevel = 0) =>
      tag({ type: "increasedamagetaken", ...fields, power, powerPerLevel });
    const foe = { itemType: "WEAPON", target: "OPPONENT" };
    const [row] = effectRows([taken(200)], 1, foe);
    expect([row?.stat, row?.value]).toEqual([
      "Opponent's damage taken",
      `+${applied}%, 5 rounds`,
    ]);
    const [stat] = compareItems(
      { ...item([taken(102, 1)]), ...foe },
      { ...item([taken(100)]), ...foe },
    );
    expect([stat?.change, stat?.tone]).toEqual(["same", undefined]);
    const [damageRow] = effectRows(
      [tag({ type: "damage", power: 150, calculation: "percentage" })],
      1,
    );
    expect(damageRow?.power).toBe(100);
    // Chances end there too when stored as plain power; amounts and regeneration do not.
    expect(textOf({ type: "stun", power: 130, calculation: "static" })).toStartWith(
      "Stun 100%",
    );
    expect(textOf({ type: "damage", power: 130, calculation: "static" })).toStartWith(
      "Damage 130",
    );
    expect(
      textOf({ type: "increaseregeneration", power: 150, calculation: "percentage" }),
    ).toContain("150%");
  });

  it("reads percentages and chances as such", () => {
    expect(textOf({ type: "stun", power: 40, apReduction: 20 })).toStartWith(
      "Stun 40%, \u221220 AP",
    );
    expect(textOf({ type: "shield", power: 100, health: 1500, rounds: 2 })).toStartWith(
      "Shield 100%, 1,500 health, 2 rounds",
    );
    for (const type of ["timecompression", "timedilation"])
      expect(textOf({ type, power: 30, calculation: "static", rounds: 1 })).toContain(
        "30%, 1 round",
      );
  });

  it("gives flat heals in the points they heal, in and outside battle", () => {
    const fields = {
      type: "heal" as const,
      power: 100,
      calculation: "static" as const,
      poolsAffected: ["Health" as const],
      rounds: 0,
    };
    const consequences = new Map<string, Consequence>();
    const effect = makeEffect("heal", fields, { isNew: true, castThisRound: true });
    heal(effect, [], makeBattleUser("target"), consequences, 1);
    const inBattle = consequences.get(effect.id)?.heal_hp?.toLocaleString();
    const outside = fields.power;
    const healText = (extra: object, use: object) => {
      const [row] = effectRows([tag({ ...fields, ...extra })], 1, use);
      const { title, text } = effectText(row!);
      return `${title}: ${text}`;
    };
    for (const itemType of ["WEAPON", "ARMOR", "CRYSTAL", "CONSUMABLE"]) {
      const text = healText({}, { itemType });
      expect(text).toStartWith(`Heal ${inBattle} health: `);
      expect(text.includes(`Outside battle it heals ${outside}`)).toBe(
        itemType === "CONSUMABLE",
      );
    }
    const potion = { itemType: "CONSUMABLE" };
    const notInBattle = healText({}, { ...potion, preventBattleUsage: true });
    expect(notInBattle).toStartWith(`Heal ${outside} health: `);
    expect(notInBattle).not.toContain("Outside battle");
    // Worn gear and crystals act in battle whatever the flag says.
    for (const itemType of ["ARMOR", "ACCESSORY", "KEYSTONE", "CRYSTAL"])
      expect(healText({}, { itemType, preventBattleUsage: true })).toStartWith(
        `Heal ${inBattle} health: `,
      );
    // Battles and consumption take a heal without a calculation as flat.
    expect(healText({ calculation: undefined }, potion)).toBe(healText({}, potion));
    expect(healText({ calculation: "percentage" }, potion)).toStartWith(
      "Heal 100% health: ",
    );
    expect(healText({ powerPerLevel: 0.5 }, { itemType: "WEAPON" })).toContain(
      "+5 per level",
    );
  });

  it("measures poison by what the target spends, whatever pools are stored", () => {
    const poison = (poolsAffected: string[]) =>
      tag({ type: "poison", power: 45, rounds: 2, poolsAffected });
    const [stat] = compareItems(
      item([poison(["Health", "Chakra", "Stamina"])]),
      item([poison(["Chakra"])]),
    );
    expect([stat?.value, stat?.worn, stat?.change]).toEqual([
      "45% of chakra and stamina spent, 2 rounds",
      "45% of chakra and stamina spent, 2 rounds",
      "same",
    ]);
  });

  it("leaves out a power that battles never read", () => {
    const immunity = (power: number, rounds = 2) =>
      tag({ type: "immunity", power, powerPerLevel: 1, blocks: "buffprevent", rounds });
    const compare = (next: ZodAllTags, worn: ZodAllTags) =>
      compareItems(
        { ...item([next]), itemType: "ARMOR" },
        { ...item([worn]), itemType: "ARMOR" },
      ).map(({ value, change, tone }) => [value, change, tone]);
    expect(compare(immunity(100), immunity(50))).toEqual([
      ["2 rounds", "same", undefined],
    ]);
    expect(compare(immunity(50, 3), immunity(100))).toEqual([
      ["3 rounds", "changed", "better"],
    ]);
    for (const type of ["move", "activatesagemode"])
      expect(textOf({ type, power: 37 })).not.toContain("37");
  });

  it("names the element elemental damage takes from the viewer", () => {
    const [row] = effectRows([tag({ type: "elementaldamage", power: 10 })], 1);
    expect(effectText(row!, "Wind").text).toContain("Yours is Wind");
    expect(effectText(row!).text).not.toContain("Yours");
  });

  it("gives a cache's odds and a reward's amounts", () => {
    const cache = textOf({
      type: "noncombatconsumereward",
      rewardMode: "weightedCache",
      weightedCache: {
        version: 1,
        displayName: "Hunter cache",
        rolls: [
          { count: 1, probability: 7500 },
          { count: 2, probability: 2500 },
        ],
        tiers: [
          {
            name: "Common",
            probability: 10000,
            entries: [{ items: [{ itemId: "hide", quantity: 1 }] }],
          },
        ],
      },
    });
    expect(cache).toContain("Hunter cache");
    expect(cache).toContain("1 draw at 75% and 2 draws at 25%");
  });
});

describe("whom an effect touches", () => {
  const explain = (
    fields: Record<string, unknown>,
    use?: Parameters<typeof effectRows>[2],
  ) => effectText(effectRows([tag({ power: 10, ...fields })], 1, use)[0]!).text;
  const given = { type: "increasedamagegiven", calculation: "percentage" };

  it.each([
    [{ itemType: "ARMOR", target: "SELF" }, "INHERIT", "You deal more damage"],
    // Worn gear acts on its wearer, whatever target it is stored with.
    [{ itemType: "ARMOR", target: "OTHER_USER" }, "INHERIT", "You deal more damage"],
    [{ itemType: "CONSUMABLE", target: "SELF" }, "INHERIT", "You deal more damage"],
    [{ itemType: "WEAPON", target: "OPPONENT" }, "SELF", "You deal more damage"],
    [
      { itemType: "WEAPON", target: "OPPONENT" },
      "INHERIT",
      "The opponent deals more damage",
    ],
    [
      { itemType: "CONSUMABLE", target: "OTHER_USER" },
      undefined,
      "The opponent deals more damage",
    ],
    [
      { itemType: "WEAPON", target: "CHARACTER" },
      "INHERIT",
      "The target deals more damage",
    ],
    [
      { itemType: "CONSUMABLE", target: "GROUND" },
      "INHERIT",
      "The target deals more damage",
    ],
    [undefined, "INHERIT", "The target deals more damage"],
    [
      { itemType: "CRYSTAL", target: "CHARACTER", crystalTargetTypes: "ARMOR" },
      "INHERIT",
      "You deal more damage",
    ],
    [
      { itemType: "CRYSTAL", target: "CHARACTER", crystalTargetTypes: "WEAPON" },
      "INHERIT",
      "The target deals more damage",
    ],
  ])("names the bearer for %o with target %s", (use, target, sentence) => {
    expect(explain({ ...given, target }, use)).toBe(sentence);
  });

  it("goes by the side an effect is limited to", () => {
    const anyone = { itemType: "CONSUMABLE", target: "CHARACTER" };
    expect(explain({ ...given, friendlyFire: "ENEMIES" }, anyone)).toStartWith(
      "The opponent",
    );
    const other = { itemType: "CONSUMABLE", target: "OTHER_USER" };
    expect(explain({ ...given, friendlyFire: "FRIENDLY" }, other)).toStartWith(
      "The target",
    );
  });

  it("names the stats that change, and an amount of nothing as such", () => {
    const armor = { itemType: "ARMOR" };
    const stat = { type: "increasestat", calculation: "percentage" };
    const [row] = effectRows([tag({ ...stat, power: 15, direction: "offence" })], 1);
    expect(row?.value).toBe("+15% for offence");
    expect(explain({ ...stat, direction: "offence" }, armor)).toBe(
      "You have higher offence",
    );
    expect(
      explain({ ...stat, direction: "none", generalTypes: ["Speed"] }, armor),
    ).toBe("You have higher Speed");
    const highest = { ...stat, direction: "none", generalTypes: ["Highest"] };
    expect(explain(highest, armor)).toBe("Your highest general is higher");
    const weapon = { itemType: "WEAPON", target: "OPPONENT" };
    expect(explain({ ...highest, type: "decreasestat" }, weapon)).toBe(
      "The opponent's highest general is lower",
    );
    const mixed = { ...highest, generalTypes: ["Highest", "Speed"] };
    expect(explain(mixed, armor)).toBe(
      "You have higher Speed, and your highest general is higher",
    );
    expect(explain({ ...mixed, type: "decreasestat", direction: "both" }, weapon)).toBe(
      "The opponent has lower offence and defence and Speed, and the opponent's highest general is lower",
    );
    expect(explain({ ...given, power: 0 }, armor)).toBe("Changes nothing");
  });

  it("says which effects a potency covers and whose they are", () => {
    const potency = { type: "increasepotency", rounds: 3, affectedTag: ["damage"] };
    expect(
      explain({ ...potency, affectedElements: ["Fire"] }, { itemType: "ARMOR" }),
    ).toBe("Strengthens damage effects of your Fire jutsu");
    expect(
      explain(
        { ...potency, type: "decreasepotency", affectedTag: ["all"] },
        { itemType: "WEAPON", target: "OPPONENT" },
      ),
    ).toBe("Weakens all effects of the opponent's jutsu");
  });

  it("says which way a redirection moves, and what immunity is against", () => {
    const weapon = { itemType: "WEAPON", target: "OPPONENT" };
    expect(explain({ type: "redirection", direction: "push" }, weapon)).toContain(
      "Pushes the target away",
    );
    expect(
      explain({ type: "immunity", blocks: "stunprevent" }, { itemType: "ARMOR" }),
    ).toBe("Grants immunity to stun prevention");
  });
});

describe("what opening an item gives", () => {
  const gives = (fields: Record<string, unknown>) =>
    effectText(
      effectRows([tag({ type: "noncombatconsumereward", power: 100, ...fields })], 1, {
        itemType: "CONSUMABLE",
        target: "SELF",
      })[0]!,
    );

  it("adds up a reward in one sentence", () => {
    expect(
      gives({
        reward_money: 25000,
        reward_reputation: 1,
        reward_jutsus: ["a"],
        reward_exp: 5000,
      }),
    ).toEqual({
      title: "Rewards on use",
      text: "Gives 1 jutsu, 25,000 ryo, 5,000 experience, and 1 reputation point",
    });
  });

  it("tells sure items from possible ones", () => {
    expect(
      gives({
        reward_money: 500,
        reward_items: [
          { ids: ["a"], number: 100, quantity: 1 },
          { ids: ["b"], number: 50, quantity: 10 },
          { ids: ["b"], number: 25, quantity: 20 },
          { ids: ["c"], number: 5, quantity: 1 },
        ],
      }).text,
    ).toBe("Gives 1 item, 500 ryo, and a chance at 2 kinds of items");
  });

  it("names a companion", () => {
    expect(gives({ reward_pets: ["fox"] }).text).toBe("Gives a companion");
    expect(gives({ reward_pets: ["fox"], reward_money: 500 }).text).toBe(
      "Gives a companion and 500 ryo",
    );
  });

  it("gives a sure number of draws without a percentage", () => {
    const text = gives({
      rewardMode: "weightedCache",
      weightedCache: {
        ...cacheOf("Skyglass Coffer", 5000),
        rolls: [{ count: 2, probability: 10000 }],
      },
    }).text;
    expect(text).toBe("Skyglass Coffer gives 2 draws");
  });
});

describe("comparing settings beside the power", () => {
  it("does not call shields of different health the same", () => {
    const shield = (health: number) =>
      tag({ type: "shield", power: 100, health, rounds: 3 });
    const [stat] = compareItems(item([shield(500)]), item([shield(300)]));
    expect([stat?.value, stat?.worn, stat?.change]).toEqual([
      "100%, 500 health, 3 rounds",
      "100%, 300 health, 3 rounds",
      "changed",
    ]);
  });

  it("spells out only what sets two equal values apart, in a player's words", () => {
    const highest = { type: "elementaldamage", power: 25, generalTypes: ["Highest"] };
    const [stat] = compareItems(
      item([tag({ ...highest, allowBloodlineDamageIncrease: false })]),
      item([tag(highest)]),
    );
    expect([stat?.value, stat?.worn]).toEqual([
      "25 Elemental, bloodlines do not raise it",
      "25 Elemental",
    ]);
    const [other] = compareItems(
      item([tag(highest)]),
      item([tag({ ...highest, generalTypes: ["Speed"] })]),
    );
    expect([other?.value, other?.worn]).toEqual([
      "25 Elemental for your highest general",
      "25 Elemental for Speed",
    ]);
  });

  it("does not rank a fixed amount against damage that grows with stats", () => {
    const fixed = tag({ type: "damage", power: 30, calculation: "static" });
    const [stat] = compareItems(item([fixed]), item([damage(20)]));
    expect(stat?.change).toBe("changed");
    expect(stat?.tone).toBeUndefined();
  });

  it("spells out growth per level when the values are equal now", () => {
    const [stat] = compareItems(item([damage(20, 0.5)]), item([damage(20.3, 0.2)]));
    expect(stat?.change).toBe("changed");
    expect(stat?.value).toContain("+0.5 per level");
    expect(stat?.worn).toContain("+0.2 per level");
  });
});

describe("itemDetailRows", () => {
  const catalogue = (fields: Partial<DetailedItem> = {}) =>
    ({
      itemType: "WEAPON",
      slot: "HAND",
      target: "OPPONENT",
      method: "SINGLE",
      range: 2,
      cooldown: 1,
      chakraCost: 0,
      staminaCost: 0,
      healthCost: 0,
      actionCostPerc: 40,
      chakraCostReducePerLvl: 0,
      staminaCostReducePerLvl: 0,
      healthCostReducePerLvl: 0,
      battleUsageType: "BOTH",
      xpToLevel: 0,
      requiredLevel: 1,
      canBeImbued: false,
      maxImbueNumber: 1,
      stackSize: 1,
      effects: [],
      isFarmFertilizer: false,
      ...fields,
    }) as DetailedItem;
  const rowsOf = (...args: Parameters<typeof itemDetailRows>) =>
    Object.fromEntries(
      itemDetailRows(...args).map(({ label, value }) => [label, value]),
    );

  it("gives goods no battle rows, whatever type they are stored as", () => {
    const effects = [{ type: "heal" }] as never;
    for (const good of [
      { itemType: "OTHER" as const },
      { itemType: "CONSUMABLE" as const, effects, isFarmFertilizer: true },
    ]) {
      const labels = Object.keys(rowsOf(catalogue(good)));
      expect(labels).not.toContain("Target");
      expect(labels).not.toContain("Battle type");
    }
    expect(rowsOf(catalogue({ itemType: "OTHER", effects }))).toHaveProperty("Target");
  });

  it("lists what an item asks for, with names for ids", () => {
    const rows = rowsOf(
      catalogue({
        requiredLevel: 30,
        bloodlineId: "b1",
        requiredSkillId: "s1",
        requiredBukijutsuMastery: 1500,
        requiredStrength: 200,
      }),
      { bloodline: "Lava Release" },
    );
    expect(rows).toMatchObject({
      "Req. level": "30",
      "Req. bloodline": "Lava Release",
      "Req. skill": "s1",
      "Req. Bukijutsu Mastery": "1,500",
    });
    // General stats count only for an item that another evolves into.
    expect(rows).not.toHaveProperty("To evolve: Strength");
    expect(
      rowsOf(catalogue({ parentItemId: "p", requiredStrength: 200 })),
    ).toMatchObject({ "To evolve: Strength": "200", "Evolved form": "Yes" });
  });

  it("gives costs at the level of the copy, as new where none is given", () => {
    const costly = catalogue({ chakraCost: 50, chakraCostReducePerLvl: 20 });
    expect(rowsOf(costly)).toMatchObject({
      "Chakra cost": "30",
      "Chakra cost per level": "\u221220",
    });
    expect(rowsOf(costly, {}, 3)["Chakra cost"]).toBe("None");
  });

  it("says what can be done with it, and leaves out what does not apply", () => {
    const rows = rowsOf(
      catalogue({ destroyOnUse: true, canBeTraded: true, canBeCrafted: true }),
    );
    expect(rows).toMatchObject({
      Target: "Opponent",
      Method: "Single target",
      "Battle type": "PVP & PVE",
      "Used up on use": "Yes",
      Tradeable: "Yes",
      "Comes from": "Crafting",
    });
    expect(rows).not.toHaveProperty("Max imbues");
    expect(rows).not.toHaveProperty("Chakra cost");
    expect(rowsOf(catalogue({ canBeImbued: true }))["Max imbues"]).toBe("1");
  });

  it("names what it evolves into, and prices only what the shop sells", () => {
    const sold = { inShop: true, cost: 1500, repsCost: 0, purchaseLimitPeriod: "NONE" };
    const rowsFor = (fields: object) =>
      rowsOf(catalogue({ ...sold, ...fields } as never), {
        evolutions: ["Storm Heart"],
      });
    expect(rowsFor({})).toMatchObject({
      "Evolves into": "Storm Heart",
      "Shop price": "1,500 ryo",
    });
    for (const unsold of [
      { inShop: false },
      { parentItemId: "p" },
      { expireFromStoreAt: "2020-01-01" },
    ])
      expect(rowsFor(unsold)).not.toHaveProperty("Shop price");
  });

  it("keeps battle rows off materials", () => {
    const rows = rowsOf(
      catalogue({ itemType: "MATERIAL", slot: "NONE", stackSize: 50 }),
    );
    expect(rows).toEqual({ "Stack size": "50", Tradeable: "No" });
  });

  it("keeps battle rows off what is never used in battle, and says when it is barred", () => {
    expect(rowsOf(catalogue({ itemType: "COSMETIC", slot: "LEGS" }))).toEqual({
      Slot: "Legs",
      Tradeable: "No",
    });
    expect(rowsOf(catalogue({ itemType: "CRYSTAL", slot: "NONE" }))).toEqual({
      Tradeable: "No",
    });
    const barred = { slot: "ITEM", xpToLevel: 100, preventBattleUsage: true } as const;
    expect(rowsOf(catalogue({ ...barred, itemType: "CONSUMABLE" }))).toEqual({
      "Battle type": "Not usable in battle",
      Slot: "Pouch",
      Tradeable: "No",
    });
    // Worn gear acts in battle whatever the flag says, without being aimed or paid for.
    const worn = rowsOf(
      catalogue({ itemType: "ARMOR", slot: "CHEST", preventBattleUsage: true }),
    );
    expect(worn).toMatchObject({ "Battle type": "PVP & PVE", Slot: "Chest" });
    for (const label of ["Target", "Method", "Range", "Action cost"])
      expect(worn).not.toHaveProperty(label);
  });
});

describe("fortified copies", () => {
  const sword = {
    maxDurability: 80,
    effects: [tag({ type: "damage", power: 20, fortifyId: "edge" })],
  };

  it("list the upgrades of a fortified copy", () => {
    const fortification = {
      edge: { type: "damage", level: 2, failures: 1 },
      gone: { type: "heal", level: 1, failures: 0 },
    };
    expect(fortificationRows(asUserItem(sword, { fortification }))).toEqual([
      { label: "Fortified damage", value: "+2, 1 failed try" },
      { label: "Fortified heal", value: "+1, not in use" },
    ]);
  });

  it("tell upgrades of two effects of one kind apart", () => {
    const twin = {
      maxDurability: 80,
      effects: [
        tag({ type: "damage", power: 20, elements: ["Fire"], fortifyId: "a" }),
        tag({ type: "damage", power: 10, fortifyId: "b" }),
      ],
    };
    const fortification = {
      b: { type: "damage", level: 1, failures: 0 },
      a: { type: "damage", level: 2, failures: 0 },
    };
    expect(fortificationRows(asUserItem(twin, { fortification }))).toEqual([
      { label: "Fortified damage (11)", value: "+1" },
      { label: "Fortified damage (22 Fire)", value: "+2" },
    ]);
    const { a } = fortification;
    expect(fortificationRows(asUserItem(twin, { fortification: { a } }))).toEqual([
      { label: "Fortified damage (22 Fire)", value: "+2" },
    ]);
  });
});

/** Types whose name is a single word already. */
const ONE_WORD_TYPES = [
  "absorb",
  "barrier",
  "clear",
  "cleanse",
  "clone",
  "damage",
  "copy",
  "mirror",
  "pierce",
  "flee",
  "heal",
  "lifesteal",
  "vamp",
  "consume",
  "siphon",
  "disarm",
  "drain",
  "poison",
  "shield",
  "move",
  "curse",
  "parry",
  "reflect",
  "wound",
  "diffuse",
  "recoil",
  "afterburn",
  "rob",
  "repair",
  "seal",
  "stealth",
  "immunity",
  "stun",
  "puppet",
  "summon",
  "visual",
  "weakness",
  "unknown",
  "redirection",
  "swap",
];

/** Settings for the battlefield's looks and the editor, which no item card has shown. */
const UNSAID_FIELDS = [
  "type",
  "description",
  "fortifyId",
  "fortifyEnabled",
  "staticAssetPath",
  "staticAnimation",
  "appearAnimation",
  "disappearAnimation",
  "hitAnimation",
  "appearSfx",
  "disappearSfx",
  "appearSfxPrimary",
  "disappearSfxPrimary",
  "instant",
  "timeTracker",
  "coordinateTargeting",
  "friendlyFire",
  "dmgModifier",
  "curHealth",
  "maxHealth",
  "absorbPercentage",
  "aiId",
  "playerControlled",
  "items",
  "jutsus",
  "jutsuIds",
  "skillId",
  "questId",
  "variantId",
  "reward_pets",
  "reward_hunter_items_ids",
  "reward_gathering_items_ids",
  "projectileAnimation",
  "animationScale",
  "projectileScale",
  "animationOffsetY",
  "groundStyle",
  "groundOpacity",
  "groundFeather",
];

const hasOnlyNamedPower = (type: string) =>
  [
    "activatesagemode",
    "immunity",
    "injectjutsus",
    "move",
    "noncombatconsumereward",
    "noncombatgainskill",
    "noncombatquest",
    "unlockitemvariant",
    "unlockrecipe",
    "visual",
  ].includes(type);

/** Their power is a chance under either calculation. */
const TEMPORAL_TYPES = ["timecompression", "timedilation"];

/** Settings that mean nothing for some types. */
const UNSAID_BY_TYPE: Record<string, (type: string) => boolean> = {
  power: hasOnlyNamedPower,
  powerPerLevel: hasOnlyNamedPower,
  direction: (type) => !["increasestat", "decreasestat", "redirection"].includes(type),
  // Bonuses and permanent grants have no duration.
  rounds: (type) =>
    isActivityBonus({ type }) ||
    ["increasejutsuslots", "increasepetslots"].includes(type),
  // Battles take damage as points whether stored as such or as a percentage; that only
  // damage by formula grows with generals has a test of its own.
  calculation: (type) =>
    ["damage", "elementaldamage", "pierce"].includes(type) ||
    TEMPORAL_TYPES.includes(type),
  // Stored with these, but never read in battle.
  generalTypes: (type) => ["rob", "redirection", ...TEMPORAL_TYPES].includes(type),
  elements: (type) =>
    ["rob", "redirection", "increasestat", "decreasestat"].includes(type) ||
    damageDerivedTagTypes.includes(type),
  // Poison goes by the chakra and stamina the target spends.
  poolsAffected: (type) => type === "poison",
  // Vamp heals whoever deals the damage, wherever the effect itself lands.
  target: (type) => type === "vamp",
  // Only a bloodline roll reads its rank.
  rank: (type) => type !== "rollbloodline",
};

/** Settings another one brings to bear. */
const FIELD_CONTEXT: Record<string, Record<string, unknown>> = {
  // Below 100, where growth still adds to a percentage.
  powerPerLevel: { power: 1 },
  affectedElements: { affectedTag: ["none"] },
  weightedCache: { rewardMode: "weightedCache" },
  // A promotion needs both its mastery and its rank.
  reward_mastery_stat: { reward_mastery_rank: "NOVICE" },
  reward_mastery_rank: { reward_mastery_stat: "ninjutsuMastery" },
};

const cacheOf = (displayName: string, chance: number) => ({
  version: 1,
  displayName,
  rolls: [
    { count: 1, probability: chance },
    { count: 2, probability: 10000 - chance },
  ],
  tiers: [
    {
      name: "Common",
      probability: 10000,
      entries: [{ items: [{ itemId: "hide", quantity: 1 }] }],
    },
  ],
});

const AMOUNTS = [0, 200, 300];
const NAME_LISTS = [[], ["a"], ["a", "b"]];
const GENERALS = [["Strength"], ["Speed"], ["Highest", "Speed"]];
const ELEMENTS = [
  [],
  ["Fire"],
  ["Fire", "None"],
  ["Wind", "Ice", "Wood", "Lava"],
  ["Wind", "Ice", "Wood", "Dust"],
];

/** Values that a card must tell apart. */
const FIELD_VALUES: Record<string, unknown[]> = {
  power: [2, 3],
  powerPerLevel: [0, 0.5],
  rounds: [0, 2, 3],
  target: ["INHERIT", "SELF", "COORDINATES"],
  calculation: ["static", "percentage", "formula"],
  affectedTag: [["all"], ["damage"], ["damage", "heal"]],
  affectedElements: [["Fire"], ["Fire", "Wind"]],
  aggroMode: ["ENMITY", "GENERATION"],
  poolsAffected: [["Health"], ["Chakra", "Stamina"], ["Health", "Chakra", "Stamina"]],
  direction: ["offence", "defence", "both", "none", "push", "pull"],
  masteryTypes: [
    ["Ninjutsu"],
    ["Ninjutsu", "Genjutsu", "Taijutsu", "Sage"],
    ["Ninjutsu", "Genjutsu", "Taijutsu", "Bukijutsu"],
  ],
  actionsAffected: [[], ["move"], ["basicAttack", "move"]],
  generalTypes: GENERALS,
  elements: ELEMENTS,
  residualModifier: [1, 0.5],
  allowBloodlineDamageIncrease: [true, false],
  allowBloodlineDamageDecrease: [true, false],
  shieldRounds: [2, 3],
  delayRounds: [2, 3],
  apControl: [20, 50],
  apReduction: [10, 20],
  damageBonusPercent: [0, 10, 20],
  health: [100, 200],
  aiHp: [1000, 2000],
  robPercentage: [5, 10],
  blocks: ["buffprevent", "stunprevent"],
  rank: ["D", "S"],
  itemIds: [["a"], ["a", "b"]],
  rewardMode: ["standard"],
  reward_mastery_stat: ["None", "ninjutsuMastery", "genjutsuMastery"],
  reward_mastery_rank: ["NONE", "NOVICE", "ADEPT"],
  weightedCache: [cacheOf("A", 5000), cacheOf("B", 5000), cacheOf("B", 2500)],
  reward_items: [[], [{ ids: ["a"], number: 1 }]],
  reward_rank: ["NONE", "GENIN", "CHUNIN"],
  reward_village_membership: ["NONE", "SHIROHANA", "HYORIN"],
  reward_hunter_items: [false, true],
  reward_gathering_items: [false, true],
  ...Object.fromEntries(REWARD_CHOICE_AMOUNT_FIELDS.map((field) => [field, AMOUNTS])),
  ...Object.fromEntries(
    REWARD_CHOICE_CONTENT_FIELDS.filter((field) => field !== "reward_items").map(
      (field) => [field, NAME_LISTS],
    ),
  ),
};

it("counts an item that is not owned as new, or with the state of the copy on offer", () => {
  const sword = { maxDurability: 80 };
  expect(asUserItem(sword)).toMatchObject({ level: 1, durability: 80 });
  expect(asUserItem(sword, { level: 7, durability: 12 })).toMatchObject({
    level: 7,
    durability: 12,
  });
});
