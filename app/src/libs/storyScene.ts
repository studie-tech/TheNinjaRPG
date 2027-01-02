import {
  ARRIVAL_PUP_AI_ID,
  BLACKSTEEL_COURIER_AI_ID,
  BLACKSTEEL_DOUBLE_AI_ID,
  BLACKSTEEL_PROCTOR_AI_ID,
  type OverworldInteractionType,
} from "@/drizzle/constants";
import { resolveSpriteAppearance } from "@/libs/characterSprites/appearance";
import { LEMU_APPEARANCE } from "@/libs/characterSprites/lemu";
import { oddQHexDistance } from "@/libs/hexgrid";
import { getNeighborCoordinates, getSectorTileKey } from "@/libs/sector-map/validation";
import type { NpcWalk, SectorUser } from "@/libs/sector-map/world-types";
import { type StoryActorArt, storyActorKey, storyActorUser } from "@/libs/storyActors";
import { defaultSpriteAccessories } from "@/validators/spriteWardrobe";

/**
 * The opening, the confrontation on the ridge, and meetings beside the player.
 */
export type StorySceneKind = "greeting" | "ambush" | "standoff" | "meeting" | "ridge";

/** A hex tile of the sector the scene plays in. */
type Tile = { x: number; y: number };
type VillageGate = { tile: Tile; direction: number; interior: Tile[] };

/** The figures of the story's scenes. */
export type StoryRole =
  | "lemu"
  | "elder"
  | "pup"
  | "courier"
  | "double"
  | "proctor"
  | "clone";

/** One figure: when it is on the map, and the walk or tile it keeps there. */
type CastEntry = { role: StoryRole; from: number; until: number; walk: NpcWalk };

/** A figure's words, which the scene says and when; the lesson supplies Lemu's. */
export type StoryLineId =
  | "greeting"
  | "warning"
  | "yelp"
  | "order"
  | "challenge"
  | "meeting";
export type StoryLine = {
  id: StoryLineId;
  role: StoryRole;
  from: number;
  until: number;
};

export type StoryScene = {
  kind: StorySceneKind;
  cast: CastEntry[];
  lines: StoryLine[];
  /** Tile the lesson points at: the ground beside Lemu, or where the double appears. */
  marker: Tile;
  /** Lemu leads from the player's side to the meeting point after the welcome. */
  lead?: Tile[];
  /** A straight run into the ambush, shared by the cast and the tracking camera. */
  crossing?: NpcWalk;
  /**
   * Milliseconds from the start: the smoke, and the moment the player answers, when the
   * figure they answer stands on the map. Its last figures may still be on their way out.
   */
  smokeAt: number;
  endsAt: number;
};

/**
 * Milliseconds a fleeing pup, the masked figure and Lemu take for one tile. The pup runs a
 * little faster than its hunter, so it stays ahead all the way.
 */
const PUP_STEP_MS = 190;
const COURIER_STEP_MS = 200;
const FLIGHT_STEP_MS = 180;
const LEMU_STEP_MS = 260;
/** Let the camera settle before Lemu speaks. */
const WARNING_AT = 400;
/** The pup yelps while it crosses in front of the player. */
const YELP_FROM = 1000;
const YELP_UNTIL = 3200;
/** The pup runs into view first, the masked figure close behind. */
const PUP_STARTS_AT = 500;
const COURIER_STARTS_AT = 1100;
const WINDUP_MS = 600;
const THROW_MS = 240;
/** Tiles from the player that the chase comes from and leaves to, past the map's edge of view. */
const CHASE_TILES = 11;

/**
 * Stages the ridge at its marker, or the opening around the player on open ground: a greeting with
 * Lemu a short walk away, the chase past the player that leaves the double in their way,
 * or the double waiting for a rematch. Figures stand where no scenery covers them, as far
 * as there are such tiles. Undefined where there is no room for the scene.
 */
