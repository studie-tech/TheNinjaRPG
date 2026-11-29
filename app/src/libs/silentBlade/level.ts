/**
 * Silent Blade camps: every contract's layout, outlaws and patrols, built from its key.
 *
 * A contract's camp is the same for every player and on every replay: its key seeds the
 * layout, so the server rebuilds the exact camp a claim was played in. Camps keep a few
 * promises: the start is clear and unseen, every outlaw and pouch can be reached, and
 * patrols only walk paths they can see along. Exactly rounded arithmetic only.
 */
import {
  SB_CONTRACTS,
  SB_DAILY_DIFFICULTIES,
  SB_ELUSIVE_DIFFICULTIES,
  SB_ELUSIVE_MODIFIERS,
  SB_ELUSIVE_STAR_SHARE,
  SB_GUARD_INFO,
  SB_HERO,
  SB_MODIFIER_EFFECT,
  SB_MODIFIERS,
  SB_REGION_INFO,
  SB_REGIONS,
  type SbGuardKind,
  type SbModifier,
  type SbRegion,
  sbDifficulty,
  sbDifficultyScale,
  sbHeatDifficulty,
  sbHeatModifiers,
  sbStarMarks,
} from "@/libs/silentBlade/content";
import {
  buildNav,
  cellAt,
  cellCentre,
  clearSight,
  floodSteps,
  inCircle,
  isFree,
  nearBlock,
  nearestDirection,
  SB_DIRECTIONS,
  SB_NAV_CELL,
  type SbBlock,
  type SbCircle,
  type SbNav,
  walkable,
} from "@/libs/silentBlade/nav";
import { sbContractKey, sbHeatKey } from "@/libs/silentBlade/progress";
import { createRng, type Rng } from "@/libs/towerDefense/rng";

/**
 * Which contract a run plays: one of a region's, the day's shared contract, a region's
 * heat level, or the week's elusive contract. A week is named by its Monday in UTC.
 */
export type SbLevelRef =
  | { kind: "contract"; region: SbRegion; index: number }
  | { kind: "daily"; day: string }
  | { kind: "heat"; region: SbRegion; heat: number }
  | { kind: "elusive"; week: string };

/** A stop on an outlaw's patrol. */
export interface SbWaypoint {
  x: number;
  y: number;
  /** Ticks the outlaw waits here before walking on. */
  wait: number;
  /** Direction index it looks along for the first half of its wait, or -1. */
  look: number;
}

export interface SbGuardSpec {
  kind: SbGuardKind;
  /** Whether the contract asks for this outlaw's takedown. */
  target: boolean;
  x: number;
  y: number;
  /** Direction index the outlaw first faces. */
  facing: number;
  /** A patrol walked in a loop; a single stop for sentries. */
  route: SbWaypoint[];
  /** The two direction indices a sentry turns between. */
  sweep: [number, number] | null;
  /** Vision range and suspicion speed after the contract's difficulty. */
  range: number;
  keenness: number;
  speed: number;
  chase: number;
}

export interface SbLevel {
  key: string;
  ref: SbLevelRef;
  region: SbRegion;
  difficulty: number;
  /** Half the side of the square camp, in units. */
  half: number;
  blocks: SbBlock[];
  ponds: SbCircle[];
  bushes: SbCircle[];
  start: { x: number; y: number };
  guards: SbGuardSpec[];
  pouches: { x: number; y: number }[];
  /** Seconds a clean run should take, for the swift star. */
  par: number;
  /** Rules the camp plays under: a heat level's, or the elusive contract's. */
  modifiers: SbModifier[];
  /** Seconds after which the contract fails, under the dawn deadline. */
  deadline: number | null;
  /** The elusive target flees the moment anyone raises the alarm, failing the contract. */
  fleesOnAlarm: boolean;
  /** Marks one star of this contract is worth the first time it is earned. */
  starMarks: number;
  nav: SbNav;
}

/** The key a contract's records, receipts and leaderboard use. */
export const sbLevelKey = (ref: SbLevelRef) => {
  switch (ref.kind) {
    case "daily":
      return `daily-${ref.day}`;
    case "heat":
      return sbHeatKey(ref.region, ref.heat);
    case "elusive":
      return `elusive-${ref.week}`;
    case "contract":
      return sbContractKey(ref.region, ref.index);
  }
};

