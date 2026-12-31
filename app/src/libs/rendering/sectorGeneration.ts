import alea from "alea";
import type { Grid } from "honeycomb-grid";
import type { VillageStructure } from "@/drizzle/schema";
import { createHexGrid, type TerrainHex } from "@/libs/hexgrid";
import { buildGlobeClimate } from "@/libs/rendering/globeClimate";
import { sectorSpriteDescriptions } from "@/libs/rendering/sectorSprites";
import { createLocalWaterField, sectorFieldCell } from "@/libs/rendering/terrainData";
import {
  applyTerrainField,
  createTerrainField,
  MAX_SEABED_DEPTH,
  objectFootprints,
  sectorRelief,
  type TerrainCell,
  type TerrainField,
} from "@/libs/rendering/terrainElevation";
import { getVillageRoadLayout } from "@/libs/rendering/villageLandscape";
import { buildWorldRoadBuffers } from "@/libs/rendering/world3d/roadLayout";
import published from "@/libs/rendering/world3d/scenery.json";
import { worldSceneryLayout } from "@/libs/rendering/world3d/sceneryLayout";
import {
  planWorldSettlement,
  type StructureSite,
} from "@/libs/rendering/world3d/structureLayout";
import {
  buildWorldTerrain,
  type TerrainBorder,
  type WorldTerrainData,
} from "@/libs/rendering/world3d/terrain";
import { hasWorldWaterDepth } from "@/libs/rendering/worldArt";
import { buildWindowNav, type WindowNav } from "@/libs/sector-map/navigation";
import { prepareSectorGrid } from "@/libs/sector-map/sector-grid";
import type { TerrainSpec } from "@/libs/sector-map/terrains";
import type { NormalizedSectorMap } from "@/libs/sector-map/types";
import { getSectorTile, postCells } from "@/libs/sector-map/validation";
import {
  getVillageWallDecorationClearanceKeys,
  planVillageWallWindow,
} from "@/libs/sector-map/village-walls";
import type { MapLocation } from "@/validators/mapLocation";

/**
 * Builds the travel window's shared terrain field and the tile values each scene
 * applies to its own grid. The same generator runs in a worker or in process.
 */
export const createSectorGeneration = () => {
  const windows = new Map<string, GeneratedWindow>();
  /** Field grids of the latest window; a crossing keeps those of the sectors it retains. */
  let fieldGrids: FieldGrids = new Map();

  return {
    /** Each sector's encoded tile values double as its terrain revision. */
    window: (request: TerrainWindowRequest) => {
      const key = JSON.stringify(
        request.entries.map(({ source, dx, dy }) => [
          source.sector,
          dx,
          dy,
          source.sourceKey,
        ]),
      );
      let results = windows.get(key);
      if (!results) {
        const generated = createGenerationWindow(request, fieldGrids);
        fieldGrids = generated.fieldGrids;
        results = {
          tiles: generated.results,
          wallPlans: generated.wallPlans,
          settlements: generated.settlements,
        };
        windows.set(key, results);
        while (windows.size > RETAINED_WINDOWS) {
          const oldest = windows.keys().next().value;
          if (oldest === undefined) break;
          windows.delete(oldest);
        }
      }
      return { ...results, tiles: new Map(results.tiles) };
    },
  };
};

/**
 * Message handler of the generation worker. Requests run one at a time in arrival order;
 * sources and libraries sent before are kept, mirroring the page's record of what it sent,
 * so a crossing transfers only the sectors that enter the window.
 */