export const planStoryScene = (info: {
  kind: Exclude<StorySceneKind, "meeting">;
  player: Tile;
  isOpen: (tile: Tile) => boolean;
  isCovered: (tile: Tile) => boolean;
  startAt: number;
  previousLemu?: Tile;
  /** A service entrance gives the opening walk and the interception a heading. */
  destination?: Tile;
  /** A gate edge points from its last interior tile to the road beyond the wall. */
  gate?: VillageGate;
  /** A ground-level scene needs a clear path between the figures. */
  clearFooting?: (tile: Tile) => boolean;
  clearApproach?: (tile: Tile) => boolean;
  ridge?: Tile;
}): StoryScene | undefined => {
  const { kind, player, isOpen, isCovered, startAt, previousLemu } = info;
  const clearFooting = info.clearFooting && oncePerTile(info.clearFooting);
  const key = (tile: Tile) => getSectorTileKey(tile.x, tile.y);
  const distance = (a: Tile, b: Tile) => oddQHexDistance(a.x, a.y, b.x, b.y);
  const still = (tile: Tile): NpcWalk => ({
    tiles: [tile],
    startAt,
    stepMs: 1,
  });
  const always = (role: StoryRole, tile: Tile): CastEntry => ({
    role,
    from: 0,
    until: Number.POSITIVE_INFINITY,
    walk: still(tile),
  });
  // The live pup occupies the marked hex. Keep the courier to one side so the
  // guide hand below the hex does not cover him on a narrow screen.
  if (kind === "ridge") {
    const marker = info.ridge;
    if (!marker) return;
    const [courier] = getNeighborCoordinates(marker)
      .filter(
        (tile) =>
          key(tile) !== key(player) &&
          isOpen(tile) &&
          (clearFooting ? clearFooting(tile) : !isCovered(tile)),
      )
      .sort(
        (a, b) =>
          Number(a.x === marker.x) - Number(b.x === marker.x) ||
          distance(a, player) - distance(b, player),
      );
    if (!courier) return;
    return {
      kind,
      marker,
      smokeAt: 0,
      endsAt: 0,
      lines: [],
      cast: [always("courier", courier), always("pup", marker)],
    };
  }
  // Reachable open ground by walking distance from the player.
  const reach = walkFrom(player, isOpen, CHASE_TILES);
  const tiles = [...reach.values()].map((entry) => entry.tile);
  const best = (
    candidates: readonly Tile[],
    score: (tile: Tile) => number,
  ): Tile | undefined => {
    // A score can cast several rays through the scene. Evaluate each tile once.
    let found: Tile | undefined;
    let lowest = Number.POSITIVE_INFINITY;
    for (const tile of candidates) {
      const cost = score(tile);
      if (cost >= lowest) continue;
      lowest = cost;
      found = tile;
    }
    return found;
  };
  /** Extra cost of a standing tile: scenery over it, and rows away from the player's. */
  const standing = (tile: Tile) =>
    (isCovered(tile) ? 20 : 0) + Math.abs(tile.y - player.y) * 3;

  const says = (
    role: StoryRole,
    id: StoryLineId,
    from = 0,
    until = Number.POSITIVE_INFINITY,
  ): StoryLine => ({ id, role, from, until });

  // Score progress in ground space. Hex distance alone ties routes which veer
  // off the road and routes heading directly for the building.
  const goal = info.destination;
  const towards = (at: Tile) =>
    goal
      ? Math.hypot(
          (at.x - goal.x) * Math.sqrt(0.75),
          at.y - goal.y + ((at.x & 1) - (goal.x & 1)) / 2,
        )
      : 0;
  if (kind === "greeting") {
    // Choose the landing and Lemu together. A clear speaker can have only covered
    // approaches. Probe each tile just once, even when several pairs share it.
    const landings = new Map(
      tiles
        .filter((tile) => distance(tile, player) === 2)
        .map((tile) => [key(tile), goal ? towards(tile) * 6 : standing(tile)]),
    );
    let pair: { lemu: Tile; marker: Tile; cost: number } | undefined;
    for (const lemu of tiles) {
      if (distance(lemu, player) !== 3) continue;
      const speaker =
        (goal
          ? towards(lemu) * 10 + (clearFooting?.(lemu) === false ? 100 : 0)
          : standing(lemu)) + (info.clearApproach?.(lemu) === false ? 80 : 0);
      for (const marker of getNeighborCoordinates(lemu)) {
        const landing = landings.get(key(marker));
        if (landing === undefined) continue;
        const approach = pathTo(reach, marker);
        const cost =
          speaker +
          landing +
          (clearFooting &&
          (approach.length > 3 || !approach.slice(1).every(clearFooting))
            ? 100
            : 0);
        if (!pair || cost < pair.cost) pair = { lemu, marker, cost };
      }
    }
    if (!pair) return;
    const { lemu, marker } = pair;
    return {
      kind,
      cast: [always("lemu", lemu)],
      lead: [...pathTo(reach, marker).slice(1), lemu],
      lines: [says("lemu", "greeting")],
      marker,
      smokeAt: 0,
      endsAt: 0,
    };
  }

  // Intercept the walk two tiles ahead. An unstaged encounter favours the east.
  const candidates = tiles.filter((tile) => distance(tile, player) === 2);
  const lane =
    kind === "ambush" && clearFooting
      ? crossingLane(
          candidates.sort((a, b) =>
            goal
              ? towards(a) - towards(b)
              : Math.abs(a.y - player.y) - Math.abs(b.y - player.y),
          ),
          player,
          previousLemu,
          (at) => isOpen(at) && clearFooting(at),
          info.gate,
          towards,
        )
      : undefined;
  const double =
    lane?.centre ?? best(candidates, (tile) => standing(tile) - (tile.x - player.x));
  if (!double) return undefined;
  // Lemu keeps at the player's side, away from the double.
  const sides = getNeighborCoordinates(player).filter(
    (tile) =>
      reach.has(key(tile)) &&
      distance(tile, double) >= 2 &&
      !lane?.arrival.some((at) => key(at) === key(tile)) &&
      !lane?.flight.some((at) => key(at) === key(tile)),
  );
  const lemu =
    previousLemu && sides.some((tile) => key(tile) === key(previousLemu))
      ? previousLemu
      : best(sides, (tile) => standing(tile) + (tile.x - player.x));
  if (!lemu) return undefined;

  if (kind === "standoff") {
    return {
      kind,
      cast: [always("lemu", lemu), always("double", double)],
      lines: [says("lemu", "challenge")],
      marker: double,
      smokeAt: 0,
      endsAt: 0,
    };
  }

  // Without a staged lane, use the overhead map’s long east-to-west crossing.
  const isFree = (tile: Tile) =>
    isOpen(tile) && key(tile) !== key(player) && key(tile) !== key(lemu);
  const ground = lane ? undefined : walkFrom(double, isFree, CHASE_TILES + 2);
  const far = (direction: 1 | -1) =>
    ground &&
    best(
      [...ground.values()].map((entry) => entry.tile),
      (tile) => -direction * (tile.x - player.x) * 4 + Math.abs(tile.y - player.y),
    );
  const east = far(1);
  const west = far(-1);
  const arrival = lane?.arrival ?? (ground && east && pathTo(ground, east).reverse());
  const flight = lane?.flight ?? (ground && west && pathTo(ground, west));
  if (!arrival || !flight || arrival.length < 3 || flight.length < 3) return undefined;

  // Join the chase in stride. The camera picks up the last two tiles of the
  // approach so a longer run-in never zooms it away from the action.
  const approach = lane ? arrival.slice(1) : arrival;
  const pupPath = [...approach, ...flight.slice(1)];
  const pupWalk = {
    tiles: pupPath,
    startAt: startAt + (lane ? -120 : PUP_STARTS_AT),
    stepMs: lane ? 540 : PUP_STEP_MS,
  };
  // Pass the summoning tile, plant, then throw back towards the player.
  const courierWalk = {
    tiles: arrival.concat(flight.slice(1, 2)),
    startAt: startAt + (lane ? -40 : COURIER_STARTS_AT),
    stepMs: lane ? 600 : COURIER_STEP_MS,
  };
  const orderAt = Math.max(
    WARNING_AT + 3100,
    courierWalk.startAt - startAt + arrival.length * courierWalk.stepMs,
  );
  const smokeAt = orderAt + WINDUP_MS + THROW_MS;
  const smokeCast = {
    target: double,
    startAt: startAt + orderAt,
    releaseAt: startAt + orderAt + WINDUP_MS,
    impactAt: startAt + smokeAt,
  };
  // The courier is already turning away when the smoke parts around the target.
  const leaves = smokeAt + 70;
  const doubleAt = smokeAt + 300;
  const fleeStep = lane ? courierWalk.stepMs : FLIGHT_STEP_MS;
  const flightEnds = leaves + (flight.length - 2) * fleeStep;
  const lemuPath =
    previousLemu && reach.has(key(previousLemu))
      ? pathTo(walkFrom(previousLemu, isOpen, CHASE_TILES), lemu)
      : [];
  return {
    kind,
    crossing: lane
      ? {
          ...pupWalk,
          tiles: approach.slice(-3),
          startAt: pupWalk.startAt + (approach.length - 3) * pupWalk.stepMs,
          smokeCast,
        }
      : undefined,
    cast: [
      {
        role: "lemu",
        from: 0,
        until: Number.POSITIVE_INFINITY,
        walk: lemuPath.length
          ? { tiles: lemuPath, startAt: startAt + PUP_STARTS_AT, stepMs: LEMU_STEP_MS }
          : still(lemu),
      },
      {
        role: "pup",
        from: 0,
        until: pupWalk.startAt - startAt + (pupPath.length - 1) * pupWalk.stepMs,
        walk: pupWalk,
      },
      { role: "courier", from: 0, until: leaves, walk: { ...courierWalk, smokeCast } },
      {
        role: "courier",
        from: leaves,
        until: flightEnds,
        walk: {
          tiles: flight.slice(1),
          smokeCast,
          startAt: startAt + leaves,
          stepMs: fleeStep,
        },
      },
      {
        role: "double",
        // Load alongside the wind-up so the double can emerge through the smoke.
        from: orderAt,
        until: Number.POSITIVE_INFINITY,
        walk: { ...still(double), revealAt: startAt + doubleAt },
      },
    ],
    // The hunter's order hands over to Lemu's call to strike as the double appears.
    lines: [
      says("lemu", "warning", WARNING_AT, orderAt),
      says(
        "pup",
        "yelp",
        lane ? 1350 : PUP_STARTS_AT + YELP_FROM,
        Math.min(orderAt, PUP_STARTS_AT + YELP_UNTIL),
      ),
      says("courier", "order", orderAt, doubleAt),
      says("lemu", "challenge", doubleAt),
    ],
    marker: double,
    smokeAt,
    endsAt: doubleAt,
  };
};

