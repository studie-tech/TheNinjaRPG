/**
 * The Silent Blade simulation: an infiltrator slips through an outlaw camp and takes down
 * the marked outlaws without being seen. Outlaws watch along vision cones that walls,
 * trees and smoke block; what they glimpse fills their suspicion until they raise the
 * alarm, chase and throw kunai. Bushes hide a still infiltrator, ponds splash, and a
 * comrade found down sends the others searching.
 *
 * The engine is deterministic: a run is its contract and Shadow Den levels plus the
 * actions recorded at their ticks, and the camp itself comes from the contract's key, so
 * a log replays to the same run in any JavaScript engine. Nothing in a run is random, and
 * it uses only exactly rounded arithmetic (no `Math.pow`, `**`, `Math.hypot`,
 * trigonometry, `Math.random` or clocks).
 */
import {
  SB_BITE,
  SB_BUSH_SENSE,
  SB_GUARD_INFO,
  SB_HERO,
  SB_KUNAI,
  SB_SEARCH,
  SB_SHOUT_RADIUS,
  SB_SMOKE,
  SB_SPLASH_RADIUS,
  SB_SPLASH_SECONDS,
  SB_SUSPICION,
  SB_TAKEDOWN_NOISE,
  SB_TPS,
  SB_TRAINING_EFFECT,
  SB_WADE_SPEED,
  type SbGuardKind,
  type SbStar,
  type SbTrainingLevels,
  sbPouchMarks,
} from "@/libs/silentBlade/content";
import {
  type SbLevel,
  type SbLevelRef,
  sbLevel,
  sbLevelKey,
} from "@/libs/silentBlade/level";
import {
  clearSight,
  findPath,
  inCircle,
  nearestDirection,
  resolveBlocks,
  SB_DIRECTIONS,
  segmentHitsBlock,
  segmentHitsCircle,
} from "@/libs/silentBlade/nav";
import type { SbRunResult } from "@/libs/silentBlade/progress";

/** Bumped whenever a change would replay an existing log differently. */
export const SB_SIM_VERSION = 3;
/** A run that has not ended by now ends as a failure, so no log runs forever. */
export const SB_MAX_SECONDS = 600;

/** What a run is played with: its contract and the player's Shadow Den levels. */
export interface SbRunConfig {
  level: SbLevelRef;
  training: SbTrainingLevels;
}

/** What a player can do at a tick; the action log records these. */
export type SbAction =
  /** Walk in one of the sixteen directions, or stand still with -1. */
  | ["move", number]
  /** Throw a smoke bomb at your feet. */
  | ["smoke"]
  /** Give up the contract. */
  | ["quit"];

/** What an outlaw is doing: at its post, wary, searching, hunting, heading back, held or down. */
export type SbGuardState =
  | "calm"
  | "suspicious"
  | "search"
  | "alert"
  | "return"
  | "grabbed"
  | "down";

/** An outlaw during a run. */
export interface SbGuard {
  id: number;
  kind: SbGuardKind;
  target: boolean;
  x: number;
  y: number;
  /** Unit vector the outlaw faces. */
  fx: number;
  fy: number;
  state: SbGuardState;
  /** 0 to 1; the alarm goes up at 1. */
  suspicion: number;
  /** The patrol stop it walks to next. */
  stop: number;
  /** Tick its wait at a stop or a sweep's end ends; 0 while it is not waiting. */
  waitUntil: number;
  /** Direction index it glances along while waiting, until `scanUntil`. */
  scan: number;
  scanUntil: number;
  /** Which end of its sweep a sentry turns toward. */
  sweepSide: 0 | 1;
  /** Where it last saw or heard something. */
  lastX: number;
  lastY: number;
  /** Tick it last saw the infiltrator, or heard what it is looking at. */
  lastSeen: number;
  /** Tick its search of the spot it reached ends; 0 until it gets there. */
  lookUntil: number;
  path: { x: number; y: number }[];
  pathAt: number;
  /** Tick it may throw or bite next. */
  attackAt: number;
  stunUntil: number;
  /** Comrades it has already found down. */
  found: number[];
}

/** A thrown kunai in flight. */
export interface SbKunai {
  id: number;
  x: number;
  y: number;
  vx: number;
  vy: number;
  until: number;
}

/** A smoke bomb's cloud, which blocks sight until it clears. */
export interface SbSmokeCloud {
  id: number;
  x: number;
  y: number;
  radius: number;
  until: number;
}

