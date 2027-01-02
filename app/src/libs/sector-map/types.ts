import type { CombatBiome } from "@/drizzle/constants";
import type { VillagePost } from "@/validators/encounter";

/** Canonical tile zones for terrain painting */
export const SECTOR_MAP_ZONES = [
  "wilderness",
  "village",
  "safezone",
  "water",
  "road",
  "structure",
  "shrine",
] as const;
export type SectorMapZone = (typeof SECTOR_MAP_ZONES)[number];

/** Canonical object types on a sector (runtime list so consumers and
 * tests derive from one source instead of copying it) */
export const SECTOR_MAP_OBJECT_TYPES = [
  "anchor",
  "decoration",
  "exit",
  "landmark",
  "shrine",
  "structure",
] as const;
export type SectorMapObjectType = (typeof SECTOR_MAP_OBJECT_TYPES)[number];

/** Anchor key string; conventionally namespaced "spawn.*", "structure.*",
 * "shrine.*", "exit.*", "quest.*" */
export type SectorMapAnchorKey = string;

export interface NormalizedSectorTile {
  x: number;
  y: number;
  /** Open terrain-registry key (built-ins or creator-defined kinds) */
  terrain: string;
  /** Positive path weight; zero uses the standard sector walking cost. */
  walkCost: number;
  /** Dense terrain palette flag; sector travel remains traversable. */
  blocked: boolean;
  zone: SectorMapZone;
  battleBiome: CombatBiome;
  assetKey?: string;
  /** Set to false to suppress procedural sprite decorations on this tile */
  decoration?: boolean;
}

export interface NormalizedSectorObject {
  id: string;
  type: SectorMapObjectType;
  x: number;
  y: number;
  route?: string;
  assetKey?: string;
  anchorKey?: SectorMapAnchorKey;
  /** Height in hex units; when absent the asset library's renderScale default applies */
  scale?: number;
  /** Horizontal offset as a fraction of tile width (decorations) */
  offsetX?: number;
  /** Vertical offset as a fraction of tile height (decorations); positive is
   *  down, towards the lower edge */
  offsetY?: number;
}

export interface NormalizedSectorAnchor {
  post?: VillagePost;
  key: SectorMapAnchorKey;
  x: number;
  y: number;
}

export interface NormalizedSectorExit {
  fromAnchor: SectorMapAnchorKey;
  targetSector: number;
  targetAnchor: SectorMapAnchorKey;
  travelCost?: number;
}

/** The hex is the entrance. An omitted facing lets the settlement planner choose it. */
export interface SectorBuilding extends SectorCoordinate {
  id: string;
  rotation?: number;
}

export interface NormalizedSectorMap {
  buildings?: SectorBuilding[];
  formatVersion: number;
  sector: number;
  name: string;
  width: number;
  height: number;
  tiles: NormalizedSectorTile[];
  objects: NormalizedSectorObject[];
  anchors: NormalizedSectorAnchor[];
  exits: NormalizedSectorExit[];
}

export interface SectorCoordinate {
  x: number;
  y: number;
}