/**
 * Stages figures standing together, the first of them speaking two tiles from the player,
 * which leaves both in view with a control over the figure, and the rest at their side.
 * Undefined without room.
 */
export const planStoryMeeting = (info: {
  cast: readonly StoryRole[];
  player: Tile;
  /** Prefer a clear sightline for a wide group shot. */
  clearApproach?: (tile: Tile) => boolean;
  /** Keep a walk destination clear while its greeter stands beside it. */
  beside?: Tile;
  isOpen: (tile: Tile) => boolean;
  isCovered: (tile: Tile) => boolean;
  startAt: number;
}): StoryScene | undefined => {
  const { cast, player, isOpen, startAt } = info;
  const isCovered = oncePerTile(info.isCovered);
  const key = (tile: Tile) => getSectorTileKey(tile.x, tile.y);
  const candidates = info.beside
    ? getNeighborCoordinates(info.beside).filter(
        (tile) => isOpen(tile) && !isCovered(tile),
      )
    : [...walkFrom(player, isOpen, 3).values()].map((entry) => entry.tile);
  const taken = new Set([key(player)]);
  const standing: Tile[] = [];
  for (const _ of cast) {
    const speaker = standing[0];
    const from = speaker ?? player;
    const wanted = speaker ? 1 : 2;
    const tile = candidates
      .filter((entry) => !taken.has(key(entry)))
      .map((entry) => ({
        entry,
        // Open ground in view counts most, then the wanted distance, then standing beside
        // one another rather than in front.
        cost:
          (isCovered(entry) ? 100 : 0) +
          (!speaker && info.clearApproach && !info.clearApproach(entry) ? 160 : 0) +
          Math.abs(oddQHexDistance(entry.x, entry.y, from.x, from.y) - wanted) * 10 +
          Math.abs(entry.y - from.y) * 3 +
          (entry.x === from.x ? 4 : 0),
      }))
      .sort((a, b) => a.cost - b.cost)[0]?.entry;
    if (!tile) return undefined;
    taken.add(key(tile));
    standing.push(tile);
  }
  const [speaker] = cast;
  const [marker] = standing;
  if (!speaker || !marker) return undefined;
  return {
    kind: "meeting",
    cast: cast.flatMap((role, index) => {
      const tile = standing[index];
      return tile
        ? [
            {
              role,
              from: 0,
              until: Number.POSITIVE_INFINITY,
              walk: { tiles: [tile], startAt, stepMs: 1 },
            },
          ]
        : [];
    }),
    lines: [{ id: "meeting", role: speaker, from: 0, until: Number.POSITIVE_INFINITY }],
    marker,
    smokeAt: 0,
    endsAt: 0,
  };
};