/** Something that happened during a tick, for the renderer's effects and sounds and the HUD's banners. */
export type SbEvent =
  | { type: "strike" }
  | { type: "takedown"; id: number; x: number; y: number; target: boolean }
  | { type: "suspect" }
  | { type: "alert" }
  | { type: "body" }
  | { type: "noise"; x: number; y: number; radius: number; kind: "splash" | "takedown" }
  | { type: "throw" }
  | { type: "bite"; id: number }
  | { type: "hurt" }
  | { type: "deflect"; x: number; y: number }
  | { type: "smoke"; x: number; y: number; radius: number }
  | { type: "substitute"; x: number; y: number }
  | { type: "pouch"; x: number; y: number; value: number }
  | { type: "bush" }
  | { type: "over"; won: boolean };

/** A run in progress: the infiltrator, the outlaws and everything in flight. */
export interface SbState {
  config: SbRunConfig;
  level: SbLevel;
  tick: number;
  nextId: number;
  hero: {
    x: number;
    y: number;
    /** Walking direction index, or -1 standing. */
    move: number;
    /** Last direction walked, which the infiltrator faces. */
    facing: number;
    hearts: number;
    maxHearts: number;
    smokes: number;
    substitutions: number;
    /** The takedown in progress, which holds the infiltrator still. */
    takedown: { id: number; until: number } | null;
    /** The infiltrator cannot be struck again before this tick. */
    guardUntil: number;
    inBush: boolean;
    /** Tick the next splash may sound. */
    splashAt: number;
  };
  guards: SbGuard[];
  kunai: SbKunai[];
  smokes: SbSmokeCloud[];
  /** Pouches still lying in the camp. */
  pouches: { id: number; x: number; y: number }[];
  marks: number;
  takedowns: number;
  /** Outlaws who raised the alarm. */
  alarms: number;
  over: boolean;
  won: boolean;
  events: SbEvent[];
}

const ticks = (seconds: number) => Math.max(1, Math.round(seconds * SB_TPS));
const takedownTicks = ticks(SB_HERO.takedownSeconds);

/** The grab starts before the simulation increments its tick. Both actors
 * share this phase even when the renderer receives several ticks at once. */
export const sbTakedownProgress = (
  { hero, tick }: Pick<SbState, "hero" | "tick">,
  ahead: number,
) => {
  if (!hero.takedown) return;
  const start = hero.takedown.until - takedownTicks + 1;
  return Math.max(0, Math.min(1, (tick - start + ahead) / takedownTicks));
};

/** A new run of a contract: the infiltrator at the camp's edge, every outlaw at its post. */
export const createSbRun = (config: SbRunConfig): SbState => {
  const level = sbLevel(config.level);
  const { training } = config;
  // One Breath leaves a single heart that neither Iron Body nor Substitution saves.
  const oneBreath = level.modifiers.includes("oneBreath");
  const maxHearts = oneBreath
    ? 1
    : SB_HERO.hearts + SB_TRAINING_EFFECT.vitality * training.vitality;
  let nextId = 1;
  const guards = level.guards.map((spec): SbGuard => {
    const facing = SB_DIRECTIONS[spec.facing] ?? { x: 0, y: 1 };
    return {
      id: nextId++,
      kind: spec.kind,
      target: spec.target,
      x: spec.x,
      y: spec.y,
      fx: facing.x,
      fy: facing.y,
      state: "calm",
      suspicion: 0,
      stop: spec.route.length > 1 ? 1 : 0,
      waitUntil: spec.route[0]?.wait ?? 0,
      scan: -1,
      scanUntil: 0,
      sweepSide: 0,
      lastX: spec.x,
      lastY: spec.y,
      lastSeen: 0,
      lookUntil: 0,
      path: [],
      pathAt: 0,
      attackAt: 0,
      stunUntil: 0,
      found: [],
    };
  });
  const pouches = level.pouches.map((pouch) => ({ id: nextId++, ...pouch }));
  return {
    config,
    level,
    tick: 0,
    nextId,
    hero: {
      x: level.start.x,
      y: level.start.y,
      move: -1,
      facing: 4,
      hearts: maxHearts,
      maxHearts,
      smokes: level.modifiers.includes("emptyPouch")
        ? 0
        : SB_HERO.smokes + SB_TRAINING_EFFECT.smoke * training.smoke,
      substitutions: oneBreath
        ? 0
        : SB_TRAINING_EFFECT.substitution * training.substitution,
      takedown: null,
      guardUntil: 0,
      inBush: false,
      splashAt: 0,
    },
    guards,
    kunai: [],
    smokes: [],
    pouches,
    marks: 0,
    takedowns: 0,
    alarms: 0,
    over: false,
    won: false,
    events: [],
  };
};

/** Seconds of the run simulated so far. */
export const sbSeconds = (state: Pick<SbState, "tick">) => state.tick / SB_TPS;

