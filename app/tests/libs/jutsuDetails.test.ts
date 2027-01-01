import { describe, expect, it } from "bun:test";
import { getJutsuElements, getJutsuTransferAllowance } from "@/libs/jutsu";
import {
  getJutsuDetailRows,
  getJutsuEffectFacts,
  getJutsuKind,
  getJutsuTarget,
  getJutsuTrainingGain,
  getJutsuUse,
} from "@/libs/jutsuDetails";
import type { ZodAllTags } from "@/validators/combat";
import { makeJutsu, makeTag } from "../setup/combat";

const NAMES = { isOutlaw: false, evolutions: [] };
const rowsOf = (...args: Parameters<typeof getJutsuDetailRows>) =>
  Object.fromEntries(
    getJutsuDetailRows(...args).map(({ label, value }) => [label, value]),
  );

describe("what kind of jutsu it is", () => {
  it("names each element once, the classification first", () => {
    const jutsu = makeJutsu({
      elementClassification: "Wind",
      effects: [
        makeTag("damage", { elements: ["Fire", "Wind"] }),
        makeTag("pierce", { elements: ["None"] }),
      ],
    });
    expect(getJutsuElements(jutsu)).toEqual(["Wind", "Fire"]);
    expect(getJutsuKind({ ...jutsu, statClassification: "Ninjutsu" })).toBe(
      "Wind, Fire Ninjutsu",
    );
  });

  it("falls back to bloodline or general without a class", () => {
    const jutsu = makeJutsu({ statClassification: "None", effects: [] });
    expect(getJutsuKind({ ...jutsu, jutsuType: "BLOODLINE" })).toBe("Bloodline jutsu");
    expect(getJutsuKind({ ...jutsu, jutsuType: "NORMAL" })).toBe("General jutsu");
    const fire = { ...jutsu, elementClassification: "Fire" as const };
    expect(getJutsuKind({ ...fire, jutsuType: "NORMAL" })).toBe("Fire jutsu");
  });
});

it("says how a jutsu is used, with a range only where it leaves the player", () => {
  const jutsu = makeJutsu({
    actionCostPerc: 60,
    cooldown: 1,
    range: 4,
    target: "OTHER_USER",
  });
  expect(getJutsuUse(jutsu).map(({ value }) => value)).toEqual([
    "60 AP",
    "1 round",
    "4 tiles",
  ]);
  const reachOf = (method: typeof jutsu.method) => getJutsuTarget({ ...jutsu, method });
  expect(reachOf("SINGLE")).toEqual({ target: "Other player", reach: null });
  expect(reachOf("AOE_CIRCLE_SPAWN").reach).toBe("AoE");
  expect(reachOf("ALL").reach).toBe("All");
  // Battles give these no range, whatever is stored.
  expect(getJutsuUse({ ...jutsu, method: "ALL" })[2]?.value).toBe("All tiles");
  const onPlayer = { ...jutsu, target: "SELF", method: "SINGLE" } as const;
  expect(getJutsuUse(onPlayer).map(({ key }) => key)).toEqual(["action", "cooldown"]);
  expect(getJutsuTarget(onPlayer)).toEqual({ target: "Self", reach: null });
});

describe("everything else about a jutsu", () => {
  it("asks for the rank that its own rank needs as well", () => {
    const needs = (jutsu: Parameters<typeof makeJutsu>[0]) =>
      rowsOf(makeJutsu(jutsu), NAMES)["Required rank"];
    expect(needs({ jutsuRank: "A", requiredRank: "STUDENT" })).toBe("Chunin");
    expect(needs({ jutsuRank: "D", requiredRank: "JONIN" })).toBe("Jonin");
  });

  it("names how it reaches its targets as players and the guide do", () => {
    const method = (method: "SINGLE" | "AOE_CIRCLE_SPAWN") =>
      rowsOf(makeJutsu({ method }), NAMES).Method;
    expect(method("SINGLE")).toBe("Single target");
    expect(method("AOE_CIRCLE_SPAWN")).toBe("AoE Circle Spawn");
  });

  it("leaves out what does not apply", () => {
    const rows = rowsOf(
      makeJutsu({
        jutsuType: "SPECIAL",
        jutsuRank: "B",
        requiredRank: "CHUNIN",
        requiredStrength: 500,
      }),
      NAMES,
    );
    expect(rows).toMatchObject({
      "Jutsu type": "Special",
      "Jutsu rank": "B",
      "Required rank": "Chunin",
    });
    for (const label of [
      "Weapon",
      "Required bloodline",
      "Required activated skill",
      "Chakra cost per level",
      "Evolves into",
      // Only checked when evolving into a jutsu.
      "Strength to evolve",
    ])
      expect(rows).not.toHaveProperty(label);
  });

  it("names requirements, evolutions and how costs fall", () => {
    const jutsu = makeJutsu({
      jutsuWeapon: "FIST_WEAPON",
      bloodlineId: "blood",
      requiredSkillId: "skill",
      requiredNinjutsuMastery: 1500,
      requiredStrength: 500,
      parentJutsuId: "parent",
      chakraCostReducePerLvl: 0.5,
      battleUsageType: "BOTH",
      method: "AOE_LINE_SHOOT",
    });
    expect(
      rowsOf(jutsu, { isOutlaw: false, bloodline: "Uchiha", evolutions: ["A", "B"] }),
    ).toMatchObject({
      Weapon: "Fist weapon",
      "Battle type": "PVP & PVE",
      "Required bloodline": "Uchiha",
      // Its name is not loaded; an id says nothing to a player.
      "Required activated skill": "Not known",
      "Required Ninjutsu Mastery": (1500).toLocaleString(),
      "Strength to evolve": "500",
      "Chakra cost per level": "\u22120.5",
      Evolved: "From another jutsu",
      "Evolves into": "A, B",
    });
  });

  it("adds what the sentences leave out: the viewer's element, growth and limits", () => {
    const jutsu = makeJutsu({
      target: "OPPONENT",
      effects: [
        makeTag("elementaldamage", { power: 10, powerPerLevel: 1 }),
        makeTag("recoil", { power: 100, rounds: 1 }),
        makeTag("visual", {}),
        // Without a duration it does nothing, so it has no settings either.
        makeTag("increasestat", { rounds: 0 }),
      ],
    });
    const [damage, recoil, ...others] = getJutsuEffectFacts(jutsu, 5, "Water");
    expect(others).toEqual([]);
    expect(damage?.title).toBe("Deals elemental damage with 15 power");
    expect(damage?.text).toContain("Yours is Water");
    expect(damage?.text).toContain("+1 per level");
    expect(damage?.flags.map(({ label }) => label)).toEqual([
      "Instant",
      "Bloodline boosted",
      "Bloodline resistance",
    ]);
    expect(recoil?.text).toBe(
      "Damage over time does not count, unless it comes from the ground. Piercing damage does not count",
    );
  });
});