/** Paths and cast members share scenery probes only within the same scene plan. */
const oncePerTile = (probe: (tile: Tile) => boolean) => {
  const results = new Map<string, boolean>();
  return (tile: Tile) => {
    const key = getSectorTileKey(tile.x, tile.y);
    const cached = results.get(key);
    if (cached !== undefined) return cached;
    const result = probe(tile);
    results.set(key, result);
    return result;
  };
};

/** Prefer a straight crossing clear of the player, instructor and scenery. Odd-q
 * neighbours keep their compass direction across even and odd columns. */
const crossingLane = (
  candidates: Tile[],
  player: Tile,
  instructor: Tile | undefined,
  clear: (tile: Tile) => boolean,
  gate: VillageGate | undefined,
  towards: (tile: Tile) => number,
) => {
  const available = (at: Tile) =>
    !(at.x === player.x && at.y === player.y) &&
    !(at.x === instructor?.x && at.y === instructor.y) &&
    clear(at);
  const extend = (centre: Tile, side: number, length: number) => {
    const tiles: Tile[] = [];
    let at = centre;
    for (let i = 0; i < length; i++) {
      const next = getNeighborCoordinates(at)[side];
      if (!next || !available(next)) break;
      tiles.push(next);
      at = next;
    }
    return tiles;
  };
  // Trace the escape backwards from the gate. The shot follows a straight
  // approach and one stride past the double before the courier turns to cast.
  const key = (tile: Tile) => getSectorTileKey(tile.x, tile.y);
  const road = gate && available(gate.tile) ? extend(gate.tile, gate.direction, 2) : [];
  const inside = new Set(gate?.interior.map(key));
  const routes =
    gate && road.length
      ? walkFrom(gate.tile, (at) => inside.has(key(at)) && available(at), CHASE_TILES)
      : undefined;
  // Each entry is the side opposite its index in getNeighborCoordinates.
  const opposite = [1, 0, 5, 4, 3, 2];
  let fallback: { centre: Tile; arrival: Tile[]; flight: Tile[] } | undefined;
  for (const centre of candidates) {
    if (!available(centre)) continue;
    const neighbours = getNeighborCoordinates(centre);
    const directions = neighbours
      .map((at, side) => ({ side, cost: towards(at) }))
      .sort((a, b) => a.cost - b.cost);
    for (const { side } of directions) {
      const out = opposite[side];
      if (out === undefined) continue;
      const run = extend(centre, side, routes ? 4 : 3);
      if (run.length < 3) continue;
      const arrival = [...run.reverse(), centre];
      if (!fallback) {
        const end = extend(centre, out, 3);
        if (end.length === 3) {
          fallback = { centre, arrival, flight: [centre, ...end] };
          if (!routes) return fallback;
        }
      }
      if (!routes || !arrival.every((at) => inside.has(key(at)))) continue;
      const plant = neighbours[out];
      if (!plant) continue;
      const exit = pathTo(routes, plant).reverse();
      if (
        !exit.length ||
        exit.some((at) => arrival.some((tile) => key(tile) === key(at)))
      )
        continue;
      return { centre, arrival, flight: [centre, ...exit, ...road] };
    }
  }
  return fallback;
};