/** Targets still standing, and how many the contract asks for. */
export const sbTargets = (state: SbState) => {
  const targets = state.guards.filter((guard) => guard.target);
  return {
    left: targets.filter((guard) => guard.state !== "down").length,
    total: targets.length,
  };
};

/** The stars a finished run earned. */
export const sbStars = (state: SbState): SbStar[] => {
  if (!state.won) return [];
  const stars: SbStar[] = ["cleared"];
  if (state.alarms === 0) stars.push("ghost");
  if (sbSeconds(state) <= state.level.par) stars.push("swift");
  return stars;
};

/** What a finished run comes to, before any quest challenge. */
export const sbRunResult = (state: SbState): SbRunResult => ({
  key: sbLevelKey(state.config.level),
  starMarks: state.level.starMarks,
  won: state.won,
  stars: sbStars(state),
  seconds: Math.floor(sbSeconds(state)),
  takedowns: state.takedowns,
  alarms: state.alarms,
  pouchMarks: state.marks,
});

/** How far and how wide an outlaw sees: an alerted one looks about it, wider and further. */
export const sbVision = (state: SbState, guard: SbGuard) => {
  const { cosHalf } = SB_GUARD_INFO[guard.kind];
  const alert = guard.state === "alert";
  return {
    range: guardSpec(state, guard).range * (alert ? 1.15 : 1),
    cosHalf: alert ? cosHalf - 0.3 : cosHalf,
  };
};

/** Whether a run meets its quest challenge: a ghost challenge fails on any alarm. */
export const sbChallengeWon = (
  won: boolean,
  alarms: number,
  challenge?: { ghost: boolean },
) => won && !(challenge?.ghost && alarms > 0);

/**
 * Apply an action at the current tick, before the tick advances. Returns false when the
 * action does not apply, which a replay treats as a forged log.
 */
export const applySbAction = (state: SbState, action: SbAction): boolean => {
  if (state.over) return false;
  switch (action[0]) {
    case "move": {
      const direction = action[1];
      if (
        !Number.isInteger(direction) ||
        direction < -1 ||
        direction >= SB_DIRECTIONS.length
      )
        return false;
      state.hero.move = direction;
      if (direction >= 0 && !state.hero.takedown) state.hero.facing = direction;
      return true;
    }
    case "smoke": {
      const { hero } = state;
      if (hero.smokes <= 0) return false;
      hero.smokes--;
      throwSmoke(state, hero.x, hero.y);
      return true;
    }
    case "quit":
      endRun(state, false);
      return true;
  }
};

/** Advance one tick. Does nothing after the run ends. */
export const stepSb = (state: SbState) => {
  if (state.over) return;
  moveHero(state);
  finishTakedown(state);
  // The tick a contract ends on still counts, so a replay to the run's end tick plays it.
  if (!state.over) {
    state.smokes = state.smokes.filter((cloud) => cloud.until > state.tick);
    for (const guard of state.guards) updateGuard(state, guard);
    moveKunai(state);
    collectPouches(state);
    startTakedown(state);
  }
  state.tick++;
  if (!state.over && state.hero.hearts <= 0) endRun(state, false);
  if (!state.over && state.tick >= sbEndTick(state)) endRun(state, false);
};

/** The tick a run that has not been won by then fails: dawn, or the run's time limit. */
export const sbEndTick = (state: Pick<SbState, "level">) =>
  state.level.deadline === null
    ? SB_MAX_SECONDS * SB_TPS
    : Math.min(SB_MAX_SECONDS, state.level.deadline) * SB_TPS;

/** Whether the infiltrator stands still in a bush, hidden; Thin Brush hides nobody. */
export const sbHeroHidden = (state: Pick<SbState, "hero" | "level">) =>
  state.hero.inBush && standing(state) && !state.level.modifiers.includes("thinBrush");

/** The next legal position, shared by simulation ticks and between-tick rendering. */
export const sbHeroDestination = ({ hero, level, config }: SbState) => {
  const direction = SB_DIRECTIONS[hero.move];
  if (!direction || hero.takedown) return;
  const wading = level.ponds.some((pond) => inCircle(pond, hero.x, hero.y));
  const speed =
    ((SB_HERO.speed * (1 + SB_TRAINING_EFFECT.swiftness * config.training.swiftness)) /
      SB_TPS) *
    (wading ? SB_WADE_SPEED : 1);
  const next = resolveBlocks(
    level.blocks,
    level.half,
    hero.x + direction.x * speed,
    hero.y + direction.y * speed,
    SB_HERO.radius,
  );
  return { ...next, wading };
};

