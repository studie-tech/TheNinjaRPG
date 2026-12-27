import type { VillageStructure } from "@/drizzle/schema";
import type { NormalizedSectorMap, SectorBuilding } from "@/libs/sector-map/types";
import {
  getSectorTileKey,
  isCoordinateInSectorMap,
} from "@/libs/sector-map/validation";
import {
  isVillageStructurePlacementAllowed,
  usesVillageWalls,
} from "@/libs/sector-map/village-walls";

type Building = Pick<VillageStructure, "id" | "hasPage" | "longitude" | "latitude">;

/** Version only real entrances. Walls, off-map services and hidden placeholders have no model. */
export const villageBuildings = (structures: readonly Building[]): SectorBuilding[] =>
  structures
    .filter((s) => s.hasPage && s.longitude >= 0 && s.latitude >= 0)
    .map(({ id, longitude: x, latitude: y }) => ({ id, x, y }));

/** Reconcile history with the current roster without resurrecting deleted services. */
export const withVillageBuildings = (
  map: NormalizedSectorMap,
  structures: readonly Building[],
) => {
  const active = villageBuildings(structures);
  if (!active.length && !map.buildings) return map;
  const saved = new Map(map.buildings?.map((b) => [b.id, b]));
  return { ...map, buildings: active.map((b) => saved.get(b.id) ?? b) };
};

/** Use a revision's entrances everywhere geometry, walls and navigation are derived. */
export const placeVillageBuildings = <T extends Building>(
  structures: T[],
  map: NormalizedSectorMap,
): T[] => {
  if (!map.buildings?.length) return structures;
  const layout = new Map(map.buildings.map((b) => [b.id, b]));
  return structures.map((s) => {
    const b = layout.get(s.id);
    return b ? { ...s, longitude: b.x, latitude: b.y } : s;
  });
};

/** Reject incomplete or foreign layouts as well as collisions and inaccessible perimeter tiles. */
export const buildingProblem = (
  map: NormalizedSectorMap,
  roster: readonly SectorBuilding[],
  villageType?: string,
) => {
  const remaining = new Set(roster.map((b) => b.id));
  const occupied = new Set<string>();
  const stale = "Village buildings changed. Reopen this version before saving.";
  for (const building of map.buildings ?? []) {
    if (!remaining.delete(building.id)) return stale;
    if (!isCoordinateInSectorMap(map, building))
      return "Buildings must stay inside the sector.";
    if (
      usesVillageWalls(villageType) &&
      !isVillageStructurePlacementAllowed(map, building)
    )
      return "Keep buildings at least three hexes from the sector border.";
    const key = getSectorTileKey(building.x, building.y);
    if (occupied.has(key)) return "A building already occupies this hex.";
    occupied.add(key);
  }
  return remaining.size ? stale : undefined;
};