describe("the free transfers of a player", () => {
  const log = (day: number, change = "Used free transfer.") => ({
    changes: [change],
    createdAt: new Date(Date.UTC(2026, 0, day)),
  });

  it("counts only free ones and returns with the oldest", () => {
    const logs = [log(9), log(1, "Paid 20 reputation"), log(4)];
    expect(getJutsuTransferAllowance(logs, "NONE")).toMatchObject({
      used: 2,
      returnsAt: new Date(Date.UTC(2026, 0, 24)),
    });
    expect(logs.map(({ createdAt }) => createdAt.getUTCDate())).toEqual([9, 1, 4]);
  });

  it("waits for nothing while none is used", () => {
    expect(getJutsuTransferAllowance([], "NONE")).toMatchObject({
      used: 0,
      returnsAt: null,
    });
  });
});

describe("what training does for a jutsu", () => {
  const flat = {
    chakraCost: 0,
    staminaCost: 0,
    healthCost: 0,
    chakraCostReducePerLvl: 0,
    staminaCostReducePerLvl: 0,
    healthCostReducePerLvl: 0,
  };
  const gain = (
    effects: ZodAllTags[],
    overrides: Parameters<typeof makeJutsu>[0] = {},
  ) =>
    getJutsuTrainingGain(
      makeJutsu({ target: "OPPONENT", ...flat, ...overrides, effects }),
    );

  it.each([
    ["damage that grows", "damage", { power: 10, powerPerLevel: 0.5 }, "better"],
    ["damage that stays", "damage", { power: 10, powerPerLevel: 0 }, "same"],
    [
      "a chance that grows",
      "stun",
      { power: 50, powerPerLevel: 1, rounds: 1, apReduction: 10 },
      "better",
    ],
    [
      "a chance that is certain already",
      "stun",
      { power: 100, powerPerLevel: 1, rounds: 1, apReduction: 10 },
      "same",
    ],
    [
      "growth too small to be seen",
      "damage",
      { power: 10, powerPerLevel: 0.0001 },
      "same",
    ],
    [
      "an effect without any duration",
      "increasedamagetaken",
      { power: 10, powerPerLevel: 1, rounds: 0 },
      "same",
    ],
    ["an effect without a strength", "move", { power: 1, powerPerLevel: 1 }, "same"],
    ["a visual effect", "visual", { powerPerLevel: 1 }, "same"],
    [
      "a drawback that grows",
      "recoil",
      { power: 10, powerPerLevel: 1, rounds: 2, target: "SELF" },
      "worse",
    ],
  ] as const)("judges %s", (_name, type, fields, expected) => {
    expect(gain([makeTag(type, fields as object)])).toBe(expected);
  });

  it("counts a cost that falls, unless there is nothing left to spare", () => {
    expect(gain([], { chakraCost: 100, chakraCostReducePerLvl: 1 })).toBe("better");
    expect(gain([], { chakraCost: 100 })).toBe("same");
    expect(gain([], { chakraCost: 0, chakraCostReducePerLvl: 1 })).toBe("same");
  });

  it("needs only one of several effects to grow", () => {
    const stays = makeTag("damage", { power: 10, powerPerLevel: 0 });
    const grows = makeTag("damage", { power: 10, powerPerLevel: 1 });
    expect(gain([stays, stays])).toBe("same");
    expect(gain([stays, grows])).toBe("better");
    const recoil = { power: 10, powerPerLevel: 1, rounds: 2, target: "SELF" };
    const worsens = makeTag("recoil", recoil as object);
    expect(gain([stays, worsens])).toBe("worse");
    expect(gain([worsens, grows])).toBe("better");
  });
});
