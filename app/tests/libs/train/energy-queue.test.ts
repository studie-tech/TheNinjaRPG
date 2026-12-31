import { expect, it } from "bun:test";
import {
  getUserCaps,
  REGEN_SECONDS,
  STATS_PER_ENERGY,
  TERRITORY_WAR_BOOST_PERCENT,
} from "@/drizzle/constants";
import { nextMealEffects } from "@/libs/mealBonuses";
import { getTimedRegenerationGain } from "@/libs/timedBuffs";
import { regenerationBuffs } from "@/libs/titles";
import {
  awayTrainingEnergy,
  estimateAwayTraining,
  settleEnergyTrainingQueue,
} from "@/libs/train";
import type { UserWithRelations } from "@/routers/profile";
import { IncreaseRegenerationTag, IncreaseTrainingGain } from "@/validators/combat";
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

it("uses the meal rate only for Energy spent from activation until exclusive expiry", () => {
  const user = trainee(10, 100);
  user.raidBuffs = [
    {
      itemId: "rice",
      createdAt: after(5),
      expiresAt: after(6),
      effects: [IncreaseTrainingGain.parse({ power: 100 })],
    },
  ];
  expect(settleEnergyTrainingQueue(user, queue, [], 5).consumed).toBe(1);
  user.raidBuffs = user.raidBuffs.map((buff) => ({ ...buff, expiresAt: after(5) }));
  expect(settleEnergyTrainingQueue(user, queue, [], 5).consumed).toBe(0);
});

it("keeps unsettled stat-training meal bonuses when a different training meal is eaten", () => {
  const user = trainee(10, 100);
  const regenMeal = {
    itemId: "tea",
    createdAt: after(0),
    expiresAt: after(30),
    effects: [IncreaseRegenerationTag.parse({ power: 10 })],
  };
  const firstMeal = {
    itemId: "rice",
    createdAt: after(0),
    expiresAt: after(10),
    effects: [IncreaseTrainingGain.parse({ power: 100 })],
  };
  const replaced = {
    itemId: "soup",
    createdAt: after(6),
    expiresAt: after(18),
    effects: nextMealEffects(
      [IncreaseTrainingGain.parse({ power: 0 })],
      firstMeal,
      [],
      after(6),
      false,
      start,
    ),
  };
  // At tick 5 (50 Energy), the replaced 100% training meal was active, even with another meal type present.
  user.raidBuffs = [regenMeal, replaced];
  expect(settleEnergyTrainingQueue(user, queue, [], 10).consumed).toBe(1);
  // Extending the replacement meal preserves the carried window for unsettled ticks.
  const extended = {
    ...replaced,
    expiresAt: after(30),
    effects: nextMealEffects(
      [IncreaseTrainingGain.parse({ power: 0 })],
      replaced,
      [],
      after(8),
      true,
      start,
    ),
  };
  user.raidBuffs = [regenMeal, extended];
  expect(settleEnergyTrainingQueue(user, queue, [], 10).consumed).toBe(1);
  // Away training also applies the old meal only to ticks before replacement.
  const awayUser = trainee(10, 100);
  awayUser.curEnergy = 100;
  awayUser.strength = 0;
  awayUser.raidBuffs = [regenMeal, replaced];
  const session = {
    stat: "strength" as const,
    speed: "8hrs" as const,
    startsAt: start,
    finishesAt: after(10),
  };
  const withReplaced = settleEnergyTrainingQueue(
    awayUser,
    [],
    [],
    10,
    undefined,
    session,
    after(10),
  );
  awayUser.raidBuffs = [regenMeal, { ...firstMeal, expiresAt: after(6) }];
  const withTruncated = settleEnergyTrainingQueue(
    awayUser,
    [],
    [],
    10,
    undefined,
    session,
    after(10),
  );
  expect(withReplaced.gains.strength).toBeCloseTo(withTruncated.gains.strength ?? 0);
});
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
  expect(first.completed).toHaveLength(0);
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
  expect(last.completed).toEqual([
    { stat: "strength", amount: last.gains.strength!, speed: "4hrs" },
  ]);
  expect(last.curEnergy).toBe(5050);
});

