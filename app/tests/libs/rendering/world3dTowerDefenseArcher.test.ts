import { expect, it } from "bun:test";
import {
  ARCHER_ENTRY,
  ARCHER_PERIOD,
  ARCHER_RELEASE,
  createArcherClock,
} from "@/libs/rendering/world3d/towerDefenseArcher";
import { TD_TICK_SECONDS } from "@/libs/towerDefense/balance";
import { createRun, stepRun } from "@/libs/towerDefense/sim";

const encounter = () => {
  const state = createRun(
    { seed: "archer", startWave: 1, bestWave: 1, level: 1, dojo: {} },
    true,
  );
  state.spawnQueue = [{ ...state.spawnQueue[0]!, kind: "archer", at: 0 }];
  state.stats.range = 0;
  while (!state.enemies.length && state.tick < 200) stepRun(state);
  const enemy = state.enemies[0]!;
  enemy.x = enemy.stop;
  enemy.y = 0;
  enemy.attackReadyAt = 0;
  enemy.moveReadyAt = Infinity;
  const clock = createArcherClock();
  const pose = (fraction = 0, impact = false, reduced = false, walk?: number) => ({
    ...clock(state, enemy, state.tick + fraction, impact, reduced, walk),
  });
  const step = () => {
    state.events.length = 0;
    stepRun(state);
    return state.events.some((e) => e.type === "enemyShot" && e.sourceId === enemy.id);
  };
  return { state, enemy, pose, step };
};

const release = { animation: "shoot", seconds: ARCHER_RELEASE } as const;
const rest = { animation: "combat", seconds: 0 } as const;

it("enters draw from the walk and uses only shoot for the repeating cycle", () => {
  const { state, enemy, pose, step } = encounter();
  enemy.speed = 1;
  enemy.x += 1.34;
  const draw = ARCHER_ENTRY + ARCHER_RELEASE;
  expect(pose(0, false, false, 1.25)).toEqual({ animation: "walk", seconds: 1.25 });
  const first = pose(0.75);
  expect(first.animation).toBe("draw");
  expect(first.seconds).toBeCloseTo(draw - 14.25 * TD_TICK_SECONDS, 8);
  for (let steps = 1; steps < 15; steps++) {
    expect(step()).toBeFalse();
    expect(pose().seconds).toBeCloseTo(draw - (15 - steps) * TD_TICK_SECONDS, 8);
  }
  expect(pose(1).seconds).toBeLessThan(draw);
  expect(step()).toBeTrue();
  expect(pose(0, true)).toEqual(release);
  const due = enemy.attackReadyAt;
  let previous = ARCHER_RELEASE,
    played = 0;
  while (state.tick < due) {
    for (let sub = 1; sub <= 6; sub++) {
      const current = pose(sub / 6);
      expect(current.animation).toBe("shoot");
      expect(current.seconds).toBeLessThan(ARCHER_PERIOD);
      played += (current.seconds - previous + ARCHER_PERIOD) % ARCHER_PERIOD;
      previous = current.seconds;
    }
    expect(step()).toBe(state.tick === due);
  }
  expect(played).toBeCloseTo(ARCHER_PERIOD, 4);
  expect(previous).toBeLessThan(ARCHER_RELEASE);
  expect(pose(0, true)).toEqual(release);
});

it("reschedules a chilled approach without reversing the draw or shooting early", () => {
  const { state, enemy, pose, step } = encounter();
  enemy.x += 0.35;
  enemy.speed = 1;
  let previous = pose().seconds;
  enemy.chillPct = 0.5;
  enemy.chillUntil = state.tick + 5;
  enemy.dashUntil = state.tick + 2;
  for (let i = 0; i < 8; i++) {
    if (step()) {
      expect(pose(0, true)).toEqual(release);
      return;
    }
    const p = pose(0.5);
    expect(p.animation).toBe("draw");
    expect(p.seconds).toBeGreaterThan(previous);
    expect(p.seconds).toBeLessThan(ARCHER_ENTRY + ARCHER_RELEASE);
    previous = p.seconds;
  }
  throw new Error("Missing archer shot");
});

it("holds an interrupted release and returns to authored speed before the next shot", () => {
  const { state, enemy, pose, step } = encounter();
  expect(step()).toBeTrue();
  const due = enemy.attackReadyAt;
  enemy.frozenUntil = state.tick + 6;
  expect(pose(0, true)).toEqual(release);
  expect(pose(0.5)).toEqual(release);
  while (state.tick < due - 1) {
    expect(step()).toBeFalse();
    const held = pose();
    if (state.tick <= enemy.frozenUntil) expect(held).toEqual(release);
  }
  expect(pose(0.5).seconds).toBeCloseTo(ARCHER_RELEASE - 0.05, 8);
  expect(step()).toBeTrue();
  expect(pose(0, true)).toEqual(release);
});

it("keeps the submitted pose through overlapping stops and releases on an immediate thaw shot", () => {
  const { state, enemy, pose, step } = encounter();
  expect(step()).toBeTrue();
  pose(0, true);
  const held = pose(0.75);
  enemy.frozenUntil = state.tick + 2;
  enemy.stunUntil = state.tick + 4;
  state.tsukuyomiUntil = enemy.attackReadyAt + 2;
  while (state.tick + 1 < state.tsukuyomiUntil) {
    expect(step()).toBeFalse();
    expect(pose()).toEqual(held);
  }
  expect(step()).toBeTrue();
  expect(pose(0, true)).toEqual(release);
});

it("cancels a displaced draw and keeps reduced motion static except on a shot", () => {
  const { state, enemy, pose, step } = encounter();
  enemy.x += Number.EPSILON * 8;
  expect(pose().seconds).toBeCloseTo(
    ARCHER_ENTRY + ARCHER_RELEASE - 2 * TD_TICK_SECONDS,
    8,
  );
  state.hero.x -= 8;
  expect(pose(0.25, false, false, 1.5)).toEqual({ animation: "walk", seconds: 1.5 });
  expect(pose(0.5, false, true, 1.5)).toEqual(rest);
  state.hero.x += 8;
  enemy.x = enemy.stop;
  expect(step()).toBeTrue();
  expect(pose(0, true, true)).toEqual(release);
  enemy.frozenUntil = state.tick + 4;
  expect(pose(0.5, false, true)).toEqual(rest);
});
