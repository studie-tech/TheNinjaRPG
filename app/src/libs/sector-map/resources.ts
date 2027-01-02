import type { NormalizedSectorMap, SectorCoordinate } from "@/libs/sector-map/types";
import {
  getConnectedWalkableKeys,
  getNeighborCoordinates,
  getSectorTileKey,
  postCells,
  resolveSectorAnchor,
} from "@/libs/sector-map/validation";
import {
  getVillageWallFoundationKeys,
  planVillageWalls,
} from "@/libs/sector-map/village-walls";

const key = (point: SectorCoordinate) => getSectorTileKey(point.x, point.y);

/** Share reachable terrain and resident clearance checks between editing and play. */
export const resourceGround = (map: NormalizedSectorMap) => {
  const spawn = resolveSectorAnchor(map, "spawn.default");
  if (!spawn) return [];
  const reachable = getConnectedWalkableKeys(map, spawn);
  const excluded = new Set<string>();
  const reserve = (point: SectorCoordinate) => {
    excluded.add(key(point));
    for (const neighbor of getNeighborCoordinates(point)) excluded.add(key(neighbor));
  };
  const approaches = new Set<string>();
  const residents = new Set<string>();
  const exits = new Set(map.exits.map((exit) => exit.fromAnchor));
  for (const anchor of map.anchors) {
    if (anchor.post && !exits.has(anchor.key) && !anchor.key.startsWith("spawn.")) {
      // A post occupies the speaker's tile and the player's approach. The open ground
      // next to them is a last resort on islands with little room between residents.
      for (const point of postCells(anchor)) {
        excluded.add(key(point));
        const border = point === anchor ? approaches : residents;
        for (const neighbor of getNeighborCoordinates(point)) border.add(key(neighbor));
      }
    } else if (exits.has(anchor.key) || !anchor.key.startsWith("resource.")) {
      for (const point of postCells(anchor)) reserve(point);
    }
  }
  if (map.buildings?.length) {
    // The entrance is the front step. The building and its roof extend past the first ring.
    const plan = planVillageWalls(
      map,
      map.buildings.map(({ x, y }) => ({ longitude: x, latitude: y })),
    );
    for (const id of getVillageWallFoundationKeys(plan)) excluded.add(id);
    for (const building of map.buildings)
      for (const neighbor of getNeighborCoordinates(building)) reserve(neighbor);
  }
  const shade = new Set<string>();
  const rock = new Set<string>();
  const water = new Set<string>();
  for (const object of map.objects) {
    if (object.type === "anchor") continue;
    if (object.type !== "decoration") {
      reserve(object);
      continue;
    }
    if (object.assetKey?.startsWith("grass.")) continue;
    excluded.add(key(object));
    if (object.assetKey?.startsWith("tree.")) shade.add(key(object));
    if (object.assetKey?.startsWith("rock.")) rock.add(key(object));
  }
  for (const tile of map.tiles) {
    if (
      tile.zone === "water" ||
      tile.terrain === "ocean" ||
      tile.battleBiome === "ocean"
    )
      water.add(key(tile));
  }
  return map.tiles
    .flatMap((tile) => {
      const id = key(tile);
      if (
        excluded.has(id) ||
        water.has(id) ||
        tile.blocked ||
        (tile.zone !== "wilderness" && tile.zone !== "village") ||
        tile.x === 0 ||
        tile.y === 0 ||
        tile.x >= map.width - 1 ||
        tile.y >= map.height - 1 ||
        !reachable.has(id)
      )
        return [];
      const neighbors = getNeighborCoordinates(tile).map(key);
      const trees = neighbors.filter((n) => shade.has(n)).length;
      const stones = neighbors.filter((n) => rock.has(n)).length;
      const shore = neighbors.some((n) => water.has(n));
      const dry = tile.terrain !== "ice";
      return [
        {
          id,
          clearance: residents.has(id) ? 2 : approaches.has(id) ? 1 : 0,
          x: tile.x,
          y: tile.y,
          score: {
            rock: Number(stones > 0) * 3 + Number(trees === 0) + Number(dry),
            shade: Number(trees > 0 && trees < 4) * 3 + Number(shore) + 2 * Number(dry),
            shore: Number(shore) * 4 + Number(dry),
            sun: Number(trees === 0) * 2 + Number(dry) * 2 + Number(!stones),
          },
        },
      ];
    })
    .sort((a, b) => a.clearance - b.clearance || a.y - b.y || a.x - b.x);
};

/** Painting, moving anchors or adding scenery can invalidate a previously usable pin. */
export function resourcePinProblem(map: NormalizedSectorMap) {
  // Play matches the resource.<questId>. prefix, including named rotations.
  const pins = map.anchors.filter((a) => /^resource\..+\./.test(a.key));
  if (!pins.length) return;
  const counts = new Map<string, number>();
  for (const cell of map.anchors) {
    const id = key(cell);
    counts.set(id, (counts.get(id) ?? 0) + 1);
  }
  const ground = new Set(resourceGround(map).map((cell) => cell.id));
  for (const pin of pins) {
    const site = `Gathering site at ${pin.x}, ${pin.y}`;
    if (counts.get(key(pin)) !== 1)
      return `${site} overlaps another anchor. Move one to a different hex.`;
    if (!ground.has(key(pin)))
      return `${site} needs open, reachable dry ground away from buildings and exits.`;
  }
}

/** Select the next free rotation only when a pin could be used by the published map. */
export const resourcePin = (
  map: NormalizedSectorMap,
  cell: SectorCoordinate,
  questId: string,
) => {
  if (
    map.anchors.some((anchor) => key(anchor) === key(cell)) ||
    !resourceGround(map).some((tile) => tile.id === key(cell))
  )
    return {
      error: "Select open, reachable ground away from buildings, exits and other pins.",
    };
  const id = Array.from({ length: 4 }, (_, i) => `resource.${questId}.${i}`).find(
    (id) => !map.anchors.some((anchor) => anchor.key === id),
  );
  return id
    ? { anchor: { key: id, x: cell.x, y: cell.y } }
    : { error: "All four sites are pinned." };
};