/** The region and difficulty of the day's shared contract: every day of the week differs. */
export const sbDailyPlan = (day: string) => {
  const rng = createRng(`silentBlade:daily:${day}`);
  const difficulty =
    SB_DAILY_DIFFICULTIES[rng.int(SB_DAILY_DIFFICULTIES.length)] ??
    SB_DAILY_DIFFICULTIES[0];
  const region = SB_REGIONS[rng.int(SB_REGIONS.length)] ?? "horizon";
  return { region, difficulty };
};

/**
 * The week's elusive contract: a region, a difficulty from the hardest camps and two rules
 * of its own, the same for everyone that week. Its only target is the camp's captain.
 */
export const sbElusivePlan = (week: string) => {
  const rng = createRng(`silentBlade:elusive:${week}`);
  const difficulty =
    SB_ELUSIVE_DIFFICULTIES[rng.int(SB_ELUSIVE_DIFFICULTIES.length)] ??
    SB_ELUSIVE_DIFFICULTIES[0];
  const region = SB_REGIONS[rng.int(SB_REGIONS.length)] ?? "horizon";
  const pool = [...SB_MODIFIERS];
  const modifiers: SbModifier[] = [];
  while (modifiers.length < SB_ELUSIVE_MODIFIERS && pool.length > 0) {
    const [picked] = pool.splice(rng.int(pool.length), 1);
    if (picked) modifiers.push(picked);
  }
  // Listed in the order the rules are always shown in.
  modifiers.sort((a, b) => SB_MODIFIERS.indexOf(a) - SB_MODIFIERS.indexOf(b));
  return { region, difficulty, modifiers };
};

/** How a contract's camp is built: where, how hard, and the rules it plays under. */
const planOf = (ref: SbLevelRef) => {
  switch (ref.kind) {
    case "daily": {
      const plan = sbDailyPlan(ref.day);
      return {
        ...plan,
        finale: false,
        lone: false,
        modifiers: [] as SbModifier[],
        starMarks: sbStarMarks(plan.difficulty),
      };
    }
    case "heat": {
      // A heat level is a captain's camp in the region, laid out anew and grown harder
      // with each level, under its rules.
      const difficulty = sbHeatDifficulty(ref.region, ref.heat);
      return {
        region: ref.region,
        difficulty,
        finale: true,
        lone: false,
        modifiers: [...sbHeatModifiers(ref.region, ref.heat)],
        starMarks: sbStarMarks(difficulty),
      };
    }
    case "elusive": {
      const plan = sbElusivePlan(ref.week);
      return {
        ...plan,
        finale: true,
        lone: true,
        starMarks: sbStarMarks(plan.difficulty) * SB_ELUSIVE_STAR_SHARE,
      };
    }
    case "contract": {
      const difficulty = sbDifficulty(ref.region, ref.index);
      return {
        region: ref.region,
        difficulty,
        finale: ref.index === SB_CONTRACTS - 1,
        lone: false,
        modifiers: [] as SbModifier[],
        starMarks: sbStarMarks(difficulty),
      };
    }
  }
};

type SbCampPlanOf = ReturnType<typeof planOf>;

const cache = new Map<string, SbLevel>();

/** The camp of a contract; built once per key and shared, since nothing changes it. */
export const sbLevel = (ref: SbLevelRef): SbLevel => {
  const key = sbLevelKey(ref);
  const cached = cache.get(key);
  if (cached) return cached;
  const level = buildLevel(key, ref, planOf(ref));
  if (cache.size > 64) cache.clear();
  cache.set(key, level);
  return level;
};

/** Units around the start kept free of blocks, outlaws and their sight. */
const START_CLEAR = 3;

const buildLevel = (key: string, ref: SbLevelRef, plan: SbCampPlanOf): SbLevel => {
  const rng = createRng(`silentBlade:${key}`);
  const total = guardCount(plan.difficulty, plan.modifiers);
  // A camp that fails a promise is laid out again from where the generator stands.
  let fallback: SbLevel | null = null;
  for (let attempt = 0; attempt < 40; attempt++) {
    const level = tryLevel(rng, key, ref, plan);
    if (level && level.guards.length >= total) return level;
    fallback ??= level;
  }
  if (fallback) return fallback;
  throw new Error(`Silent Blade could not lay out ${key}`);
};