export const createSectorWorkerHandler = () => {
  const generation = createSectorGeneration();
  let library: SectorLibrary | null = null;
  let sources = new Map<number, SectorSource>();
  let walls: GeneratedWindow["wallPlans"] | undefined;
  return async (
    message: SectorWorkerRequest,
  ): Promise<{ reply: SectorWorkerReply; transfer: ArrayBuffer[] }> => {
    try {
      if (message.type === "terrain") {
        // Recreate only the geometry getters. Foundation heights, roads and
        // neighbouring samples already include the final village layout.
        const { width, origin, cells, roads, border, cap } = message.request;
        const grid = createHexGrid(width, 0, 0, origin);
        grid.setHexes(
          cells.map(({ col, row, ...surface }) =>
            Object.assign(grid.createHex({ col, row }), surface),
          ),
        );
        const { tiles: _tiles, ...buffers } = buildWorldTerrain(
          grid,
          roads,
          border,
          cap,
        );
        const result: GeneratedSurface = buffers;
        const { scenery } = message.request;
        const source = scenery && sources.get(scenery.sector);
        const wall = scenery && walls?.get(scenery.sector);
        // Other travel scenes can replace the worker's window between requests.
        // Leave placement to the requesting scene when its inputs are no longer resident.
        if (
          scenery &&
          source &&
          library?.decorations &&
          groundedSectorKey(source.sourceKey, wall?.foundationKeys) === scenery.key
        ) {
          for (const tile of grid)
            tile.authored = getSectorTile(source.map, { x: tile.col, y: tile.row });
          const roadLayout = getVillageRoadLayout(grid, roads);
          const wallsToClear = wall
            ? getVillageWallDecorationClearanceKeys(wall)
            : new Set<string>();
          const descriptions = sectorSpriteDescriptions({
            map: source.map,
            grid,
            decorations: library.decorations,
            structures: source.structures,
            wall: wall ?? null,
            wallsToClear,
            lightLayout: false,
            roads,
            roadLayout,
            locations: source.locations,
            mapAssets: library.mapAssets,
          });
          if (roads.size || scenery.sites.length)
            result.roads = await buildWorldRoadBuffers(grid, roads, source.sector, {
              layout: roadLayout,
              entrances: scenery.sites.map((site) => site.point),
            });
          result.scenery = worldSceneryLayout(descriptions, grid, published, {
            sector: source.sector,
            sites: scenery.sites,
            roads: roadLayout,
            walls: wallsToClear,
            anchors: source.map.anchors.flatMap(postCells),
          });
        }
        const transfer = [
          ...Object.values(result.solid),
          ...Object.values(result.water),
        ].map((a) => a.buffer);
        if (result.roads) {
          const { positions, indices, colours, paving } = result.roads;
          transfer.push(
            positions.buffer,
            indices.buffer,
            colours.buffer,
            paving.buffer,
          );
        }
        return { reply: { id: message.id, result }, transfer };
      }
      if (message.type === "globe") {
        const result = buildGlobeClimate(message.request.protectedSectors);
        return { reply: { id: message.id, result }, transfer: [result.buffer] };
      }
      const { request } = message;
      if (request.library) library = request.library;
      if (!library) throw new Error("Sector library was never sent");
      const window = new Map<number, SectorSource>();
      const entries = request.entries.map(({ source, ...entry }) => {
        const known = source ?? sources.get(entry.sector);
        if (!known) throw new Error(`Sector ${entry.sector} source was never sent`);
        window.set(entry.sector, known);
        return { ...entry, source: known };
      });
      sources = window;
      const result = generation.window({ ...request, library, entries });
      walls = result.wallPlans;
      return { reply: { id: message.id, result }, transfer: [] };
    } catch (error) {
      return {
        reply: {
          id: message.id,
          error: {
            message: error instanceof Error ? error.message : String(error),
            stack: error instanceof Error ? error.stack : undefined,
          },
        },
        transfer: [],
      };
    }
  };
};

// Two consecutive letters per integer terrace, starting at the deepest seabed.
// A grid without a terrain field has no terraces or ice.
const FIRST_TERRACE = "A".charCodeAt(0);
/** Represent a flat sector with one neutral tile code per hex. */
export const flatSectorTiles = (size: number) => "-".repeat(size);

/** Copies generated tile values onto a grid prepared from the same sources. */
export const applySectorTiles = (grid: Grid<TerrainHex>, tiles: string) => {
  let index = 0;
  for (const tile of grid) {
    tile.asset = tile.spec?.key;
    const value = tiles.charCodeAt(index++) - FIRST_TERRACE;
    tile.terrace = value < 0 ? undefined : Math.floor(value / 2) - MAX_SEABED_DEPTH;
    tile.frozen = value >= 0 && value % 2 === 1;
  }
};