/** What the figures other than Lemu say. */
export const STORY_LINES = {
  yelp: "Yip! Yip!",
  order: "Hold them here.",
} as const;

/** The map actor key of a scene's figure, which speech and lessons hold on to. */
export const storyRoleKey = (role: StoryRole) => storyActorKey(role);

const elder = resolveSpriteAppearance({
  gender: "Female",
  attributes: ["Bob Hair", "Gray hair", "Olive skin", "Brown eyes", "Mature features"],
  spriteWardrobe: {
    clothing: { top: "green", trousers: "white", footwear: "brown" },
    accessories: defaultSpriteAccessories,
  },
});

/**
 * The scene's figures on the map at `elapsed` milliseconds. Reduced motion shows only how
 * the scene ends. `interactions` gives a figure a control; the rest are scenery.
 */
export const storySceneActors = (
  scene: StoryScene,
  elapsed: number,
  art: Partial<Record<string, StoryActorArt>>,
  sector: number,
  interactions: Partial<Record<StoryRole, OverworldInteractionType>> = {},
): SectorUser[] =>
  scene.cast.flatMap((entry) => {
    if (elapsed < entry.from || elapsed >= entry.until) return [];
    return storyFigure(
      entry.role,
      sector,
      scene.marker,
      entry.walk,
      art,
      interactions[entry.role],
    );
  });