/** How far from body to body an unaware outlaw can be taken down. */
const sbReach = (state: SbState) =>
  SB_HERO.reach + SB_TRAINING_EFFECT.reach * state.config.training.reach;

const moveHero = (state: SbState) => {
  const { hero, level } = state;
  const wasInBush = hero.inBush;
  const next = sbHeroDestination(state);
  if (next) {
    hero.x = next.x;
    hero.y = next.y;
    if (next.wading && state.tick >= hero.splashAt) {
      hero.splashAt = state.tick + ticks(SB_SPLASH_SECONDS);
      makeNoise(state, hero.x, hero.y, SB_SPLASH_RADIUS, "splash");
    }
  }
  hero.inBush = level.bushes.some((bush) => inCircle(bush, hero.x, hero.y, -0.1));
  if (hero.inBush && !wasInBush) state.events.push({ type: "bush" });
};

/** Whether the infiltrator stands still this tick. */
const standing = (state: Pick<SbState, "hero">) =>
  state.hero.move < 0 || !!state.hero.takedown;

// Outlaws

const updateGuard = (state: SbState, guard: SbGuard) => {
  if (guard.state === "down" || guard.state === "grabbed") return;
  const { tick } = state;
  if (tick < guard.stunUntil) {
    // Dazed in the smoke: it staggers on the spot, looking about.
    turnBy(guard, 0.08);
    return;
  }
  if (guard.stunUntil > 0 && tick === guard.stunUntil) {
    guard.stunUntil = 0;
    beginSearch(guard, guard.x, guard.y, tick);
  }
  perceive(state, guard);
  if (guard.state === "alert") chase(state, guard);
  else if (guard.state === "suspicious") watch(state, guard);
  else if (guard.state === "search") search(state, guard);
  else if (guard.state === "return") goBack(state, guard);
  else patrol(state, guard);
};

/** What an outlaw sees this tick: the infiltrator, and comrades found down. */
const perceive = (state: SbState, guard: SbGuard) => {
  const { hero, tick } = state;
  const spec = SB_GUARD_INFO[guard.kind];
  const levelSpec = guardSpec(state, guard);
  const alert = guard.state === "alert";
  const { range, cosHalf } = sbVision(state, guard);
  const dx = hero.x - guard.x,
    dy = hero.y - guard.y;
  const squared = dx * dx + dy * dy;
  let sees = false;
  let distance = 0;
  if (squared <= range * range) {
    distance = Math.sqrt(squared);
    const touching = distance <= spec.radius + SB_HERO.radius + 0.2;
    const facing = distance > 0 ? (guard.fx * dx + guard.fy * dy) / distance : 1;
    const hidden = sbHeroHidden(state) && distance > SB_BUSH_SENSE && !alert;
    sees =
      (touching || facing >= cosHalf) &&
      !hidden &&
      hasSight(state, guard.x, guard.y, hero.x, hero.y);
  }
  if (sees) {
    guard.lastX = hero.x;
    guard.lastY = hero.y;
    guard.lastSeen = tick;
    if (alert) return;
    const share = distance / range;
    const blend = 1 - SB_TRAINING_EFFECT.blend * state.config.training.blend;
    const rate =
      (SB_SUSPICION.edge + SB_SUSPICION.near * (1 - share)) *
      levelSpec.keenness *
      blend *
      (standing(state) ? SB_SUSPICION.still : 1) *
      (hero.inBush ? SB_SUSPICION.bush : 1);
    guard.suspicion = Math.min(1, guard.suspicion + rate / SB_TPS);
    if (guard.state !== "suspicious") {
      guard.state = "suspicious";
      guard.path = [];
      state.events.push({ type: "suspect" });
    }
    if (guard.suspicion >= 1) raiseAlarm(state, guard);
    return;
  }
  if (!alert)
    guard.suspicion = Math.max(0, guard.suspicion - SB_SUSPICION.decay / SB_TPS);
  // Comrades found down send it searching where they lie.
  if (alert) return;
  for (const other of state.guards) {
    if (other.state !== "down" || guard.found.includes(other.id)) continue;
    const ox = other.x - guard.x,
      oy = other.y - guard.y;
    const away = ox * ox + oy * oy;
    if (away > range * range) continue;
    const length = Math.sqrt(away);
    if (length > 0 && (guard.fx * ox + guard.fy * oy) / length < cosHalf) continue;
    if (!hasSight(state, guard.x, guard.y, other.x, other.y)) continue;
    guard.found.push(other.id);
    guard.suspicion = Math.max(guard.suspicion, 0.5);
    beginSearch(guard, other.x, other.y, tick);
    state.events.push({ type: "body" });
    return;
  }
};

