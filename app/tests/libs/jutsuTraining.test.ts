import { describe, expect, it } from "bun:test";
import {
  JUTSU_LEVEL_CAP,
  SENSEI_JUTSU_TRAIN_COST_REDUCTION_PERC,
} from "@/drizzle/constants";
import type { UserData } from "@/drizzle/schema";
import {
  getPlannedJutsuLevel,
  getTrainedJutsuLevel,
  planJutsuLevels,
  planJutsuTraining,
  scheduleWaitingJutsu,
} from "@/libs/jutsuTraining";
import { makeJutsu } from "../setup/combat";

const now = new Date("2026-03-01T12:00:00.000Z");
const at = (minutes: number) => new Date(now.getTime() + minutes * 60_000);
const user = { rank: "CHUNIN", level: 30, senseiId: null } as unknown as UserData;
const jutsu = makeJutsu({ id: "spear", jutsuRank: "C" });
const waitingRow = (jutsuId: string, level: number, finishesAt: Date) => ({
  jutsuId,
  level,
  finishesAt,
});
const plan = (input: Partial<Parameters<typeof planJutsuTraining>[0]> = {}) =>
  planJutsuTraining({
    jutsu,
    user,
    students: [],
    storedLevel: 2,
    levels: 1,
    capacity: 6,
    activeFinish: null,
    waiting: [],
    now,
    ...input,
  });

describe("the level of an owned jutsu", () => {
  it("does not count the level in training until it is finished", () => {
    const owned = { level: 5, finishTraining: at(10) };
    expect(getTrainedJutsuLevel(owned, at(10).getTime() - 1)).toBe(4);
    expect(getTrainedJutsuLevel(owned, at(10).getTime())).toBe(5);
    expect(getTrainedJutsuLevel({ level: 5, finishTraining: null }, 0)).toBe(5);
  });

  it("counts waiting levels of the same jutsu only", () => {
    const waiting = [
      waitingRow("spear", 6, at(1)),
      waitingRow("other", 12, at(2)),
      waitingRow("spear", 7, at(3)),
    ];
    expect(getPlannedJutsuLevel("spear", 5, waiting)).toBe(7);
    expect(getPlannedJutsuLevel("third", 5, waiting)).toBe(5);
    expect(getPlannedJutsuLevel("third", undefined, waiting)).toBe(0);
  });

  it("keeps the higher level when a waiting row has started since it was read", () => {
    expect(getPlannedJutsuLevel("spear", 7, [waitingRow("spear", 6, at(1))])).toBe(7);
  });
});

describe("training several levels at once", () => {
  it("adds up time and ryo of each level as they are charged", () => {
    // Rank C: 1 + 8 minutes per level, 100 ^ (1 + level / 20) ryo.
    expect(plan({ levels: 2 })).toEqual({
      maxLevels: 6,
      isQueueing: false,
      isQueueFull: false,
      levels: 2,
      fromLevel: 2,
      toLevel: 4,
      durationMs: (17 + 25) * 60_000,
      minutes: 42,
      ryo: Math.floor(100 ** 1.1) + Math.floor(100 ** 1.15),
      finishesAt: at(42),
    });
  });

  it("charges what the server reserves for the same levels", () => {
    const planned = planJutsuLevels({
      info: jutsu,
      user,
      students: ["student"],
      fromLevel: 7,
      count: 3,
      previousFinish: at(30),
      now,
    });
    const shown = plan({
      students: ["student"],
      storedLevel: 6,
      levels: 3,
      activeFinish: at(10),
      waiting: [waitingRow("spear", 7, at(30))],
    });
    expect(shown.fromLevel).toBe(7);
    expect(shown.ryo).toBe(planned.reduce((sum, entry) => sum + entry.reservedRyo, 0));
    expect(shown.finishesAt).toEqual(planned.at(-1)?.finishesAt as Date);
    const full = Math.floor(100 ** 1.35);
    expect(planned[0]?.reservedRyo).toBe(
      Math.floor(full * (1 - SENSEI_JUTSU_TRAIN_COST_REDUCTION_PERC / 100)),
    );
  });

  it("starts behind the active training or the last waiting level", () => {
    expect(plan({ activeFinish: at(10) }).finishesAt).toEqual(at(10 + 17));
    expect(
      plan({ activeFinish: at(10), waiting: [waitingRow("other", 3, at(40))] })
        .finishesAt,
    ).toEqual(at(40 + 17));
    expect(plan().finishesAt).toEqual(at(17));
  });

  it("offers no more levels than free places and the training limit allow", () => {
    const others = [waitingRow("a", 1, at(1)), waitingRow("b", 1, at(2))];
    expect(plan({ capacity: 6, activeFinish: at(1), waiting: others }).maxLevels).toBe(
      3,
    );
    expect(plan({ storedLevel: JUTSU_LEVEL_CAP - 2 }).maxLevels).toBe(2);
    expect(
      plan({
        storedLevel: JUTSU_LEVEL_CAP - 2,
        waiting: [waitingRow("spear", JUTSU_LEVEL_CAP - 1, at(9))],
      }).maxLevels,
    ).toBe(1);
    expect(plan({ capacity: 2, levels: 5 })).toMatchObject({ levels: 2, toLevel: 4 });
  });

  it("still prices the next level when no place is free", () => {
    const full = plan({ capacity: 1, activeFinish: at(5), levels: 3 });
    expect(full).toMatchObject({
      isQueueing: true,
      isQueueFull: true,
      maxLevels: 0,
      levels: 1,
      toLevel: 3,
      minutes: 17,
    });
  });

  it("reads an emptied number field as one level", () => {
    expect(plan({ levels: Number.NaN }).levels).toBe(1);
    expect(plan({ levels: 0 }).levels).toBe(1);
    expect(plan({ levels: 2.7 }).levels).toBe(2);
  });

  it("rounds started minutes up", () => {
    const genin = { ...user, rank: "GENIN", senseiId: "sensei" } as UserData;
    const discounted = plan({ user: genin, storedLevel: 0 });
    expect(discounted.durationMs).toBeLessThan(60_000);
    expect(discounted.minutes).toBe(1);
  });
});

describe("the finish times of waiting levels", () => {
  const row = (id: string, start: number, minutes: number) => ({
    id,
    durationSeconds: minutes * 60,
    startsAt: at(start),
    finishesAt: at(start + minutes),
  });

  it("chains them behind the active training", () => {
    // The second row still holds the time from before a level ahead of it was removed.
    const rows = scheduleWaitingJutsu(
      [row("a", 24, 60), row("b", 100, 17)],
      at(24),
      now,
    );
    expect(rows.map(({ id, finishesAt }) => [id, finishesAt])).toEqual([
      ["a", at(84)],
      ["b", at(101)],
    ]);
  });

  it("starts now when nothing is in training any more", () => {
    const rows = scheduleWaitingJutsu([row("a", 24, 60)], null, now);
    expect(rows[0]).toMatchObject({ startsAt: now, finishesAt: at(60) });
  });

  it("keeps the time of a level whose turn came while the page was open", () => {
    const rows = scheduleWaitingJutsu([row("a", -5, 60)], at(-5), now);
    expect(rows[0]).toMatchObject({ startsAt: at(-5), finishesAt: at(55) });
    expect(scheduleWaitingJutsu([], at(5), now)).toEqual([]);
  });
});
