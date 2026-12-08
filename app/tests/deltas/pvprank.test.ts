import { expect, it } from "bun:test";
import { getRankedQueueCountPush, getRankedQueueStatusUpdate } from "@/deltas/pvprank";

it("accepts only well-formed queue counts read after the last applied push", () => {
  expect(getRankedQueueCountPush({ count: 3, at: 20 }, 10)).toEqual({
    count: 3,
    at: 20,
  });
  expect(getRankedQueueCountPush({ count: 0, at: 20 }, 10)).toEqual({
    count: 0,
    at: 20,
  });
  // A late delivery of an earlier write cannot replace a newer count.
  expect(getRankedQueueCountPush({ count: 3, at: 10 }, 10)).toBeUndefined();
  expect(getRankedQueueCountPush({}, 0)).toBeUndefined();
  expect(getRankedQueueCountPush(undefined, 0)).toBeUndefined();
  expect(getRankedQueueCountPush({ count: -1, at: 20 }, 0)).toBeUndefined();
  expect(getRankedQueueCountPush({ count: "3", at: 20 }, 0)).toBeUndefined();
});

it("projects only a confirmed queue exit onto the cached status", () => {
  const queued: { inQueue: boolean; createdAt?: Date } = {
    inQueue: true,
    createdAt: new Date(1),
  };
  expect(getRankedQueueStatusUpdate(false)(queued)).toEqual({
    inQueue: false,
    createdAt: undefined,
  });
  expect(getRankedQueueStatusUpdate(true)(queued)).toBe(queued);
  const idle = { inQueue: false, createdAt: undefined };
  expect(getRankedQueueStatusUpdate(false)(idle)).toBe(idle);
});