/** Keep the same identity and appearance when a speaker joins the player's party. */
export function storyFigure(
  role: StoryRole,
  sector: number,
  at: Tile,
  walk: NpcWalk,
  art: Partial<Record<string, StoryActorArt>>,
  interaction?: OverworldInteractionType,
): SectorUser[] {
  const aiId = CAST_AI_IDS[role];
  const look = aiId ? art[aiId] : undefined;
  if (aiId && !look) return [];
  return [
    storyActorUser({
      id: role,
      name: CAST_NAMES[role],
      sector,
      at,
      walk,
      interaction,
      avatar: look?.avatar,
      appearance:
        role === "lemu"
          ? LEMU_APPEARANCE
          : role === "elder"
            ? elder
            : look?.spriteAppearance,
      scale: role === "pup" ? 0.65 : undefined,
    }),
  ];
}

/** AI whose map artwork each figure wears; Lemu is a layered character. */
export const CAST_AI_IDS = {
  lemu: undefined,
  elder: undefined,
  pup: ARRIVAL_PUP_AI_ID,
  courier: BLACKSTEEL_COURIER_AI_ID,
  double: BLACKSTEEL_DOUBLE_AI_ID,
  proctor: BLACKSTEEL_PROCTOR_AI_ID,
  clone: BLACKSTEEL_PROCTOR_AI_ID,
} satisfies Record<StoryRole, string | undefined>;

export const CAST_NAMES: Record<StoryRole, string> = {
  lemu: "Lemu",
  elder: "Bondkeeper elder",
  pup: "Frightened pup",
  courier: "Masked figure",
  double: "Smoke double",
  proctor: "Proctor",
  clone: "Proctor's clone",
};

/** Open tiles within `range` steps of `start`, each with the tile it was reached from. */
const walkFrom = (start: Tile, isOpen: (tile: Tile) => boolean, range: number) => {
  const key = (tile: Tile) => getSectorTileKey(tile.x, tile.y);
  const reached = new Map<string, { tile: Tile; from?: Tile }>([
    [key(start), { tile: start }],
  ]);
  let edge = [start];
  for (let step = 0; step < range && edge.length; step++) {
    const next: Tile[] = [];
    for (const tile of edge)
      for (const neighbor of getNeighborCoordinates(tile)) {
        if (reached.has(key(neighbor)) || !isOpen(neighbor)) continue;
        reached.set(key(neighbor), { tile: neighbor, from: tile });
        next.push(neighbor);
      }
    edge = next;
  }
  return reached;
};

/** The tiles from the start of a `walkFrom` to one of the tiles it reached. */
const pathTo = (reached: ReturnType<typeof walkFrom>, target: Tile): Tile[] => {
  const path: Tile[] = [];
  let entry = reached.get(getSectorTileKey(target.x, target.y));
  while (entry) {
    path.unshift(entry.tile);
    entry = entry.from && reached.get(getSectorTileKey(entry.from.x, entry.from.y));
  }
  return path;
};
