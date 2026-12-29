import alea from "alea";
import { oddQHexDistance } from "@/libs/hexgrid";
import { huntAnchor, nativeTracking, quarry } from "@/libs/hunting/quarry";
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
import type { HuntingContract } from "@/validators/hunting";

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
    const id = /^hunt\.(.+)\.[0-3]$/.exec(anchor.key)?.[1];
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