const raiseAlarm = (state: SbState, guard: SbGuard) => {
  const { tick } = state;
  guard.state = "alert";
  guard.suspicion = 1;
  guard.attackAt = tick + ticks(SB_KUNAI.windupSeconds);
  guard.path = [];
  guard.pathAt = 0;
  state.alarms++;
  state.events.push({ type: "alert" });
  // The elusive target hears the shout and slips away; the contract is lost.
  if (state.level.fleesOnAlarm) {
    endRun(state, false);
    return;
  }
  // The shout sends comrades nearby looking where it pointed.
  for (const other of state.guards) {
    if (other === guard || other.state === "alert") continue;
    if (other.state === "down" || other.state === "grabbed" || tick < other.stunUntil)
      continue;
    const dx = other.x - guard.x,
      dy = other.y - guard.y;
    if (dx * dx + dy * dy > SB_SHOUT_RADIUS * SB_SHOUT_RADIUS) continue;
    other.suspicion = Math.max(other.suspicion, 0.6);
    beginSearch(other, guard.lastX, guard.lastY, tick);
  }
};

const beginSearch = (guard: SbGuard, x: number, y: number, tick: number) => {
  guard.state = "search";
  guard.lastX = x;
  guard.lastY = y;
  guard.lastSeen = tick;
  guard.lookUntil = 0;
  guard.path = [];
  guard.pathAt = 0;
};

/** A suspicious outlaw stops and stares; out of sight a while, it goes to look. */
const watch = (state: SbState, guard: SbGuard) => {
  turnToward(guard, guard.lastX - guard.x, guard.lastY - guard.y, 0.25);
  if (state.tick - guard.lastSeen < ticks(SB_SUSPICION.lookAfterSeconds)) return;
  if (guard.suspicion > 0.15) beginSearch(guard, guard.lastX, guard.lastY, state.tick);
  else guard.state = "return";
};

const search = (state: SbState, guard: SbGuard) => {
  const { tick } = state;
  if (guard.lookUntil > 0) {
    // At the spot: look about, then give up and go back.
    turnBy(guard, 0.06);
    if (tick >= guard.lookUntil) {
      guard.state = "return";
      guard.path = [];
      guard.pathAt = 0;
    }
    return;
  }
  const arrived = walkTo(
    state,
    guard,
    guard.lastX,
    guard.lastY,
    guardSpec(state, guard).chase * 0.75,
  );
  if (arrived) guard.lookUntil = tick + ticks(SB_SEARCH.lookSeconds);
};

const goBack = (state: SbState, guard: SbGuard) => {
  const spec = guardSpec(state, guard);
  const post = spec.route[guard.kind === "sentry" ? 0 : guard.stop] ?? spec.route[0];
  if (!post) {
    guard.state = "calm";
    return;
  }
  if (walkTo(state, guard, post.x, post.y, Math.max(spec.speed, 1.4))) {
    guard.state = "calm";
    guard.suspicion = 0;
    guard.path = [];
    guard.waitUntil = state.tick + post.wait;
  }
};

const patrol = (state: SbState, guard: SbGuard) => {
  const spec = guardSpec(state, guard);
  const { tick } = state;
  if (spec.sweep) {
    const post = spec.route[0];
    if (
      post &&
      (guard.x - post.x) * (guard.x - post.x) +
        (guard.y - post.y) * (guard.y - post.y) >
        0.04
    ) {
      walkTo(state, guard, post.x, post.y, 1.4);
      return;
    }
    const side = SB_DIRECTIONS[spec.sweep[guard.sweepSide]] ?? { x: 0, y: 1 };
    const aligned = turnToward(guard, side.x, side.y, 0.05);
    if (!aligned) return;
    if (guard.waitUntil === 0) guard.waitUntil = tick + (post?.wait ?? 30);
    else if (tick >= guard.waitUntil) {
      guard.waitUntil = 0;
      guard.sweepSide = guard.sweepSide === 0 ? 1 : 0;
    }
    return;
  }
  const stop = spec.route[guard.stop];
  if (!stop) return;
  if (tick < guard.waitUntil) {
    // Waiting at a stop, it glances aside, then turns to face the next leg.
    const glance = SB_DIRECTIONS[guard.scan];
    if (glance && tick < guard.scanUntil) turnToward(guard, glance.x, glance.y, 0.08);
    else turnToward(guard, stop.x - guard.x, stop.y - guard.y, 0.08);
    return;
  }
  if (walkTo(state, guard, stop.x, stop.y, spec.speed, true)) {
    guard.waitUntil = tick + stop.wait;
    guard.scan = stop.look;
    guard.scanUntil = tick + Math.floor(stop.wait / 2);
    guard.stop = (guard.stop + 1) % spec.route.length;
  }
};

