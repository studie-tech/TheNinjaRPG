import alea from "alea";
import { oddQHexDistance } from "@/libs/hexgrid";
import {
  hasHuntTrails,
  huntAnchor,
  nativeTracking,
  quarry,
} from "@/libs/hunting/quarry";
import { isOpenWanderTile } from "@/libs/overworldWander";
import type { NormalizedSectorMap, SectorCoordinate } from "@/libs/sector-map/types";
import {
  getConnectedWalkableKeys,
  getNeighborCoordinates,
  getSectorTile,
  getSectorTileKey,
  postCells,
  resolveSectorAnchor,
} from "@/libs/sector-map/validation";
import type { HuntingContract, HuntingHabitatContent } from "@/validators/hunting";

export type HuntTrail = {
  track: SectorCoordinate;
  path: SectorCoordinate[];
  approach: SectorCoordinate;
  target: SectorCoordinate;
};

const key = (point: SectorCoordinate) => getSectorTileKey(point.x, point.y);
const distance = (from: SectorCoordinate, to: SectorCoordinate) =>
  oddQHexDistance(from.x, from.y, to.x, to.y);

/** Resolve the same personal trail on reload or retry. Only a victory advances the rotation. */
export function huntTrail(
  map: NormalizedSectorMap,
  contract: Pick<HuntingContract, "id" | "aiId" | "sectors" | "tracking">,
  used: number,
) {
  if (!contract.sectors.includes(map.sector)) return;
  const native = nativeTracking(contract);
  const tracking = contract.tracking ?? native;
  if (!tracking) return;
  const slots = planTrails(map).get(contract.id);
  const trail = slots?.length ? slots[used % slots.length] : undefined;
  if (!trail) return;
  const { sign, behavior } = tracking;
  // Ambushers advance from cover toward the last track. Territorial quarry hold the far end.
  if (behavior === "ambush") {
    const target = trail.path.at(-2);
    const approach = trail.path.at(-3);
    if (!target || !approach) return;
    return {
      ...trail,
      sign,
      behavior,
      target,
      approach,
      path: trail.path.slice(0, -1),
      motion: [trail.target, target],
    };
  }
  return {
    ...trail,
    sign,
    behavior,
    motion: behavior === "guard" ? [trail.target] : trail.path,
  };
}

/** Staff edits and the public guide must agree on which locations promise a trail. */
export const hasFieldTrail = (contract: HuntingContract, sector: number) =>
  contract.sectors.includes(sector) &&
  (!!contract.tracking || nativeTracking(contract)?.sector === sector);

/** Validate the play path without blocking repairs to unrelated, already unavailable routes. */
export function missingHuntTrail(
  map: NormalizedSectorMap,
  habitat: HuntingHabitatContent,
  previous?: NormalizedSectorMap,
) {
  if (!habitat.enabled || !habitat.sectors.includes(map.sector)) return;
  return habitat.contracts.find(
    (contract) =>
      contract.enabled &&
      hasFieldTrail(contract, map.sector) &&
      !huntTrail(map, contract, 0) &&
      (!previous || huntTrail(previous, contract, 0)),
  );
}

/** Frozen sessions may still require a physical approach after the live offer closes. */
export function removedHuntTrails(
  previous: NormalizedSectorMap | undefined,
  map: NormalizedSectorMap,
) {
  if (!previous || !hasHuntTrails(previous.sector, previous.anchors)) return [];
  const next = planTrails(map);
  return [...planTrails(previous).keys()].filter((id) => !next.has(id));
}

const signContract = (key: string) => /^hunt\.(.+)\.[0-3]$/.exec(key)?.[1];

/** Validate edited sign cells against the same connected trails and clearance as play.
 * A custom range replaces its own natural slots, but cannot crowd out its neighbours. */
export function huntingSignProblem(map: NormalizedSectorMap) {
  const signs = map.anchors.filter((a) => signContract(a.key));
  if (!signs.length) return;
  const planned = planTrails(map);
  for (const sign of signs) {
    const id = signContract(sign.key);
    if (!id) continue;
    if (
      sign.post ||
      signs.some((other) => other !== sign && key(other) === key(sign)) ||
      map.exits.some((exit) => exit.fromAnchor === sign.key) ||
      !planned.get(id)?.some((trail) => key(trail.track) === key(sign))
    )
      return `Hunting sign at ${sign.x}, ${sign.y} needs a reachable, unoccupied trail with at least three clear steps.`;
  }
  const natural = planTrails({
    ...map,
    anchors: map.anchors.filter((a) => !signContract(a.key)),
  });
  for (const [id, slots] of natural) {
    if (
      !signs.some((a) => signContract(a.key) === id) &&
      (planned.get(id)?.length ?? 0) < slots.length
    )
      return "A hunting sign crowds out another creature’s natural trail.";
  }
}

/** Preview the true rotation order, including a shorter approach for an ambush.
 * Custom contracts need their first published sign before tracking can be enabled. */
