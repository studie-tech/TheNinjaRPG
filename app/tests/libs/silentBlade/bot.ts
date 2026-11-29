import {
  SB_TPS,
  type SbTrainingLevels,
  sbNoTraining,
} from "@/libs/silentBlade/content";
import type { SbLevelRef } from "@/libs/silentBlade/level";
import {
  cellAt,
  floodSteps,
  nearestFree,
  SB_DIRECTIONS,
  SB_NAV_CELL,
} from "@/libs/silentBlade/nav";
import {
  applySbAction,
  createSbRun,
  type SbAction,
  type SbState,
  stepSb,
} from "@/libs/silentBlade/sim";

/** How a bot plays: thinking ahead (skilled) or walking straight at its targets (naive). */
export type SbBotStyle = "skilled" | "casual" | "naive";

/**
 * Ticks between decisions and ticks looked ahead along each choice: the skilled bot reacts
 * fast and far; the casual one, closer to a player reading the cones, reacts in a third of
 * a second and sees under a second ahead.
 */
const PACE: Record<SbBotStyle, { every: number; horizon: number }> = {
  skilled: { every: 4, horizon: 28 },
  casual: { every: 7, horizon: 14 },
  naive: { every: 4, horizon: 0 },
};

/**
 * Play a contract with a bot and return the finished run with its action log. The skilled
 * bot tries every direction (and standing still) a little way into the future on a copy
 * of the run and takes the one that gets closest to the nearest target's back without
 * raising suspicion; the naive bot walks the shortest path to each target in turn.
 */
export const playSbBot = (
  level: SbLevelRef,
  options: {
    style?: SbBotStyle;
    training?: SbTrainingLevels;
    maxSeconds?: number;
  } = {},
) => {
  const style = options.style ?? "skilled";
  const state = createSbRun({ level, training: options.training ?? sbNoTraining() });
  const log: [number, SbAction][] = [];
  const act = (action: SbAction) => {
    if (applySbAction(state, action)) log.push([state.tick, action]);
  };
  const limit = (options.maxSeconds ?? 240) * SB_TPS;
  let current = -1;
  while (!state.over && state.tick < limit) {
    if (state.tick % PACE[style].every === 0) {
      const choice =
        style === "naive" ? naiveMove(state) : skilledMove(state, PACE[style].horizon);
      if (choice.smoke) act(["smoke"]);
      if (choice.move !== current) {
        act(["move", choice.move]);
        current = choice.move;
      }
    }
    stepSb(state);
    state.events.length = 0;
  }
  if (!state.over) act(["quit"]);
  return { state, log };
};

const goalOf = (state: SbState) => {
  const { hero } = state;
  const left = state.guards.filter((guard) => guard.target && guard.state !== "down");
  let best = left[0],
    bestSquared = Number.POSITIVE_INFINITY;
  for (const guard of left) {
    const dx = guard.x - hero.x,
      dy = guard.y - hero.y;
    const squared = dx * dx + dy * dy;
    if (squared < bestSquared) {
      bestSquared = squared;
      best = guard;
    }
  }
  if (!best) return null;
  // Aim for the outlaw's back.
  return { x: best.x - best.fx * 0.9, y: best.y - best.fy * 0.9, guard: best };
};

const distanceField = (state: SbState, goal: { x: number; y: number }) => {
  const { nav } = state.level;
  const steps = floodSteps(nav, nearestFree(nav, goal.x, goal.y));
  return (x: number, y: number) => {
    const cell = cellAt(nav, x, y);
    const count = steps[cell] ?? -1;
    if (count >= 0) return count * SB_NAV_CELL;
    const near = nearestFree(nav, x, y);
    const fallback = near >= 0 ? (steps[near] ?? -1) : -1;
    return fallback >= 0 ? fallback * SB_NAV_CELL + 0.5 : 99;
  };
};

const naiveMove = (state: SbState) => {
  const goal = goalOf(state);
  if (!goal) return { move: -1, smoke: false };
  const distance = distanceField(state, goal);
  let best = -1,
    bestDistance = distance(state.hero.x, state.hero.y);
  SB_DIRECTIONS.forEach((direction, index) => {
    const value = distance(
      state.hero.x + direction.x * 0.5,
      state.hero.y + direction.y * 0.5,
    );
    if (value < bestDistance - 1e-6) {
      bestDistance = value;
      best = index;
    }
  });
  return { move: best, smoke: false };
};

const skilledMove = (state: SbState, horizon: number) => {
  const goal = goalOf(state);
  if (!goal) return { move: -1, smoke: false };
  const distance = distanceField(state, goal);
  // Smoke when hurt while chased, or when an alerted outlaw is close enough to be dazed
  // by the cloud and taken down while it reels.
  const { hero } = state;
  const hunters = state.guards.filter((guard) => guard.state === "alert");
  const close = hunters.some(
    (guard) =>
      (guard.x - hero.x) * (guard.x - hero.x) +
        (guard.y - hero.y) * (guard.y - hero.y) <
      2.2 * 2.2,
  );
  const smoke = hunters.length > 0 && hero.smokes > 0 && (hero.hearts <= 2 || close);
  let best = -1,
    bestScore = Number.NEGATIVE_INFINITY;
  for (let move = -1; move < 16; move++) {
    const score = scoreMove(state, move, distance, horizon);
    if (score > bestScore) {
      bestScore = score;
      best = move;
    }
  }
  return { move: best, smoke };
};

const scoreMove = (
  state: SbState,
  move: number,
  distance: (x: number, y: number) => number,
  horizon: number,
) => {
  const copy = cloneRun(state);
  applySbAction(copy, ["move", move]);
  const startAlarms = copy.alarms,
    startHearts = copy.hero.hearts,
    startDowns = copy.takedowns;
  const startSuspicion = copy.guards.reduce((sum, guard) => sum + guard.suspicion, 0);
  let worstSuspicion = 0;
  let wonAt = -1;
  for (let tick = 0; tick < horizon && !copy.over; tick++) {
    stepSb(copy);
    copy.events.length = 0;
    const suspicion = copy.guards.reduce((sum, guard) => sum + guard.suspicion, 0);
    worstSuspicion = Math.max(worstSuspicion, suspicion - startSuspicion);
    if (copy.won) wonAt = tick;
  }
  if (wonAt >= 0) return 100_000 - wonAt;
  let score = 0;
  score -= (copy.alarms - startAlarms) * 2_000;
  score -= (startHearts - copy.hero.hearts) * 1_500;
  score -= worstSuspicion * 400;
  score += (copy.takedowns - startDowns) * 600;
  score -= distance(copy.hero.x, copy.hero.y) * 12;
  if (copy.over && !copy.won) score -= 50_000;
  return score;
};

const cloneRun = (state: SbState): SbState => ({
  ...state,
  hero: { ...state.hero, takedown: state.hero.takedown && { ...state.hero.takedown } },
  guards: state.guards.map((guard) => ({
    ...guard,
    path: [...guard.path],
    found: [...guard.found],
  })),
  kunai: state.kunai.map((kunai) => ({ ...kunai })),
  smokes: state.smokes.map((cloud) => ({ ...cloud })),
  pouches: state.pouches.map((pouch) => ({ ...pouch })),
  events: [],
});