const chase = (state: SbState, guard: SbGuard) => {
  const { hero, tick } = state;
  const spec = guardSpec(state, guard);
  const info = SB_GUARD_INFO[guard.kind];
  const sees = guard.lastSeen === tick;
  if (!sees && tick - guard.lastSeen >= ticks(SB_SEARCH.loseSeconds)) {
    beginSearch(guard, guard.lastX, guard.lastY, tick);
    guard.suspicion = 0.6;
    return;
  }
  const dx = hero.x - guard.x,
    dy = hero.y - guard.y;
  const distance = Math.sqrt(dx * dx + dy * dy);
  if (info.bites) {
    if (distance > SB_BITE.reach)
      walkTo(state, guard, guard.lastX, guard.lastY, spec.chase);
    else turnToward(guard, dx, dy, 0.3);
    if (distance <= SB_BITE.reach && tick >= guard.attackAt) {
      guard.attackAt = tick + ticks(SB_BITE.everySeconds);
      state.events.push({ type: "bite", id: guard.id });
      hurtHero(state);
    }
    return;
  }
  const inRange = sees && distance <= SB_KUNAI.range;
  if (inRange) turnToward(guard, dx, dy, 0.3);
  // Throwers keep their distance once they have a clear throw.
  if (!inRange || distance > SB_KUNAI.range * 0.6)
    walkTo(state, guard, guard.lastX, guard.lastY, spec.chase);
  if (inRange && tick >= guard.attackAt) {
    guard.attackAt = tick + ticks(SB_KUNAI.everySeconds);
    const speed = SB_KUNAI.speed / SB_TPS;
    const length = distance || 1;
    state.kunai.push({
      id: state.nextId++,
      x: guard.x,
      y: guard.y,
      vx: (dx / length) * speed,
      vy: (dy / length) * speed,
      until: tick + ticks(SB_KUNAI.lifeSeconds),
    });
    state.events.push({ type: "throw" });
  }
};

/**
 * Walk toward a point at `speed` units a second, along a found path when the straight way
 * is blocked; returns true on arrival. Patrols walk their legs straight.
 */
const walkTo = (
  state: SbState,
  guard: SbGuard,
  x: number,
  y: number,
  speed: number,
  straight = false,
) => {
  const { level, tick } = state;
  const step = speed / SB_TPS;
  const radius = SB_GUARD_INFO[guard.kind].radius;
  let goalX = x,
    goalY = y;
  if (!straight) {
    if (guard.path.length === 0 || tick - guard.pathAt >= ticks(0.5)) {
      guard.path = findPath(level.nav, guard.x, guard.y, x, y);
      guard.pathAt = tick;
      if (guard.path.length === 0) return true;
    }
    const corner = guard.path[0];
    if (corner) {
      goalX = corner.x;
      goalY = corner.y;
    }
  }
  const dx = goalX - guard.x,
    dy = goalY - guard.y;
  const distance = Math.sqrt(dx * dx + dy * dy);
  if (distance <= step) {
    guard.x = goalX;
    guard.y = goalY;
    if (!straight && guard.path.length > 1) {
      guard.path.shift();
      return false;
    }
    guard.path = [];
    return true;
  }
  const next = resolveBlocks(
    level.blocks,
    level.half,
    guard.x + (dx / distance) * step,
    guard.y + (dy / distance) * step,
    radius,
  );
  guard.x = next.x;
  guard.y = next.y;
  turnToward(guard, dx, dy, 0.15);
  return false;
};

/** Turn the outlaw's facing toward (x, y) by a share of the gap; true once it faces it. */
const turnToward = (guard: SbGuard, x: number, y: number, share: number) => {
  const length = Math.sqrt(x * x + y * y);
  if (length < 1e-6) return true;
  const tx = x / length,
    ty = y / length;
  const { fx, fy } = guard;
  // Near opposite headings a linear blend stalls. Step along the shorter arc,
  // breaking an exact tie counterclockwise so every replay takes the same side.
  if (fx * tx + fy * ty < -0.9) {
    turnBy(guard, fx * ty - fy * tx < 0 ? -share : share);
    return false;
  }
  const bx = fx + (tx - fx) * share,
    by = fy + (ty - fy) * share;
  const blended = Math.sqrt(bx * bx + by * by) || 1;
  guard.fx = bx / blended;
  guard.fy = by / blended;
  return guard.fx * tx + guard.fy * ty > 0.995;
};

/** Advance along the tangent, then normalise to keep the sight direction unit length. */
const turnBy = (guard: SbGuard, share: number) => {
  const bx = guard.fx - guard.fy * share,
    by = guard.fy + guard.fx * share;
  const length = Math.sqrt(bx * bx + by * by) || 1;
  guard.fx = bx / length;
  guard.fy = by / length;
};