export function previewHuntingSign(
  map: NormalizedSectorMap,
  cell: SectorCoordinate,
  contract: HuntingContract,
): {
  before: NonNullable<ReturnType<typeof huntTrail>>[];
  after?: NonNullable<ReturnType<typeof huntTrail>>[];
  provisional: boolean;
  anchor?: SectorCoordinate & { key: string };
  error?: string;
} {
  const provisional = !contract.tracking && !nativeTracking(contract);
  const target = provisional
    ? { ...contract, tracking: { behavior: "flee" as const, sign: "" } }
    : contract;
  const routes = (source: NormalizedSectorMap) =>
    (planTrails(source).get(contract.id) ?? []).flatMap((_, index) => {
      const trail = huntTrail(source, target, index);
      return trail ? [trail] : [];
    });
  const before = routes(map);
  const base = { before, provisional };
  if (!contract.sectors.includes(map.sector))
    return { ...base, error: "Select a contract in this sector." };
  if (map.anchors.some((anchor) => key(anchor) === key(cell)))
    return { ...base, error: "Choose a hex without an anchor." };
  const id = Array.from({ length: 4 }, (_, i) => huntAnchor(contract.id, i)).find(
    (id) => !map.anchors.some((anchor) => anchor.key === id),
  );
  if (!id) return { ...base, error: "All four signs are pinned." };
  const anchor = { key: id, x: cell.x, y: cell.y };
  const next = { ...map, anchors: [...map.anchors, anchor] };
  const error = huntingSignProblem(next);
  return error ? { ...base, error } : { ...base, after: routes(next), anchor };
}

/** All encounters in one projection use the same immutable map and its clearance scan. */
const trailsByMap = new WeakMap<NormalizedSectorMap, Map<string, HuntTrail[]>>();
function planTrails(map: NormalizedSectorMap) {
  const held = trailsByMap.get(map);
  if (held) return held;
  const trails = new Map<string, HuntTrail[]>();
  const spawn = resolveSectorAnchor(map, "spawn.default");
  if (!spawn) return trails;
  const connected = getConnectedWalkableKeys(map, spawn);
  const reserve = (point: SectorCoordinate) => {
    connected.delete(key(point));
    for (const neighbor of getNeighborCoordinates(point))
      connected.delete(key(neighbor));
  };
  const authored = new Set<string>();
  const exits = new Set(map.exits.map((e) => e.fromAnchor));
  for (const anchor of map.anchors) {
    const id = signContract(anchor.key);
    if (id && !anchor.post && !exits.has(anchor.key)) authored.add(id);
    else for (const point of postCells(anchor)) reserve(point);
  }
  const shade = new Set<string>();
  const rock = new Set<string>();
  for (const building of map.buildings ?? []) reserve(building);
  for (const object of map.objects) {
    if (object.type === "anchor" || object.assetKey?.startsWith("grass.")) continue;
    if (object.type === "decoration") {
      connected.delete(key(object));
      if (object.assetKey?.startsWith("tree.")) shade.add(key(object));
      if (object.assetKey?.startsWith("rock.")) rock.add(key(object));
    } else reserve(object);
  }
  const candidates = map.tiles
    .flatMap(({ x, y, battleBiome }) => {
      if (
        x === 0 ||
        y === 0 ||
        x >= map.width - 1 ||
        y >= map.height - 1 ||
        battleBiome === "ocean" ||
        !isOpenWanderTile(map, x, y, true)
      ) {
        connected.delete(getSectorTileKey(x, y));
      }
      return connected.has(getSectorTileKey(x, y)) ? [{ x, y }] : [];
    })
    .sort((a, b) => a.y - b.y || a.x - b.x);
  const pockets = candidates.map((p) => {
    const neighbors = getNeighborCoordinates(p);
    const trees = neighbors.some((n) => shade.has(key(n)));
    const stones = neighbors.some((n) => rock.has(key(n)));
    const shore = neighbors.some((n) => {
      const tile = getSectorTile(map, n);
      return tile?.zone === "water" || tile?.battleBiome === "ocean";
    });
    return {
      point: p,
      cover: { shade: trees, rock: stones, shore, open: !trees && !stones },
    };
  });
  const local = quarry.filter(
    (q) => q.sector === map.sector && !authored.has(q.contractId),
  );
  const pinned = [...authored].sort().map((contractId) => ({ contractId }));
  // A sign pinned by staff has priority over automatic positions and must be usable as authored.
  for (const residents of [pinned, local]) {
    // Allocate each resident a trail before filling later slots on a small island.
    for (let slot = 0; slot < 4; slot++) {
      for (const q of residents) {
        const random = alea(map.sector, q.contractId, slot);
        const anchor = map.anchors.find(
          (a) => a.key === huntAnchor(q.contractId, slot),
        );
        const cover = local.find((entry) => entry.contractId === q.contractId)?.cover;
        if (!cover && !anchor) continue;
        const options = pockets
          .filter(
            ({ point }) =>
              connected.has(key(point)) && (!anchor || key(anchor) === key(point)),
          )
          .map((p) => ({
            point: p.point,
            priority: Number(!!cover && p.cover[cover]) + random(),
          }))
          .sort((a, b) => b.priority - a.priority);
        for (const { point: track } of options) {
          const path = trailFrom(track, connected, random);
          const target = path.at(-1);
          const approach = path.at(-2);
          if (!target || !approach || path.length < 3) continue;
          const slots = trails.get(q.contractId) ?? [];
          slots.push({ track, path, approach, target });
          trails.set(q.contractId, slots);
          reserve(track);
          for (const tile of path) reserve(tile);
          break;
        }
      }
    }
  }
  trailsByMap.set(map, trails);
  return trails;
}

/** Try another heading when a short stretch of open ground ends before the approach. */
function trailFrom(
  track: SectorCoordinate,
  connected: Set<string>,
  random: () => number,
  path: SectorCoordinate[] = [],
): SectorCoordinate[] {
  if (path.length === 4) return path;
  const next = getNeighborCoordinates(path.at(-1) ?? track).filter(
    (p) => connected.has(key(p)) && distance(track, p) === path.length + 1,
  );
  while (next.length) {
    const [tile] = next.splice(Math.floor(random() * next.length), 1);
    if (!tile) break;
    const branch = trailFrom(track, connected, random, [...path, tile]);
    if (branch.length >= 3) return branch;
  }
  return path;
}
