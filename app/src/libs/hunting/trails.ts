import alea from "alea";
import { oddQHexDistance } from "@/libs/hexgrid";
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

/** Preferred terrain and signs belong to this particular quarry. The habitat supplies all terms. */
const quarry = [
  {
    contractId: "EP6flvqlRxgu3kvLjAC8d",
    aiId: "R9JRTtK3cZubEWUMbEkfL",
    sector: 337,
    sign: "Rust-red fur caught in bent grass",
    cover: "shore",
  },
];

export const hasHuntTrails = (sector: number) =>
  quarry.some((q) => q.sector === sector);

export type HuntTrail = {
  sign: string;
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
  contract: Pick<HuntingContract, "id" | "aiId" | "sectors">,
  used: number,
) {
  const match = quarry.find(
    (q) =>
      q.sector === map.sector &&
      q.contractId === contract.id &&
      q.aiId === contract.aiId &&
      contract.sectors.includes(map.sector),
  );
  if (!match) return;
  const slots = planTrails(map).get(match.contractId);
  return slots?.length ? slots[used % slots.length] : undefined;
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
  for (const anchor of map.anchors) {
    if (!anchor.key.startsWith("hunt."))
      for (const point of postCells(anchor)) reserve(point);
  }
  for (const building of map.buildings ?? []) reserve(building);
  for (const object of map.objects) {
    if (object.type === "anchor" || object.assetKey?.startsWith("grass.")) continue;
    if (object.type === "decoration") connected.delete(key(object));
    else reserve(object);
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
  const shore = new Set(
    candidates
      .filter((p) =>
        getNeighborCoordinates(p).some((n) => {
          const tile = getSectorTile(map, n);
          return tile?.zone === "water" || tile?.battleBiome === "ocean";
        }),
      )
      .map(key),
  );
  const local = quarry.filter((q) => q.sector === map.sector);
  // Allocate each resident a trail before filling later slots on a small island.
  for (let slot = 0; slot < 4; slot++) {
    for (const q of local) {
      const random = alea(map.sector, q.contractId, slot);
      const anchor = map.anchors.find((a) => a.key === `hunt.${q.contractId}.${slot}`);
      const options = candidates
        .filter((p) => connected.has(key(p)))
        .map((p) => ({
          point: p,
          priority:
            (anchor && key(anchor) === key(p) ? 2 : 0) +
            Number(q.cover === "shore" && shore.has(key(p))) +
            random(),
        }))
        .sort((a, b) => b.priority - a.priority);
      for (const { point: track } of options) {
        const path: SectorCoordinate[] = [];
        for (let step = 1; step <= 4; step++) {
          const next = getNeighborCoordinates(path.at(-1) ?? track).filter(
            (p) => connected.has(key(p)) && distance(track, p) === step,
          );
          const tile = next[Math.floor(random() * next.length)];
          if (!tile) break;
          path.push(tile);
        }
        const target = path.at(-1);
        const approach = path.at(-2);
        if (!target || !approach || path.length < 3) continue;
        const slots = trails.get(q.contractId) ?? [];
        slots.push({ sign: q.sign, track, path, approach, target });
        trails.set(q.contractId, slots);
        reserve(track);
        for (const tile of path) reserve(tile);
        break;
      }
    }
  }
  trailsByMap.set(map, trails);
  return trails;
}