const createGenerationWindow = (
  request: TerrainWindowRequest,
  previous: FieldGrids,
) => {
  const results = new Map<number, string>();
  const fieldGrids: FieldGrids = new Map();
  const settlements = new Map<number, Settlement>();
  const placed = request.entries.map((entry) => ({ ...entry.source, ...entry }));
  const wallPlans = planVillageWallWindow(placed);
  // One terrain field spans the same aligned grid as travel, without changing its navigation.
  const nav = request.nav ?? buildWindowNav(placed, 10);
  if (!nav) return { results, fieldGrids, wallPlans, settlements };
  const cells = new Map<TerrainHex, TerrainCell>();
  for (const entry of request.entries) {
    const { source } = entry;
    // Settlements stay level; wild sectors rise in steps around their shrines and paths.
    const settled = !!source.villageType;
    const relief = sectorRelief(source.sector, source.map.width, source.map.height);
    const retained = previous.get(source.sector);
    const plan = wallPlans.get(source.sector) ?? null;
    const sourceKey = groundedSectorKey(source.sourceKey, plan?.foundationKeys);
    const grid =
      retained?.sourceKey === sourceKey
        ? retained.grid
        : prepareSectorGrid(
            request.logicalWidth,
            alea(source.sector + 1),
            source.globalTileType,
            source.structures,
            source.map,
            request.library.terrains,
            source.villageType,
            plan,
          ).grid;
    fieldGrids.set(source.sector, { sourceKey, grid });
    const footprints = objectFootprints(grid, source.map.objects);
    for (const tile of grid) {
      const unified = nav.toUnified(entry.dx, entry.dy, tile.col, tile.row);
      if (unified)
        cells.set(unified, sectorFieldCell(tile, { settled, footprints, relief }));
    }
  }
  const field = createTerrainField(nav.pathFinder.grid, cells);
  for (const entry of request.entries) {
    const { sector } = entry.source;
    const current = fieldGrids.get(sector);
    if (!current) continue;
    const { grid } = current;
    const local = sectorField(nav, field, entry, grid) ?? createLocalWaterField(grid);
    if (!local) {
      results.set(sector, flatSectorTiles(grid.size));
      continue;
    }
    applyTerrainField(grid, local, (tile) => hasWorldWaterDepth(tile.spec));
    let tiles = "";
    for (const tile of grid) {
      const level = (tile.terrace ?? 0) + MAX_SEABED_DEPTH;
      tiles += String.fromCharCode(FIRST_TERRACE + 2 * level + Number(tile.frozen));
    }
    results.set(sector, tiles);
    // Route the settlement on the same field used for its height samples.
    // Neighbouring terrain can change the best facing even for a retained map.
    if (entry.source.structures.length || wallPlans.get(sector)) {
      const retained = previous.get(sector);
      const layout =
        retained?.sourceKey === current.sourceKey &&
        retained.tiles === tiles &&
        retained.layout
          ? retained.layout
          : planWorldSettlement(
              grid,
              entry.source.structures,
              entry.source.map,
              wallPlans.get(sector) ?? null,
            );
      current.tiles = tiles;
      current.layout = layout;
      settlements.set(sector, layout);
    }
  }
  return { results, fieldGrids, wallPlans, settlements };
};

/** The window's terrain field seen from one sector, whose local points map onto the window grid. */
const sectorField = (
  nav: WindowNav,
  field: TerrainField,
  entry: WindowSourceEntry,
  grid: Grid<TerrainHex>,
): TerrainField | undefined => {
  const { dx, dy } = entry;
  const unifiedOrigin = nav.toUnified(dx, dy, 0, 0),
    localOrigin = grid.getHex({ col: 0, row: 0 });
  if (!unifiedOrigin || !localOrigin) return undefined;
  // Read the hex coordinate getters once per sector, outside the water corner loop.
  const { x, y, width, height } = unifiedOrigin;
  const { x: localX, y: localY, width: localWidth, height: localHeight } = localOrigin;
  const toWindow = (point: { x: number; y: number }) => ({
    x: x + ((point.x - localX) * width) / localWidth,
    y: y + ((point.y - localY) * height) / localHeight,
  });
  return {
    level: (tile) => {
      const unified = nav.toUnified(dx, dy, tile.col, tile.row);
      return unified ? field.level(unified) : 0;
    },
    sample: (point) => field.sample(toWindow(point)),
    at: (point) => field.at(toWindow(point)),
  };
};

