import { expect, it } from "bun:test";
import { modelStreak } from "@/libs/streakModel";

it("holds complete cycles flat and charges each extra early claim", () => {
  expect(modelStreak(1, 1, 1)).toMatchObject({ current: 35, proposed: 35, extra: 0 });
  expect(modelStreak(400, 350, 300)?.extra).toBe(500);
  expect(modelStreak(100, 0, 0)?.percent).toBeNull();
  expect(modelStreak(5, 10, 1)).toBeNull();
  expect(modelStreak(1.5, 1, 0)).toBeNull();
});
