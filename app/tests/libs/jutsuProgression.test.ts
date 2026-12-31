import { describe, expect, it } from "bun:test";
import {
  getJutsuMaxLevel,
  getJutsuXpToLevel,
  isJutsuImprovedByTraining,
} from "@/libs/jutsuProgression";
import { calcJutsuTrainTime, inferJutsuTrainingStartedAt } from "@/libs/train";
import type { ZodAllTags } from "@/validators/combat";
import { makeJutsu, makeTag } from "../setup/combat";

describe("jutsu progression by required rank", () => {
  const elite = { requiredRank: "ELITE JONIN" as const, jutsuRank: "S" as const };
  const ordinary = { ...elite, requiredRank: "JONIN" as const };
  const owner = { rank: "ELITE JONIN" as const, senseiId: null };

  it("keeps ordinary techniques capped at 25 even for an Elite Jonin owner", () => {
    expect(getJutsuMaxLevel(ordinary)).toBe(25);
    expect(getJutsuMaxLevel(elite)).toBe(30);
    expect(getJutsuXpToLevel(ordinary, 24)).toBe(1000);
  });

  it("switches Elite Jonin XP requirements after reaching level 25", () => {
    for (const level of [0, 1, 20, 24])
      expect(getJutsuXpToLevel(elite, level)).toBe(5000);
    for (const level of [25, 26, 29])
      expect(getJutsuXpToLevel(elite, level)).toBe(10000);
  });

  it("multiplies each training duration and its cap by five", () => {
    expect(calcJutsuTrainTime(elite, 0, owner)).toBe(5 * 60_000);
    expect(calcJutsuTrainTime(elite, 2, owner)).toBe(115 * 60_000);
    expect(calcJutsuTrainTime(elite, 19, owner)).toBe(5 * 3_600_000);
    expect(calcJutsuTrainTime(ordinary, 19, owner)).toBe(3_600_000);
    const finish = new Date("2026-01-02T12:00:00Z");
    expect(inferJutsuTrainingStartedAt(finish, elite, 20, owner)).toEqual(
      new Date("2026-01-02T07:00:00Z"),
    );
  });
});

describe("whether training improves a jutsu", () => {
  const flat = {
    chakraCost: 0,
    staminaCost: 0,
    healthCost: 0,
    chakraCostReducePerLvl: 0,
    staminaCostReducePerLvl: 0,
    healthCostReducePerLvl: 0,
  };
  const isImproved = (
    effects: ZodAllTags[],
    overrides: Parameters<typeof makeJutsu>[0] = {},
  ) =>
    isJutsuImprovedByTraining(
      makeJutsu({ target: "OPPONENT", ...flat, ...overrides, effects }),
    );

  it.each([
    ["damage that grows", "damage", { power: 10, powerPerLevel: 0.5 }, true],
    ["damage that stays", "damage", { power: 10, powerPerLevel: 0 }, false],
    [
      "a chance that grows",
      "stun",
      { power: 50, powerPerLevel: 1, rounds: 1, apReduction: 10 },
      true,
    ],
    [
      "a chance that is certain already",
      "stun",
      { power: 100, powerPerLevel: 1, rounds: 1, apReduction: 10 },
      false,
    ],
    [
      "growth too small to be seen",
      "damage",
      { power: 10, powerPerLevel: 0.0001 },
      false,
    ],
    [
      "an effect without any duration",
      "increasedamagetaken",
      { power: 10, powerPerLevel: 1, rounds: 0 },
      false,
    ],
    ["an effect without a strength", "move", { power: 1, powerPerLevel: 1 }, false],
    ["a visual effect", "visual", { powerPerLevel: 1 }, false],
    [
      "a drawback that grows",
      "recoil",
      { power: 10, powerPerLevel: 1, rounds: 2, target: "SELF" },
      false,
    ],
  ] as const)("judges %s", (_name, type, fields, expected) => {
    expect(isImproved([makeTag(type, fields as object)])).toBe(expected);
  });

  it("counts a cost that falls, unless there is nothing left to spare", () => {
    expect(isImproved([], { chakraCost: 100, chakraCostReducePerLvl: 1 })).toBe(true);
    expect(isImproved([], { chakraCost: 100 })).toBe(false);
    expect(isImproved([], { chakraCost: 0, chakraCostReducePerLvl: 1 })).toBe(false);
  });

  it("needs only one of several effects to grow", () => {
    const stays = makeTag("damage", { power: 10, powerPerLevel: 0 });
    const grows = makeTag("damage", { power: 10, powerPerLevel: 1 });
    expect(isImproved([stays, stays])).toBe(false);
    expect(isImproved([stays, grows])).toBe(true);
  });
});