/** Keep the previous window's tile values for return crossings. */
const RETAINED_WINDOWS = 2;

/** Everything a sector's generated content depends on besides its window neighbours. */
export type SectorSource = {
  sector: number;
  sourceKey: string;
  map: NormalizedSectorMap;
  structures: VillageStructure[];
  villageType: string | null;
  globalTileType: number;
  locations: MapLocation[];
};

/** Shared terrain definitions are resent whenever the library version changes. */
export type SectorLibrary = {
  version: string;
  terrains: Map<string, TerrainSpec>;
  decorations?: Parameters<typeof sectorSpriteDescriptions>[0]["decorations"];
  mapAssets?: Parameters<typeof sectorSpriteDescriptions>[0]["mapAssets"];
};

/** A sector's offset can change while the worker retains its source. */
export type WindowSourceEntry = {
  dx: number;
  dy: number;
  source: SectorSource;
};

export type TerrainWindowRequest = {
  logicalWidth: number;
  library: SectorLibrary;
  entries: WindowSourceEntry[];
  /** Navigation already built for these entries, shared when generation runs in process. */
  nav?: WindowNav | null;
};

/** The globe climate field (`globeClimate.ts`) for the map's protected land sectors. */
export type GlobeClimateRequest = { protectedSectors: number[] };

/** A window request whose sources and library may be omitted when the worker holds them. */
export type WorkerWindowRequest = Omit<
  TerrainWindowRequest,
  "library" | "entries" | "nav"
> & {
  library?: SectorLibrary;
  entries: (Omit<WindowSourceEntry, "source"> & {
    sector: number;
    source?: SectorSource;
  })[];
};

/** Geometry inputs only. The client keeps its original hexes for hit testing. */
export type TerrainMeshRequest = {
  width: number;
  origin: TerrainHex["origin"];
  cells: Pick<
    TerrainHex,
    | "col"
    | "row"
    | "spec"
    | "level"
    | "terrace"
    | "terraceRise"
    | "frozen"
    | "hasStructure"
    | "battleBiome"
    | "zone"
    | "blocked"
  >[];
  roads: ReadonlySet<string>;
  border: TerrainBorder;
  cap?: Parameters<typeof buildWorldTerrain>[3];
  scenery?: { sector: number; key: string; sites: StructureSite[] };
};

export type GeneratedSurface = Omit<WorldTerrainData, "tiles"> & {
  scenery?: ReturnType<typeof worldSceneryLayout>;
  roads?: Awaited<ReturnType<typeof buildWorldRoadBuffers>>;
};
export type SectorWorkerRequest =
  | { id: number; type: "terrain"; request: TerrainMeshRequest }
  | { id: number; type: "window"; request: WorkerWindowRequest }
  | { id: number; type: "globe"; request: GlobeClimateRequest };

/** A neighbouring wall can change a retained sector without a map revision. */
export const groundedSectorKey = (
  sourceKey: string,
  foundations?: ReadonlySet<string>,
) =>
  foundations?.size ? sourceKey + JSON.stringify([...foundations].sort()) : sourceKey;

/** Render and terrain generation must share the same cross-border foundations. */
export type GeneratedWindow = {
  settlements?: Map<number, Settlement>;
  tiles: Map<number, string>;
  wallPlans: ReturnType<typeof planVillageWallWindow>;
};

export type SectorWorkerReply =
  | {
      id: number;
      result: GeneratedWindow | Uint8Array | GeneratedSurface;
    }
  | { id: number; error: { message: string; stack?: string } };

type Settlement = ReturnType<typeof planWorldSettlement>;
type FieldGrids = Map<
  number,
  { sourceKey: string; grid: Grid<TerrainHex>; tiles?: string; layout?: Settlement }
>;