/** The share of a smoke cloud's radius that stops sight. */
export const SB_SMOKE_SIGHT = 0.85;

/** Whether nothing solid or smoky stands between two points. */
const hasSight = (state: SbState, ax: number, ay: number, bx: number, by: number) => {
  if (!clearSight(state.level.blocks, ax, ay, bx, by)) return false;
  for (const cloud of state.smokes)
    if (
      segmentHitsCircle(ax, ay, bx, by, cloud.x, cloud.y, cloud.radius * SB_SMOKE_SIGHT)
    )
      return false;
  return true;
};

const makeNoise = (
  state: SbState,
  x: number,
  y: number,
  radius: number,
  kind: "splash" | "takedown",
) => {
  state.events.push({ type: "noise", x, y, radius, kind });
  for (const guard of state.guards) {
    if (guard.state === "down" || guard.state === "grabbed" || guard.state === "alert")
      continue;
    if (state.tick < guard.stunUntil) continue;
    const dx = guard.x - x,
      dy = guard.y - y;
    if (dx * dx + dy * dy > radius * radius) continue;
    // It turns to where it heard the sound, and goes to look if nothing shows.
    guard.lastX = x;
    guard.lastY = y;
    guard.lastSeen = state.tick;
    guard.suspicion = Math.max(guard.suspicion, 0.25);
    if (guard.state !== "suspicious") {
      guard.state = "suspicious";
      guard.path = [];
      state.events.push({ type: "suspect" });
    }
  }
};

const throwSmoke = (state: SbState, x: number, y: number) => {
  const { tick } = state;
  state.smokes.push({
    id: state.nextId++,
    x,
    y,
    radius: SB_SMOKE.radius,
    until: tick + ticks(SB_SMOKE.seconds),
  });
  state.events.push({ type: "smoke", x, y, radius: SB_SMOKE.radius });
  for (const guard of state.guards) {
    if (guard.state === "down" || guard.state === "grabbed") continue;
    const dx = guard.x - x,
      dy = guard.y - y;
    const reach = SB_SMOKE.radius + 0.4;
    if (dx * dx + dy * dy > reach * reach) continue;
    guard.stunUntil = tick + ticks(SB_SMOKE.stunSeconds);
    guard.suspicion = Math.min(guard.suspicion, 0.4);
    if (guard.state === "alert") guard.state = "search";
  }
};

// The infiltrator's blade

const startTakedown = (state: SbState) => {
  const { hero } = state;
  if (hero.takedown || state.over) return;
  const reach = sbReach(state);
  let best: SbGuard | null = null,
    bestSquared = Number.POSITIVE_INFINITY;
  for (const guard of state.guards) {
    if (guard.state === "down" || guard.state === "grabbed") continue;
    const info = SB_GUARD_INFO[guard.kind];
    const dazed = state.tick < guard.stunUntil;
    if (guard.state === "alert" && !dazed) continue;
    const dx = hero.x - guard.x,
      dy = hero.y - guard.y;
    const squared = dx * dx + dy * dy;
    const limit = SB_HERO.radius + info.radius + reach;
    if (squared > limit * limit || squared >= bestSquared) continue;
    if (info.fromBehind && !dazed) {
      const length = Math.sqrt(squared) || 1;
      if ((guard.fx * dx + guard.fy * dy) / length > 0.2) continue;
    }
    best = guard;
    bestSquared = squared;
  }
  if (!best) return;
  best.state = "grabbed";
  best.path = [];
  hero.takedown = { id: best.id, until: state.tick + takedownTicks };
  const dx = best.x - hero.x,
    dy = best.y - hero.y;
  if (dx !== 0 || dy !== 0) hero.facing = nearestDirection(dx, dy);
  state.events.push({ type: "strike" });
};

const finishTakedown = (state: SbState) => {
  const { hero } = state;
  if (!hero.takedown || state.tick < hero.takedown.until) return;
  const guard = state.guards.find((entry) => entry.id === hero.takedown?.id);
  hero.takedown = null;
  // A held direction does not send another move when control returns.
  if (hero.move >= 0) hero.facing = hero.move;
  if (!guard) return;
  guard.state = "down";
  guard.suspicion = 0;
  state.takedowns++;
  state.events.push({
    type: "takedown",
    id: guard.id,
    x: guard.x,
    y: guard.y,
    target: guard.target,
  });
  makeNoise(state, guard.x, guard.y, SB_TAKEDOWN_NOISE, "takedown");
  if (state.guards.every((entry) => !entry.target || entry.state === "down"))
    endRun(state, true);
};