it("matches tick-by-tick away settlement across timed regen buffs and territory boosts", () => {
  const user = {
    ...resting,
    curEnergy: 500,
    maxEnergy: 2400,
    regeneration: 5,
    raidBuffs: [
      {
        createdAt: start,
        expiresAt: after(150),
        effects: [IncreaseRegenerationTag.parse({ power: 20, calculation: "static" })],
      },
    ],
    territoryWarBoostWindows: [
      {
        startsAt: after(100).toISOString(),
        endsAt: after(200).toISOString(),
      },
    ],
  } as unknown as NonNullable<UserWithRelations>;
  const buffs = regenerationBuffs(user);
  const regenGain = (fromTick: number, toTick: number) =>
    getTimedRegenerationGain(
      5,
      buffs,
      new Date(start.getTime() + fromTick * REGEN_SECONDS * 1000),
      toTick - fromTick,
      REGEN_SECONDS,
    );
  const full = settleEnergyTrainingQueue(
    user,
    [],
    [],
    480,
    regenGain,
    away,
    after(480),
  );
  // Ticks 1..76 refill 500 -> 2400 at 25/tick; 77..99 unboosted capped at 10/tick (23 ticks);
  // 100..149 boosted capped at 10/tick (50 ticks); 150..199 boosted at 5/tick (50 ticks);
  // 200..480 unboosted at 5/tick (281 ticks).
  const expected =
    (23 * 10 + 50 * 10 * boostedRate + 50 * 5 * boostedRate + 281 * 5) *
    0.4 *
    STATS_PER_ENERGY;
  expect(full.gains.strength).toBeCloseTo(expected);
  expect(full.consumed).toBe(1);
  expect(full.completed).toEqual([
    { stat: "strength", amount: full.gains.strength!, speed: "8hrs" },
  ]);

  // Split at tick 120 must yield the exact same total as settling offline in one pass.
  const first = settleEnergyTrainingQueue(
    user,
    [],
    [],
    120,
    regenGain,
    away,
    after(120),
  );
  const restGain = (fromTick: number, toTick: number) =>
    getTimedRegenerationGain(
      5,
      buffs,
      new Date(after(120).getTime() + fromTick * REGEN_SECONDS * 1000),
      toTick - fromTick,
      REGEN_SECONDS,
    );
  const second = settleEnergyTrainingQueue(
    {
      ...user,
      regenAt: after(120),
      curEnergy: first.curEnergy,
      strength: user.strength + (first.gains.strength ?? 0),
    },
    [],
    [],
    360,
    restGain,
    away,
    after(480),
  );
  expect(first.completed).toHaveLength(0);
  expect((first.gains.strength ?? 0) + (second.gains.strength ?? 0)).toBeCloseTo(
    full.gains.strength!,
  );
  expect(second.consumed).toBe(1);
});

it("grants zero away gains when refill finishes on or after the last session tick", () => {
  const user = { ...resting, curEnergy: 0, maxEnergy: 100, regeneration: 10 };
  const exact = settleEnergyTrainingQueue(
    user,
    [],
    [],
    10,
    undefined,
    { stat: "strength", speed: "4hrs", startsAt: start, finishesAt: after(10) },
    after(10),
  );
  expect(exact.gains.strength).toBeUndefined();
  expect(exact.completed).toHaveLength(0);
  expect(exact.consumed).toBe(1);
  expect(exact.curEnergy).toBe(100);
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

it("matches one-pass and split away settlement across a village loyalty statGains threshold", () => {
  const joinedVillageAt = new Date(start.getTime() - (20 * 24 - 1) * 3600 * 1000);
  const away = {
    stat: "strength" as const,
    speed: "4hrs" as const,
    startsAt: start,
    finishesAt: after(240),
  };
  const user: NonNullable<UserWithRelations> = {
    ...trainee(10),
    curEnergy: 1000,
    maxEnergy: 1000,
    strength: 0,
    territoryWarBoostWindows: [],
    villageId: "village-1",
    isOutlaw: false,
    joinedVillageAt,
  };

  const single = settleEnergyTrainingQueue(
    user,
    [],
    [],
    240,
    undefined,
    away,
    away.finishesAt,
  );
  const splitAt = after(120);
  const firstHalf = settleEnergyTrainingQueue(
    user,
    [],
    [],
    120,
    undefined,
    away,
    splitAt,
  );
  const secondHalf = settleEnergyTrainingQueue(
    {
      ...user,
      curEnergy: firstHalf.curEnergy,
      regenAt: splitAt,
      strength: user.strength + (firstHalf.gains.strength ?? 0),
    },
    [],
    [],
    120,
    undefined,
    away,
    away.finishesAt,
  );

  // Ticks 1..59 settle before day 20 (1.0x) and ticks 60..240 settle at/after day 20 (1.05x).
  const perTickBase = awayTrainingEnergy(1000, 10, "4hrs") * STATS_PER_ENERGY;
  const expected = 59 * perTickBase + 181 * perTickBase * 1.05;
  expect(single.gains.strength).toBeCloseTo(expected, 6);
  expect(
    (firstHalf.gains.strength ?? 0) + (secondHalf.gains.strength ?? 0),
  ).toBeCloseTo(single.gains.strength ?? 0, 6);
});

it("drops an entry without positive Energy instead of blocking the queue behind it", () => {
  const user = { ...trainee(10, 1000), curEnergy: 100 };
  const result = settleEnergyTrainingQueue(
    user,
    [{ stat: "strength", energy: 0 }, ...queue],
    [],
    0,
  );
  expect(result.consumed).toBe(2);
  expect(result.completed).toHaveLength(1);
  expect(result.remaining).toEqual([]);
});
