import type { MapAsset, VillageStructure } from "@/drizzle/schema";
import type { PathCalculator, TerrainHex } from "@/libs/hexgrid";
import type { MapAnchor, MapAnchors } from "@/libs/mapAnchors";
import type {
  TravelActorHit,
  TravelActorsSnapshot,
} from "@/libs/rendering/travelPlacements";
import type { CharacterModelSources } from "@/libs/rendering/world3d/modelProfile";
import type { TravelSound } from "@/libs/rendering/world3d/travelSounds";
import type { WorldWeather } from "@/libs/rendering/worldWeatherState";
import type { DecorationAsset } from "@/libs/sector-map/decorations";
import type {
  Footing,
  SectorFooting,
  SharedFooting,
  TravelCell,
} from "@/libs/sector-map/footing";
import type { WindowNav } from "@/libs/sector-map/navigation";
import type { TerrainSpec } from "@/libs/sector-map/terrains";
import type { NormalizedSectorMap, SectorCoordinate } from "@/libs/sector-map/types";
import type { NpcWalk } from "@/libs/sector-map/world-types";
import { clamp } from "@/utils/math";
import type { MapLocation } from "@/validators/mapLocation";

/** Furthest out the sector camera zooms. */
export const TRAVEL_MIN_ZOOM = 0.8;
export const TRAVEL_GUIDED_ZOOM = 5;
export const TRAVEL_MAX_ZOOM = 24;
/** Keep the initial character scale readable across compact and wide map canvases. */
export const travelDefaultZoom = (width: number) =>
  clamp((2.4 * 600) / Math.max(1, width), TRAVEL_MIN_ZOOM, TRAVEL_GUIDED_ZOOM);

/** Proximity to the active walking perimeter, independent of the objective's wording. */
export type AreaEdge = "clear" | "near" | "limit";

export type TravelSceneOptions = {
  sources?: CharacterModelSources;
  onMovementSound?: (sound: TravelSound) => void;
  canPickMaskedPlayer: (userId: string) => boolean;
  onActorHover: (key: string | null, pointerType: string | null) => void;
  mount: HTMLElement;
  signal: AbortSignal;
  lightLayout: boolean;
  getSnapshot: () => TravelSnapshot;
  onError: (error: unknown) => void;
  /** Runs when sector terrain is usable, possibly before scenery or this factory finishes. */
  onReady: () => void;
  onTap: (hit: TravelPick) => void;
  /** Touch selects through onTap; a missing pointer preserves DOM actions while entering them. */
  onHover: (
    structureId: string | null,
    locationId: string | null,
    pointerType: string | null,
  ) => void;
  /** Only changes of warning level reach the HUD. */
  onAreaEdgeChange?: (edge: AreaEdge) => void;
  /** Whether the runner can omit this tile between the retained origin and next stride. */
  canBatchStep?: (
    cell: SectorFooting,
    origin: TravelCell,
    next?: TravelCell,
  ) => boolean;
  /** Stop steering when a grounded approach opens an entrance. */
  onDoor?: (id: string) => boolean;
  /** Follow the predicted runner with cached terrain while admission is pending. */
  onWindowPreview?: (preview: { from: number; sector: number } | undefined) => void;
  onStep?: (next: SectorFooting) => void;
  onFooting?: (point: SharedFooting) => void;
  onZoom: (zoom: number) => void;
  /** What overlays hold on to; the scene reports where those things stand as they move. */
  anchors?: MapAnchors;
  initialZoom: number;
};

export type TravelWindowEntry = {
  sector: number;
  dx: number;
  dy: number;
  map: NormalizedSectorMap;
  structures: VillageStructure[];
  villageType: string | null;
  globalTileType: number;
};
export type TravelSnapshot = Omit<TravelActorsSnapshot, "grid"> & {
  /** Increment for user/presence changes; users-array identity alone does not reconcile actors. */
  actorRevision: number;
  thirdPerson?: boolean;
  /** Keep an ordinary stride alongside a walking guide. Sprint stays manual. */
  walkingWithGuide?: boolean;
  /** Stable membership rule shared by steering, tap destinations and the visible border. */
  walkArea?: (cell: TravelCell) => boolean;
  travelling?: boolean;
  window: TravelWindowEntry[];
  nav: WindowNav | null;
  /** Local previews use the very same terrain costs and obstacles as the selected walk. */
  localPathFinder?: PathCalculator | null;
  /** Stationary village cast, including guests present during this visit. */
  residents?: TravelActorsSnapshot["users"];
  col: number;
  row: number;
  enabled: boolean;
  /** Committed destination takes precedence over hover while the journey is in progress. */
  routeTarget?: { sector: number; x: number; y: number; readerQuestId?: string } | null;
  /** The edges selected for this local walk, shared with the marker animation. */
  routePath?: readonly TerrainHex[];
  /** Ungated world-clock brightness; ambient and contact-shadow consumers apply their own preference. */
  brightness: number;
  /** Server-corrected cycle clock; null disables cycle-dependent directional lighting. */
  lightDate?: Date | null;
  /** Local visual override; the server-corrected live clock supplies regional weather otherwise. */
  weather?: WorldWeather | null;
  weatherTime?: number;
  decorations: Map<string, DecorationAsset>;
  terrains: Map<string, TerrainSpec>;
  /** Change when terrain, decoration or map-asset content changes to invalidate static artwork. */
  libraryVersion: string;
  locations: MapLocation[];
  mapAssets: Pick<MapAsset, "id" | "imageUrl" | "renderScale">[];
  /** Kept in view with the viewer: the camera follows the point halfway between them. */
  cameraFocus?: (MapAnchor & { isCrossing?: boolean; crossing?: NpcWalk }) | null;
  /** A track underfoot and its first step, before the animal appears. */
  huntSign?: { sector: number; track: SectorCoordinate; target: SectorCoordinate };
  /** Physical object under the player's hands during a timed collection. */
  pickup?: { key: string; start: number; deadline: number };
};
export type TravelPick = {
  tile: { sector: number; hex: TerrainHex; offset?: Footing } | null;
  actor: TravelActorHit | null;
  structureId: string | null;
  locationId: string | null;
};