const hurtHero = (state: SbState) => {
  const { hero, tick } = state;
  if (tick < hero.guardUntil || state.over) return;
  hero.guardUntil = tick + ticks(SB_HERO.guardSeconds);
  if (hero.hearts > 1 || hero.substitutions <= 0) {
    hero.hearts--;
    state.events.push({ type: "hurt" });
    return;
  }
  // The blow strikes a log instead, and the pursuers lose track in the confusion.
  hero.substitutions--;
  hero.guardUntil = tick + ticks(SB_HERO.guardSeconds * 2);
  state.events.push({ type: "substitute", x: hero.x, y: hero.y });
  for (const guard of state.guards)
    if (guard.state === "alert") {
      guard.stunUntil = tick + ticks(1.2);
      guard.suspicion = 0.6;
      guard.state = "search";
      guard.lastX = hero.x;
      guard.lastY = hero.y;
    }
};

const moveKunai = (state: SbState) => {
  const { hero, level, tick } = state;
  const reach = SB_HERO.radius + 0.12;
  state.kunai = state.kunai.filter((kunai) => {
    const nx = kunai.x + kunai.vx,
      ny = kunai.y + kunai.vy;
    if (
      level.blocks.some((block) => segmentHitsBlock(kunai.x, kunai.y, nx, ny, block))
    ) {
      state.events.push({ type: "deflect", x: nx, y: ny });
      return false;
    }
    if (segmentHitsCircle(kunai.x, kunai.y, nx, ny, hero.x, hero.y, reach)) {
      hurtHero(state);
      return false;
    }
    kunai.x = nx;
    kunai.y = ny;
    return tick < kunai.until;
  });
};

const collectPouches = (state: SbState) => {
  const { hero } = state;
  state.pouches = state.pouches.filter((pouch) => {
    const dx = pouch.x - hero.x,
      dy = pouch.y - hero.y;
    if (dx * dx + dy * dy > 0.6 * 0.6) return true;
    const value = sbPouchMarks(state.level.difficulty);
    state.marks += value;
    state.events.push({ type: "pouch", x: pouch.x, y: pouch.y, value });
    return false;
  });
};

const endRun = (state: SbState, won: boolean) => {
  state.over = true;
  state.won = won;
  state.events.push({ type: "over", won });
};

// Helpers

const guardSpec = (state: SbState, guard: SbGuard) => {
  const spec = state.level.guards[guard.id - 1];
  if (!spec) throw new Error(`Silent Blade outlaw ${guard.id} has no post`);
  return spec;
};

/** A replay in progress: a run, its log and how far through both it has come. */
export interface SbReplay {
  state: SbState;
  actions: readonly [tick: number, action: SbAction][];
  index: number;
  /** Why the log stopped replaying, if it did not fit the run. */
  invalid: string | null;
}

/** Start replaying a run's action log from its first tick. */
export const createSbReplay = (
  config: SbRunConfig,
  actions: readonly [tick: number, action: SbAction][],
): SbReplay => ({ state: createSbRun(config), actions, index: 0, invalid: null });

/**
 * Advance a replay by up to `maxTicks` toward `endTick`, applying each action at its
 * tick. Returns true once it has stopped: at `endTick`, when the run ends, or when the
 * log does not fit the run (`invalid` says why). Slicing never changes the result.
 */
export const advanceSbReplay = (
  replay: SbReplay,
  endTick: number,
  maxTicks: number,
) => {
  const { state, actions } = replay;
  for (let stepped = 0; ; stepped++) {
    while (replay.index < actions.length && actions[replay.index]?.[0] === state.tick) {
      const entry = actions[replay.index++];
      if (entry && !applySbAction(state, entry[1])) {
        replay.invalid = `Action ${replay.index - 1} does not apply at tick ${state.tick}`;
        return true;
      }
    }
    state.events.length = 0;
    if (state.tick >= endTick || state.over) {
      if (replay.index < actions.length)
        replay.invalid = "The log runs past the run's end";
      return true;
    }
    if ((actions[replay.index]?.[0] ?? Number.POSITIVE_INFINITY) < state.tick) {
      replay.invalid = "The log runs backwards in time";
      return true;
    }
    if (stepped >= maxTicks) return false;
    stepSb(state);
  }
};

/** Replay a log in one go; throws when the log does not fit the run. */
export const replaySb = (
  config: SbRunConfig,
  actions: [tick: number, action: SbAction][],
  endTick: number,
) => {
  const replay = createSbReplay(config, actions);
  advanceSbReplay(replay, endTick, Number.POSITIVE_INFINITY);
  if (replay.invalid) throw new Error(replay.invalid);
  return replay.state;
};
