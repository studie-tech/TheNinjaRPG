import type { VillageStructure } from "@/drizzle/schema";
import type { ResourceSite } from "@/libs/fieldResources";
import type { MapLocation } from "@/validators/mapLocation";

/** One set of small, filled silhouettes for both the canvas and its filter key. */
export const minimapSymbols = {
  quests: { label: "Quest objectives", color: "#ffcc47", path: "M0 -7L7 0 0 7 -7 0Z" },
  village: {
    label: "Village & compass",
    color: "#76efff",
    path: "M-7 0L0 -6 7 0H5V6H1.5V1H-1.5V6H-5V0Z",
  },
  mission: {
    label: "Mission Hall",
    color: "#ffda73",
    path: "M-2 -6H2L1 2H-1ZM-1.5 3.5H1.5V6H-1.5Z",
  },
  hospital: {
    label: "Hospital",
    color: "#ff8992",
    path: "M-2 -6H2V-2H6V2H2V6H-2V2H-6V-2H-2Z",
  },
  shops: {
    label: "Shops",
    color: "#a1f2ba",
    path: "M-6 0L-5 -3H5L6 0V1H-6ZM-5 2H-3V4H0V2H5V6H-5ZM-5 -6H5V-4H-5Z",
  },
  arena: {
    label: "Battle Arena",
    color: "#ffac74",
    path: "M-5 -6L0 -4 5 -6V0Q5 4 0 7Q-5 4 -5 0Z",
  },
  shrine: {
    label: "Shrines",
    color: "#e5baff",
    path: "M-7 -6Q0 -4 7 -6L6 -3H4V-1H6V1H4V6H2V1H-2V6H-4V1H-6V-1H-4V-3H-6ZM-2 -3V-1H2V-3Z",
  },
  dungeon: {
    label: "Dungeons",
    color: "#ff916c",
    path: "M-6 6V0A6 6 0 0 1 6 0V6H3V0A3 3 0 0 0 -3 0V6Z",
  },
  hunting: {
    label: "Hunting tracks",
    color: "#ffc166",
    path: "M-6 4Q-4 -1 0 -2Q4 -1 6 4Q5 7 0 5Q-5 7 -6 4ZM-7 -4H-4V0H-7ZM-3 -7H0V-3H-3ZM1 -7H4V-3H1ZM5 -4H8V0H5Z",
  },
  gathering: {
    label: "Gathering",
    color: "#99f489",
    path: "M-5 5Q-8 -4 6 -6Q6 6 -3 5L3 -3Z",
  },
  mining: {
    label: "Mining",
    color: "#ffb478",
    path: "M0 -7L5 -2 4 4 0 7 -4 4 -5 -2ZM0 -4L-2 0 0 4 2 0Z",
  },
  landmark: { label: "Landmarks", color: "#fff1cd", path: "M-5 6V-6H6L3 -2 6 1H-3V6Z" },
};

export type MinimapLayer = keyof typeof minimapSymbols;
export type MinimapMarker = {
  kind: Exclude<MinimapLayer, "quests">;
  sector: number;
  tile?: { col: number; row: number };
  /** Only the compass target may point beyond the visible tiles. */
  showBearing?: boolean;
};

const routes: Partial<Record<string, MinimapMarker["kind"]>> = {
  "/townhall": "village",
  "/missionhall": "mission",
  "/hospital": "hospital",
  "/itemshop": "shops",
  "/blackmarket": "shops",
  "/battlearena": "arena",
  "/shrine": "shrine",
  "/dungeon": "dungeon",
};

/** Use published door tiles and visible scenery. Active quest locations have their own pins. */
export function minimapMarkers(
  sector: number,
  buildings: readonly Pick<
    VillageStructure,
    "route" | "hasPage" | "longitude" | "latitude"
  >[],
  locations: readonly MapLocation[],
  destination?: number,
  resources?: readonly ResourceSite[],
  trails?: readonly {
    sector: number;
    track: { x: number; y: number };
    approach: { x: number; y: number };
    session: { readyAt: Date | null } | null;
  }[],
) {
  const markers: MinimapMarker[] = [];
  const hasRemoteTarget = destination !== undefined && destination !== sector;
  if (hasRemoteTarget)
    markers.push({ kind: "village", sector: destination, showBearing: true });
  for (const building of buildings) {
    const kind = routes[building.route];
    if (!kind || (building.hasPage === 0 && kind !== "dungeon")) continue;
    markers.push({
      kind,
      sector,
      ...(kind === "village" && { showBearing: !hasRemoteTarget }),
      tile: { col: building.longitude, row: building.latitude },
    });
  }
  for (const location of locations) {
    if (
      location.sector !== sector ||
      location.active ||
      location.id.startsWith("dungeon:")
    )
      continue;
    markers.push({
      kind: "landmark",
      sector,
      tile: { col: location.longitude, row: location.latitude },
    });
  }
  for (const site of resources ?? []) {
    if (site.sector !== sector) continue;
    markers.push({
      kind:
        site.appearance.kind === "ore" || site.appearance.kind === "crystal"
          ? "mining"
          : "gathering",
      sector,
      tile: { col: site.x, row: site.y },
    });
  }
  for (const trail of trails ?? []) {
    if (trail.sector !== sector) continue;
    const point = trail.session?.readyAt ? trail.approach : trail.track;
    markers.push({ kind: "hunting", sector, tile: { col: point.x, row: point.y } });
  }
  return markers;
}
