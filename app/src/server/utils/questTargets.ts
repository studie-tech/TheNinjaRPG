import alea from "alea";
import type { VillageStructure } from "@/drizzle/schema";
import { snapQuestTargetsToReachable } from "@/libs/quest";
import {
  planWorldSettlement,
  STRUCTURE_CLEARANCE,
  structureFootprint,
} from "@/libs/rendering/world3d/structureLayout";
import { worldGroundPoint } from "@/libs/rendering/world3d/terrain";
import { placeVillageBuildings } from "@/libs/sector-map/buildings";
import { insideTravelCell } from "@/libs/sector-map/footing";
import { prepareSectorGrid } from "@/libs/sector-map/sector-grid";
import { BUILTIN_TERRAINS_BY_KEY } from "@/libs/sector-map/terrains";
import type { NormalizedSectorMap, SectorCoordinate } from "@/libs/sector-map/types";
import { getSectorTileKey } from "@/libs/sector-map/validation";
import type { UserWithRelations } from "@/routers/profile";
import { getSectorTileType } from "@/server/utils/sectorMap";
import type { QuestTrackerType } from "@/validators/objectives";

/** Check village fights against the same entrances and rotations as travel. The
 * shared quest evaluator also runs on clients without the settlement planner. */
export const checkQuestTargets = (
  user: NonNullable<UserWithRelations>,
  trackers: QuestTrackerType[],
  maps: ReadonlyMap<number, NormalizedSectorMap>,
) => {
  const home = user.village;
  const map = home && maps.get(home.sector);
  let covered: Set<string> | undefined;
  const canFight = (tile: SectorCoordinate) => {
    if (!map || !home?.structures?.length) return true;
    // A movement projection can omit the structure definitions. The next full
    // profile rechecks the current sector with its complete village snapshot.
    const structures = home.structures;
    if (!structures.every((s): s is VillageStructure => s.hasPage !== undefined))
      return true;
    covered ??= battleCoverage(map, structures, home.type);
    return !covered.has(getSectorTileKey(tile.x, tile.y));
  };
  return snapQuestTargetsToReachable(user, trackers, maps, canFight);
};

// The published map and village definitions are already version-checked on read.
// Memoize only the derived geometry for that immutable layout, never a player's target.
const coverage = new WeakMap<
  NormalizedSectorMap,
  { layout: string; cells: Set<string> }
>();
const battleCoverage = (
  map: NormalizedSectorMap,
  structures: VillageStructure[],
  villageType: string,
) => {
  const layout = JSON.stringify([
    villageType,
    structures.map((s) => [
      s.id,
      s.hasPage,
      s.route,
      s.image,
      s.worldArt?.sourceImage,
      s.worldArt?.route,
      s.longitude,
      s.latitude,
    ]),
  ]);
  const current = coverage.get(map);
  if (current?.layout === layout) return current.cells;
  const cells = coveredBattleTiles(map, structures, villageType);
  coverage.set(map, { layout, cells });
  return cells;
};

/** A building can cover the centre while leaving room to step aside within the
 * same hex. Move a target only if travel's shortest exit leaves that hex. */
const coveredBattleTiles = (
  map: NormalizedSectorMap,
  structures: VillageStructure[],
  villageType: string,
) => {
  const placed = placeVillageBuildings(structures, map);
  const { grid, villageWallPlan } = prepareSectorGrid(
    map.width,
    alea(map.sector + 1),
    getSectorTileType(map.sector),
    placed,
    map,
    new Map(BUILTIN_TERRAINS_BY_KEY),
    villageType,
  );
  const { sites } = planWorldSettlement(grid, placed, map, villageWallPlan);
  const boxes = sites.flatMap(({ point, definition, yaw }) =>
    definition ? [structureFootprint(point, definition, yaw)] : [],
  );
  const covered = new Set<string>();
  for (const tile of grid) {
    const point = worldGroundPoint(tile, tile.width);
    for (const box of boxes) {
      const x = point.x - box.x,
        z = point.z - box.z;
      const dx =
        box.halfWidth + STRUCTURE_CLEARANCE - Math.abs(x * box.dz - z * box.dx);
      const dz =
        box.halfDepth + STRUCTURE_CLEARANCE - Math.abs(x * box.dx + z * box.dz);
      if (dx <= 0 || dz <= 0) continue;
      if (
        !insideTravelCell(
          dx < dz
            ? { x: dx * box.dz, z: dx * box.dx }
            : { x: dz * box.dx, z: dz * box.dz },
        )
      )
        covered.add(getSectorTileKey(tile.col, tile.row));
      break;
    }
  }
  return covered;
};
