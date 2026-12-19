import { expect, it } from "bun:test";
import { nextSilver } from "@/libs/silverRoutes";

it("ignores claimed and empty days in unsorted calendars", () => {
  const days = [5, 1, 3, 2].map((dayNumber) => ({
    dayNumber,
    rewards: { reward_seichi_silver: dayNumber === 2 ? 0 : 10 },
  }));
  expect(nextSilver(1, days)?.dayNumber).toBe(3);
  expect(nextSilver(5, days)).toBeUndefined();
  expect(days[0]?.dayNumber).toBe(5);
});
