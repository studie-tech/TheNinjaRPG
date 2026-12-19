import { expect, it } from "bun:test";
import {
  getUserCaps,
  REGEN_SECONDS,
  STATS_PER_ENERGY,
  TERRITORY_WAR_BOOST_PERCENT,
} from "@/drizzle/constants";
import { estimateAwayTraining, settleEnergyTrainingQueue } from "@/libs/train";
import type { UserWithRelations } from "@/routers/profile";
import { makeBattleUser } from "../../setup/combat";

const start = new Date("2026-10-24T12:00:00Z");
const after = (ticks: number) =>
  new Date(start.getTime() + ticks * REGEN_SECONDS * 1000);
const queue = [{ stat: "strength" as const, energy: 100 }];
const room = 100 * STATS_PER_ENERGY;
const boostedRate = 1 + TERRITORY_WAR_BOOST_PERCENT / 100;
const trainee = (regeneration: number, boostStart = 1) =>
  ({
    ...makeBattleUser("trainee"),
    rank: "JONIN",
    status: "AWAKE",
    isBanned: false,
    isOutlaw: true,
    villageId: null,
    clanId: null,
    village: null,
    clan: null,
    curEnergy: 0,
    maxEnergy: 100,
    regeneration,
    regenAt: start,
    strength: getUserCaps("JONIN").gens_cap - room,
    territoryWarBoostWindows: [
      {
        startsAt: after(boostStart).toISOString(),
        endsAt: after(boostStart + 60).toISOString(),
      },
    ],
  }) as unknown as NonNullable<UserWithRelations>;

it.each([
  { regeneration: 10, ticks: 9 },
  { regeneration: 11, ticks: 10 },
  { regeneration: 1.5, ticks: 70 },
])(
  "settles capped Energy training across victory at $regeneration Energy per tick after $ticks ticks",
  ({ regeneration, ticks }) => {
    const user = trainee(regeneration);
    const offline = settleEnergyTrainingQueue(user, queue, [], ticks);
    const first = settleEnergyTrainingQueue(user, queue, [], 1);
    const refreshed = settleEnergyTrainingQueue(
      { ...user, regenAt: after(1), curEnergy: first.curEnergy },
      first.remaining,
      [],
      ticks - 1,
    );
    expect(offline.consumed).toBe(1);
    expect(offline.gains.strength).toBeCloseTo(room);
    expect(offline.curEnergy).toBeCloseTo(ticks * regeneration - 100 / boostedRate);
    expect(offline).toEqual(refreshed);
  },
);

it("requires the unboosted cost when Energy first becomes affordable on the expiry tick", () => {
  const user = trainee(10, -51);
  const atExpiry = settleEnergyTrainingQueue(user, queue, [], 9);
  expect(atExpiry.consumed).toBe(0);
  expect(atExpiry.curEnergy).toBe(90);
  const later = settleEnergyTrainingQueue(user, queue, [], 10);
  expect(later.consumed).toBe(1);
  expect(later.gains.strength).toBeCloseTo(room);
  expect(later.curEnergy).toBeCloseTo(0);
});

const away = {
  stat: "strength" as const,
  speed: "8hrs" as const,
  startsAt: start,
  finishesAt: after(480),
};
const resting = {
  ...trainee(250),
  strength: 0,
  maxEnergy: 5050,
  territoryWarBoostWindows: [],
};
it("uses only full overflow ticks after queued spends and the final refill, even over long absences", () => {
  const entries = Array.from({ length: 2 }, () => ({
    stat: "strength" as const,
    energy: 5050,
  }));
  const result = settleEnergyTrainingQueue(
    resting,
    entries,
    [],
    20000,
    undefined,
    away,
    after(20000),
  );
  expect(result.gains.strength).toBeCloseTo(
    (10100 + ((417 * 5050) / 240) * 0.4) * STATS_PER_ENERGY,
  );
  expect(result.curEnergy).toBe(5050);
  expect(result.consumed).toBe(3);
});
it("keeps split refreshes equivalent and limits the session to its own ticks", () => {
  const user = { ...resting, status: "ASLEEP" as const, curEnergy: 5050 };
  const session = {
    ...away,
    speed: "4hrs" as const,
    startsAt: after(20),
    finishesAt: after(260),
  };
  const first = settleEnergyTrainingQueue(
    user,
    [],
    [],
    100,
    undefined,
    session,
    after(100),
  );
  expect(first.consumed).toBe(0);
  const last = settleEnergyTrainingQueue(
    { ...user, regenAt: after(100) },
    [],
    [],
    200,
    undefined,
    session,
    after(300),
  );
  expect(first.gains.strength! + last.gains.strength!).toBeCloseTo(
    5050 * 0.5 * STATS_PER_ENERGY,
  );
  expect(last.consumed).toBe(1);
  expect(last.curEnergy).toBe(5050);
});
it("limits away gains to actual regeneration, stat room and eligibility", () => {
  const user = { ...resting, curEnergy: 5050, regeneration: 1 };
  const run = (u: typeof user) =>
    settleEnergyTrainingQueue(u, [], [], 100, undefined, away, after(100));
  expect(run(user).gains.strength).toBeCloseTo(40 * STATS_PER_ENERGY);
  expect(run({ ...user, isBanned: true }).completed).toHaveLength(0);
  expect(run({ ...user, regeneration: 0 }).completed).toHaveLength(0);
  expect(
    run({ ...user, strength: getUserCaps(user.rank).gens_cap - 1 }).gains.strength,
  ).toBeCloseTo(1);
});

it.each([
  [2, "4hrs", 158],
  [2, "8hrs", 298],
  [6, "4hrs", 83],
  [6, "8hrs", 238],
] as const)(
  "estimates spare recovery after %i full bars over %s",
  (count, speed, expected) => {
    const entries = Array.from({ length: count }, () => ({
      stat: "strength" as const,
      energy: 5050,
    }));
    const estimate = estimateAwayTraining(
      { maxEnergy: 5050, regeneration: 250 },
      0,
      entries,
      speed,
    );
    expect(Math.round(estimate)).toBe(expected);
  },
);
