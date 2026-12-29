import { describe, expect, it } from "bun:test";
import { JUTSU_LEVEL_CAP, JUTSU_TRAIN_LEVEL_CAP } from "@/drizzle/constants";
import {
  getJutsuComparedLevels,
  getJutsuMaxLevel,
  getJutsuXpToLevel,
} from "@/libs/jutsuProgression";
import { calcJutsuTrainTime, inferJutsuTrainingStartedAt } from "@/libs/train";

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

describe("the levels a jutsu's details compare", () => {
  const ordinary = { requiredRank: "JONIN" as const };
  const compared = (level: number, plannedLevel: number, levels: number) =>
    getJutsuComparedLevels({ jutsu: ordinary, level, plannedLevel, levels });

  it("compares the level now with the level chosen for the queue", () => {
    expect(compared(2, 2, 2)).toEqual({ from: 2, to: 4 });
    // Two levels already wait, so the next one bought is the fifth.
    expect(compared(2, 4, 1)).toEqual({ from: 2, to: 5 });
  });

  it("compares level 1 with the chosen level while learning", () => {
    expect(compared(0, 0, 3)).toEqual({ from: 1, to: 3 });
    expect(compared(0, 0, 1)).toEqual({ from: 1, to: null });
    expect(compared(0, 1, 1)).toEqual({ from: 1, to: 2 });
  });

  it("shows the next battle level once no level can be trained", () => {
    expect(compared(JUTSU_LEVEL_CAP, JUTSU_LEVEL_CAP, 1)).toEqual({
      from: JUTSU_LEVEL_CAP,
      to: JUTSU_LEVEL_CAP + 1,
    });
    // The waiting levels reach the training limit.
    expect(compared(17, JUTSU_LEVEL_CAP, 1)).toEqual({ from: 17, to: 18 });
    // Every place of the queue is taken.
    expect(compared(5, 5, 0)).toEqual({ from: 5, to: 6 });
    expect(compared(0, 0, 0)).toEqual({ from: 1, to: null });
  });

  it("never passes the training limit with a chosen level", () => {
    expect(compared(18, 18, 6)).toEqual({ from: 18, to: JUTSU_LEVEL_CAP });
  });

  it("has nothing to compare at the highest battle level of the jutsu", () => {
    const max = JUTSU_TRAIN_LEVEL_CAP;
    expect(compared(max - 1, max - 1, 1)).toEqual({ from: max - 1, to: max });
    expect(compared(max, max, 1)).toEqual({ from: max, to: null });
    expect(
      getJutsuComparedLevels({
        jutsu: { requiredRank: "ELITE JONIN" },
        level: max,
        plannedLevel: max,
        levels: 1,
      }),
    ).toEqual({ from: max, to: max + 1 });
  });
});
