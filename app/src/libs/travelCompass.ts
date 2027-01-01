import { MAP_WORLD_COLUMNS } from "@/drizzle/constants";
import { isValidSectorId } from "@/libs/sector-map/sector-ids";
import { sectorGridNeighbors, sectorGridPosition } from "@/libs/sector-map/world-grid";

export type CompassDestination =
  | { type: "home" }
  | { type: "village"; villageId: string }
  | { type: "sector"; sector: number };

/** Restore only recognized compass choices; malformed browser storage defaults to home. */
export const parseCompassDestination = (stored: unknown): CompassDestination => {
  if (stored && typeof stored === "object") {
    if (
      "type" in stored &&
      stored.type === "village" &&
      "villageId" in stored &&
      typeof stored.villageId === "string" &&
      stored.villageId
    ) {
      return { type: "village", villageId: stored.villageId };
    }
    if (
      "type" in stored &&
      stored.type === "sector" &&
      "sector" in stored &&
      typeof stored.sector === "number" &&
      isValidSectorId(stored.sector)
    ) {
      return { type: "sector", sector: stored.sector };
    }
  }
  return { type: "home" };
};

export type CompassVillage = { id: string; name: string; sector: number };

/** The minimap follows the same explicit selection as the destination compass. */
export const getCompassTarget = (
  destination: CompassDestination,
  home?: Pick<CompassVillage, "name" | "sector"> | null,
  villages?: readonly CompassVillage[],
) => {
  if (destination.type === "home") return home;
  if (destination.type === "village")
    return villages?.find((village) => village.id === destination.villageId);
  return { name: `Sector ${destination.sector}`, sector: destination.sector };
};

/** Pick one walkable border at a time. Resolve latitude first, then the shortest wrapped longitude. */
export function nextTrailSector(from: number, destination: number) {
  const start = sectorGridPosition(from);
  const end = sectorGridPosition(destination);
  if (!start || !end || destination === from) return;
  const [north, east, south, west] = sectorGridNeighbors(from);
  if (end.row < start.row)
    return { sector: north, direction: "north", entry: "south" } as const;
  if (end.row > start.row)
    return { sector: south, direction: "south", entry: "north" } as const;
  return (end.column - start.column + MAP_WORLD_COLUMNS) % MAP_WORLD_COLUMNS <=
    MAP_WORLD_COLUMNS / 2
    ? ({ sector: east, direction: "east", entry: "west" } as const)
    : ({ sector: west, direction: "west", entry: "east" } as const);
}

/** Screen-space bearing toward a sector, using the world's shortest wrapped longitude. */
export const getSectorCompassBearing = (fromSector: number, toSector: number) => {
  const from = sectorGridPosition(fromSector);
  const to = sectorGridPosition(toSector);
  if (!from || !to) return null;
  const east =
    ((to.column - from.column + MAP_WORLD_COLUMNS * 1.5) % MAP_WORLD_COLUMNS) -
    MAP_WORLD_COLUMNS / 2;
  const south = to.row - from.row;
  const angle = ((Math.atan2(east, -south) * 180) / Math.PI + 360) % 360;
  const directions = [
    "north",
    "northeast",
    "east",
    "southeast",
    "south",
    "southwest",
    "west",
    "northwest",
  ] as const;
  return {
    angle,
    direction: directions[Math.round(angle / 45) % directions.length] ?? "north",
    arrived: fromSector === toSector,
  };
};
