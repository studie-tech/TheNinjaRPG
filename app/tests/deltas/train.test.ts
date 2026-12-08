import { afterEach, beforeEach, expect, it, vi } from "bun:test";
import { getStatTrainingSpendPatch } from "@/deltas/train";
import { REGEN_SECONDS } from "@/drizzle/constants";
import { calcCurrent } from "@/libs/regeneration";
import { regenerationBuffs } from "@/libs/titles";
import {
  statTrainingUser,
  trainingNow,
  trainingRegenAt,
  trainingTimeDiff,
} from "../setup/statTraining";

beforeEach(() => {
  vi.spyOn(Date, "now").mockReturnValue(trainingNow + trainingTimeDiff);
});
afterEach(() => vi.restoreAllMocks());

it("settles every shared-clock pool, retaining timed bonuses and the partial tick", () => {
  const user = statTrainingUser();
  const patch = getStatTrainingSpendPatch({
    user,
    requested: 30,
    timeDiff: trainingTimeDiff,
  });
  expect(patch).toEqual({
    curHealth: 61,
    curChakra: 100,
    curStamina: 46,
    curEnergy: 51,
    regenAt: new Date(trainingRegenAt.getTime() + 3 * REGEN_SECONDS * 1000),
  });
  const projected = { ...user, ...patch };
  for (const pool of ["Health", "Chakra", "Stamina", "Energy"] as const) {
    const meter = (value: typeof user) =>
      calcCurrent(
        value[`cur${pool}`],
        value[`max${pool}`],
        value.status,
        value.regenerationWithoutTimedBuffs,
        value.regenAt,
        trainingTimeDiff,
        undefined,
        regenerationBuffs(value),
      );
    const before = meter(user),
      after = meter(projected);
    expect(after.current).toBe(
      pool === "Energy" ? before.current - 30 : before.current,
    );
    expect(after.nextTickSeconds).toBe(before.nextTickSeconds);
  }
});

it("keeps Energy nonnegative when spending the available balance", () => {
  const user = statTrainingUser();
  expect(
    getStatTrainingSpendPatch({ user, requested: 150, timeDiff: trainingTimeDiff })
      .curEnergy,
  ).toBe(0);
});

it("does not settle a partial tick or double-count an unaccrued bonus", () => {
  vi.spyOn(Date, "now").mockReturnValue(
    trainingRegenAt.getTime() + 30_000 + trainingTimeDiff,
  );
  const user = statTrainingUser();
  expect(
    getStatTrainingSpendPatch({ user, requested: 30, timeDiff: trainingTimeDiff }),
  ).toEqual({
    curHealth: 20,
    curChakra: 80,
    curStamina: 5,
    curEnergy: 10,
    regenAt: trainingRegenAt,
  });
});