const guardCount = (difficulty: number, modifiers: readonly SbModifier[]) =>
  Math.min(12, 2 + Math.floor(difficulty * 0.25)) +
  (modifiers.includes("reinforced") ? SB_MODIFIER_EFFECT.reinforced : 0);

const tryLevel = (
  rng: Rng,
  key: string,
  ref: SbLevelRef,
  plan: SbCampPlanOf,
): SbLevel | null => {
  const { region, difficulty, finale, modifiers } = plan;
  const info = SB_REGION_INFO[region];
  const camp = info.camp;
  const grow = 1 + difficulty * 0.025;
  const half = 8 + Math.min(6, difficulty * 0.15);
  const start = { x: 0, y: -half + 1.2 };
  const blocks: SbBlock[] = [];
  const ponds: SbCircle[] = [];
  const bushes: SbCircle[] = [];
  const within = (margin: number) => (rng.next() * 2 - 1) * (half - margin);
  const nearStart = (x: number, y: number, margin: number) => {
    const dx = x - start.x,
      dy = y - start.y;
    return dx * dx + dy * dy < (START_CLEAR + margin) * (START_CLEAR + margin);
  };
  /** Whether a new block keeps a walking gap from every other block. */
  const spaced = (block: SbBlock, gap: number) =>
    blocks.every((other) => {
      const ex = block.hw + other.hw + gap,
        ey = block.hh + other.hh + gap;
      return Math.abs(block.x - other.x) >= ex || Math.abs(block.y - other.y) >= ey;
    });

  // Ponds first: water outlaws walk around and the infiltrator wades through.
  for (let i = 0; i < camp.ponds; i++)
    for (let attempt = 0; attempt < 30; attempt++) {
      const radius = 1.2 + rng.next() * 1.1;
      const x = within(radius + 1.2),
        y = within(radius + 1.2);
      if (nearStart(x, y, radius)) continue;
      if (!ponds.every((pond) => !inCircle(pond, x, y, radius + 2))) continue;
      ponds.push({ x, y, radius });
      break;
    }
  const dry = (x: number, y: number, margin: number) =>
    ponds.every((pond) => !inCircle(pond, x, y, margin));

  // Huts, tents and stalls, then crates and barrels, all with room to walk between.
  const place = (
    kind: SbBlock["kind"],
    count: number,
    size: () => { hw: number; hh: number; round: boolean },
    gap: number,
  ) => {
    for (let i = 0; i < count; i++)
      for (let attempt = 0; attempt < 40; attempt++) {
        const { hw, hh, round } = size();
        const x = within(hw + 0.6),
          y = within(hh + 0.6);
        const block: SbBlock = { kind, x, y, hw, hh, round };
        if (nearStart(x, y, Math.max(hw, hh))) continue;
        if (!dry(x, y, Math.max(hw, hh) + 0.9)) continue;
        if (!spaced(block, gap)) continue;
        blocks.push(block);
        break;
      }
  };
  place(
    "hut",
    Math.round(camp.huts * grow),
    () => {
      const wide = rng.next() < 0.6;
      const long = 1.1 + rng.next() * 0.5,
        short = 0.75 + rng.next() * 0.3;
      return { hw: wide ? long : short, hh: wide ? short : long, round: false };
    },
    1.6,
  );
  place(
    "crate",
    Math.round(camp.crates * grow),
    () => {
      const double = rng.next() < 0.35;
      return { hw: double ? 0.8 : 0.42, hh: 0.42, round: false };
    },
    1.3,
  );
  place(
    "tree",
    Math.round(camp.trees * grow),
    () => ({ hw: 0.42, hh: 0.42, round: true }),
    1.2,
  );
  place(
    "rock",
    Math.round(camp.rocks * grow),
    () => {
      const radius = 0.45 + rng.next() * 0.3;
      return { hw: radius, hh: radius, round: true };
    },
    1.2,
  );

  // Bushes to hide in, a couple of them close to the start.
  const bushCount = Math.round(camp.bushes * grow);
  for (let i = 0; i < bushCount; i++)
    for (let attempt = 0; attempt < 30; attempt++) {
      const radius = 0.7 + rng.next() * 0.35;
      const near = i < 2;
      const x = near ? (rng.next() * 2 - 1) * 4 : within(radius + 0.4),
        y = near ? start.y + 2.6 + rng.next() * 2.5 : within(radius + 0.4);
      if (Math.max(Math.abs(x), Math.abs(y)) > half - radius - 0.3) continue;
      if (!dry(x, y, radius + 0.2)) continue;
      if (blocks.some((block) => nearBlock(block, x, y, radius + 0.15))) continue;
      if (!bushes.every((bush) => !inCircle(bush, x, y, radius + 0.4))) continue;
      bushes.push({ x, y, radius });
      break;
    }

  const nav = buildNav(half, blocks, ponds);
  const startCell = cellAt(nav, start.x, start.y);
  const steps = floodSteps(nav, startCell);
  let open = 0,
    reached = 0;
  for (let cell = 0; cell < nav.blocked.length; cell++) {
    if (nav.blocked[cell] !== 0) continue;
    open++;
    if ((steps[cell] ?? -1) >= 0) reached++;
  }
  // Most of the camp must be one walkable space.
  if (open === 0 || reached / open < 0.85) return null;
  const reachable = (x: number, y: number) => (steps[cellAt(nav, x, y)] ?? -1) >= 0;
  const freeCells: number[] = [];
  for (let cell = 0; cell < nav.blocked.length; cell++)
    if ((steps[cell] ?? -1) >= 0) freeCells.push(cell);
  const pointOf = (cell: number) => {
    const col = cell % nav.cols;
    return cellCentre(nav, col, (cell - col) / nav.cols);
  };

  // Outlaws
  const base = sbDifficultyScale(difficulty);
  const scale = {
    range: base.range * (modifiers.includes("keen") ? SB_MODIFIER_EFFECT.keen : 1),
    keenness:
      base.keenness * (modifiers.includes("jumpy") ? SB_MODIFIER_EFFECT.jumpy : 1),
    speed:
      base.speed * (modifiers.includes("drilled") ? SB_MODIFIER_EFFECT.drilled : 1),
  };
  const total = guardCount(difficulty, modifiers);
  const kinds: SbGuardKind[] = [];
  if (finale || (ref.kind === "daily" && difficulty >= 20)) kinds.push("captain");
  const hounds = difficulty >= 8 ? Math.round(total * camp.hounds) : 0;
  for (let i = 0; i < hounds; i++) kinds.push("hound");
  const sentries = difficulty >= 2 ? Math.round(total * camp.sentries) : 0;
  for (let i = 0; i < sentries; i++) kinds.push("sentry");
  while (kinds.length < total) kinds.push("watchman");
  const guards: SbGuardSpec[] = [];
  /** Whether an outlaw standing here could see the start before the player moves. */
  const watchesStart = (x: number, y: number, range: number) => {
    const dx = x - start.x,
      dy = y - start.y;
    return dx * dx + dy * dy < (range + 1.5) * (range + 1.5);
  };
  const segmentNearStart = (
    ax: number,
    ay: number,
    bx: number,
    by: number,
    range: number,
  ) => {
    const dx = bx - ax,
      dy = by - ay;
    const length = dx * dx + dy * dy;
    let t = length > 0 ? ((start.x - ax) * dx + (start.y - ay) * dy) / length : 0;
    t = Math.max(0, Math.min(1, t));
    const px = ax + dx * t - start.x,
      py = ay + dy * t - start.y;
    return px * px + py * py < (range + 1) * (range + 1);
  };
  const apart = (x: number, y: number, gap: number) =>
    guards.every((guard) => {
      const dx = guard.x - x,
        dy = guard.y - y;
      return dx * dx + dy * dy >= gap * gap;
    });
  for (const kind of kinds) {
    const guardInfo = SB_GUARD_INFO[kind];
    const range = guardInfo.range * scale.range;
    let placed: SbGuardSpec | null = null;
    for (let attempt = 0; attempt < 60 && !placed; attempt++) {
      const cell = freeCells[rng.int(freeCells.length)];
      if (cell === undefined) break;
      const origin = pointOf(cell);
      if (watchesStart(origin.x, origin.y, range)) continue;
      // The elusive captain keeps to the far part of the camp, behind its band.
      if (plan.lone && kind === "captain" && origin.y < half * 0.35) continue;
      if (!apart(origin.x, origin.y, 3)) continue;
      if (bushes.some((bush) => inCircle(bush, origin.x, origin.y, 0.2))) continue;
      const spec: SbGuardSpec = {
        kind,
        target: false,
        x: origin.x,
        y: origin.y,
        facing: 0,
        route: [],
        sweep: null,
        range,
        keenness: guardInfo.keenness * scale.keenness,
        speed: guardInfo.speed * scale.speed,
        chase: guardInfo.chase * scale.speed,
      };
      if (kind === "sentry") {
        // A sentry watches the most open way it can, sweeping a quarter turn either side.
        const facing = openestDirection(blocks, nav, origin.x, origin.y, range);
        spec.facing = facing;
        spec.sweep = [(facing + 14) % 16, (facing + 2) % 16];
        spec.route = [{ x: origin.x, y: origin.y, wait: 30, look: -1 }];
        placed = spec;
        break;
      }
      const route = patrolRoute(rng, nav, origin, kind, (ax, ay, bx, by) =>
        segmentNearStart(ax, ay, bx, by, range),
      );
      if (!route) continue;
      spec.route = route;
      const next = route[1] ?? route[0];
      spec.facing = next ? nearestDirection(next.x - origin.x, next.y - origin.y) : 4;
      placed = spec;
    }
    if (placed) guards.push(placed);
  }
  if (guards.length === 0) return null;

  // Targets: the whole band at first, later a few marked outlaws and always the captain,
  // who is the elusive contract's only target.
  const outlaws = guards.filter((guard) => guard.kind !== "hound");
  const targetCount = plan.lone
    ? 1
    : difficulty < 3
      ? outlaws.length
      : Math.min(outlaws.length, 2 + Math.floor(difficulty / 12));
  for (const guard of outlaws) if (guard.kind === "captain") guard.target = true;
  while (outlaws.filter((guard) => guard.target).length < targetCount) {
    const remaining = outlaws.filter((guard) => !guard.target);
    const pick = remaining[rng.int(remaining.length)];
    if (!pick) break;
    pick.target = true;
  }
  if (!guards.some((guard) => guard.target)) return null;

  // Coin pouches, in corners worth the detour.
  const pouches: { x: number; y: number }[] = [];
  const pouchCount = 1 + Math.floor(difficulty / 10);
  for (let i = 0; i < pouchCount; i++)
    for (let attempt = 0; attempt < 40; attempt++) {
      const cell = freeCells[rng.int(freeCells.length)];
      if (cell === undefined) break;
      const point = pointOf(cell);
      if (nearStart(point.x, point.y, 2)) continue;
      const tucked = blocks.some((block) => nearBlock(block, point.x, point.y, 1.1));
      if (!tucked && attempt < 30) continue;
      if (
        !pouches.every(
          (pouch) =>
            (pouch.x - point.x) * (pouch.x - point.x) +
              (pouch.y - point.y) * (pouch.y - point.y) >
            9,
        )
      )
        continue;
      pouches.push(point);
      break;
    }

  // Par: walking to the targets in nearest-first order, with time to wait for openings.
  const targets = guards.filter((guard) => guard.target);
  let walked = 0;
  let from = start;
  const left = [...targets];
  while (left.length > 0) {
    const fromSteps = floodSteps(nav, cellAt(nav, from.x, from.y));
    let best = 0,
      bestSteps = Number.POSITIVE_INFINITY;
    left.forEach((guard, index) => {
      const count = fromSteps[cellAt(nav, guard.x, guard.y)] ?? -1;
      if (count >= 0 && count < bestSteps) {
        bestSteps = count;
        best = index;
      }
    });
    const [next] = left.splice(best, 1);
    if (!next) break;
    walked += Number.isFinite(bestSteps) ? bestSteps * SB_NAV_CELL : 10;
    from = next;
  }
  // Calibrated against a planning bot: half again its walking time, and a second and a
  // half per outlaw to wait out, rounded up to five seconds.
  const par =
    Math.ceil(((walked * 1.5) / SB_HERO.speed + guards.length * 1.6 + 3) / 5) * 5;
  const deadline = modifiers.includes("dawn")
    ? Math.ceil((par * SB_MODIFIER_EFFECT.dawn) / 5) * 5
    : null;

  if (!guards.every((guard) => reachable(guard.x, guard.y))) return null;
  return {
    key,
    ref,
    region,
    difficulty,
    half,
    blocks,
    ponds,
    bushes,
    start,
    guards,
    pouches,
    par,
    modifiers,
    deadline,
    fleesOnAlarm: plan.lone,
    starMarks: plan.starMarks,
    nav,
  };
};

