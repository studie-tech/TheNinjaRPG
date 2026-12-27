import { nanoid } from "nanoid";
import type { TerrainSpec } from "@/libs/sector-map/terrains";
import type {
  NormalizedSectorMap,
  NormalizedSectorObject,
  SectorCoordinate,
} from "@/libs/sector-map/types";
import {
  getNeighborCoordinates,
  getSectorTileKey,
  isCoordinateInSectorMap,
} from "@/libs/sector-map/validation";

const key = (cell: SectorCoordinate) => getSectorTileKey(cell.x, cell.y);

/** Expand the brush on the same staggered grid as movement, clipping at sector edges. */
export function brushCells(
  map: NormalizedSectorMap,
  path: SectorCoordinate[],
  wide: boolean,
) {
  const cells = new Map<string, SectorCoordinate>();
  for (const point of path) {
    cells.set(key(point), point);
    if (wide)
      for (const neighbor of getNeighborCoordinates(point)) {
        if (isCoordinateInSectorMap(map, neighbor)) cells.set(key(neighbor), neighbor);
      }
  }
  return cells;
}

/** One stroke is one undo step. Keep unmodified tiles and non-scenery objects by reference. */
export function applyBrush(
  map: NormalizedSectorMap,
  cells: Map<string, SectorCoordinate>,
  brush:
    | { tool: "paint"; terrain: TerrainSpec }
    | { tool: "place"; asset: string }
    | { tool: "erase" },
) {
  if (brush.tool === "paint") {
    const { key: terrain, battleBiome, defaultWalkCost, isWater } = brush.terrain;
    let changed = false;
    const tiles = map.tiles.map((tile) => {
      if (!cells.has(key(tile)) || tile.terrain === terrain) return tile;
      changed = true;
      const zone =
        tile.zone === "water" || tile.zone === "wilderness"
          ? isWater
            ? "water"
            : "wilderness"
          : tile.zone;
      return {
        ...tile,
        terrain,
        battleBiome,
        walkCost: defaultWalkCost,
        zone,
      } as typeof tile;
    });
    return changed ? { ...map, tiles } : map;
  }
  if (brush.tool === "erase") {
    const objects = map.objects.filter(
      (item) => item.type !== "decoration" || !cells.has(key(item)),
    );
    return objects.length === map.objects.length ? map : { ...map, objects };
  }
  const occupied = new Set(
    map.objects
      .filter((item) => item.type === "decoration" && item.assetKey === brush.asset)
      .map(key),
  );
  const additions: NormalizedSectorObject[] = [];
  for (const [id, { x, y }] of cells) {
    if (!occupied.has(id))
      additions.push({ id: nanoid(), x, y, type: "decoration", assetKey: brush.asset });
  }
  return additions.length ? { ...map, objects: [...map.objects, ...additions] } : map;
}

/** Authored anchor objects and the travel lookup must always share their coordinates. */
export function moveAnchor(
  map: NormalizedSectorMap,
  anchor: string,
  { x, y }: SectorCoordinate,
) {
  return {
    ...map,
    anchors: map.anchors.map((item) =>
      item.key === anchor ? { ...item, x, y } : item,
    ),
    objects: map.objects.map((item) =>
      item.type !== "decoration" && item.anchorKey === anchor
        ? { ...item, x, y }
        : item,
    ),
  };
}