/** The direction index along which a point sees furthest, up to `range`. */
const openestDirection = (
  blocks: readonly SbBlock[],
  nav: SbNav,
  x: number,
  y: number,
  range: number,
) => {
  let best = 4,
    bestReach = -1;
  SB_DIRECTIONS.forEach((direction, index) => {
    let reach = 0;
    for (let distance = 0.5; distance <= range; distance += 0.5) {
      const px = x + direction.x * distance,
        py = y + direction.y * distance;
      if (!isFree(nav, cellAt(nav, px, py)) || !clearSight(blocks, x, y, px, py)) break;
      reach = distance;
    }
    // Facing the camp's middle wins ties, so sentries look inward.
    const inward = -(direction.x * x + direction.y * y) * 0.01;
    if (reach + inward > bestReach) {
      bestReach = reach + inward;
      best = index;
    }
  });
  return best;
};

/**
 * A patrol loop of two to four stops from `origin`, every leg a straight walk that stays
 * out of sight of the start.
 */
const patrolRoute = (
  rng: Rng,
  nav: SbNav,
  origin: { x: number; y: number },
  kind: SbGuardKind,
  nearStart: (ax: number, ay: number, bx: number, by: number) => boolean,
): SbWaypoint[] | null => {
  const stops =
    kind === "hound" ? 3 + rng.int(2) : 2 + rng.int(kind === "captain" ? 2 : 3);
  const waitFor = () =>
    kind === "hound"
      ? 6 + rng.int(14)
      : kind === "captain"
        ? 40 + rng.int(30)
        : 20 + rng.int(36);
  const route: SbWaypoint[] = [{ ...origin, wait: waitFor(), look: -1 }];
  for (let stop = 1; stop < stops; stop++) {
    const last = route[route.length - 1] ?? route[0];
    if (!last) return null;
    let added = false;
    for (let attempt = 0; attempt < 24 && !added; attempt++) {
      const direction = SB_DIRECTIONS[rng.int(16)] ?? { x: 1, y: 0 };
      const length = 2.5 + rng.next() * (kind === "hound" ? 6 : 4.5);
      const x = last.x + direction.x * length,
        y = last.y + direction.y * length;
      if (!isFree(nav, cellAt(nav, x, y))) continue;
      if (!walkable(nav, last.x, last.y, x, y)) continue;
      if (nearStart(last.x, last.y, x, y)) continue;
      // A loop must be able to close back to where it began.
      if (stop === stops - 1 && stops > 2 && !walkable(nav, x, y, origin.x, origin.y))
        continue;
      // At the stop it glances a quarter or more to one side of the way it came.
      const heading = SB_DIRECTIONS.indexOf(direction);
      const look = (heading + (rng.next() < 0.5 ? 4 : 12) + rng.int(3) - 1 + 16) % 16;
      route.push({ x, y, wait: waitFor(), look });
      added = true;
    }
    if (!added) break;
  }
  if (route.length < 2) return null;
  // Loops that cannot close walk back the way they came.
  const first = route[0],
    last = route[route.length - 1];
  if (
    route.length > 2 &&
    first &&
    last &&
    (!walkable(nav, last.x, last.y, first.x, first.y) ||
      nearStart(last.x, last.y, first.x, first.y))
  )
    for (let index = route.length - 2; index > 0; index--) {
      const stop = route[index];
      if (stop) route.push({ ...stop });
    }
  return route;
};
