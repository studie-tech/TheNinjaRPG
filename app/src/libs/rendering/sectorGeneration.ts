import alea from "alea";
import type { Grid } from "honeycomb-grid";
import type { VillageStructure } from "@/drizzle/schema";
import type { TerrainHex } from "@/libs/hexgrid";
import { buildGlobeClimate } from "@/libs/rendering/globeClimate";
import { buildSectorTerrainData } from "@/libs/rendering/sectorData";
import { sectorFieldCell } from "@/libs/rendering/terrainData";
import {
  applyTerrainField,
  createTerrainField,
  MAX_SEABED_DEPTH,
  objectFootprints,
  sectorRelief,
  type TerrainCell,
  type TerrainField,
} from "@/libs/rendering/terrainElevation";
import { hasWorldWaterDepth } from "@/libs/rendering/worldArt";
import { buildWindowNav, type WindowNav } from "@/libs/sector-map/navigation";
import { prepareSectorGrid } from "@/libs/sector-map/sector-grid";
import type { TerrainSpec } from "@/libs/sector-map/terrains";
import type { NormalizedSectorMap } from "@/libs/sector-map/types";
import { planVillageWallWindow } from "@/libs/sector-map/village-walls";
import type { MapLocation } from "@/validators/mapLocation";

/**
 * Builds the travel window's shared terrain field and the tile values each scene
 * applies to its own grid. The same generator runs in a worker or in process.
 */
export const createSectorGeneration = () => {
  const windows = new Map<string, GenerationWindow>();
  /** Field grids of the latest window; a crossing keeps those of the sectors it retains. */
  let fieldGrids = new Map<number, { sourceKey: string; grid: Grid<TerrainHex> }>();

  return {
    /**
     * Registers the window's sources and builds its terrain field, returning what the field
     * gives each sector. Without a field (light layout) no sector has a result.
     */
    window: (request: WindowRequest) => {
      let state = windows.get(request.key);
      if (!state) {
        state = createGenerationWindow(request, fieldGrids);
        fieldGrids = state.fieldGrids;
        windows.set(request.key, state);
        while (windows.size > RETAINED_WINDOWS) {
          const oldest = windows.keys().next().value;
          if (oldest === undefined) break;
          windows.delete(oldest);
        }
      }
      return new Map(state.results);
    },
    /** 3D scenes build their own meshes and scenery and need only the window's tile values. */
    tiles: (request: SectorTileRequest): SectorTileResults => {
      const state = windows.get(request.window);
      const entry = state?.entries.get(request.sector);
      if (!state || !entry)
        throw new Error(`Sector ${request.sector} is not part of the requested window`);
      const tiles = state.tiles.get(request.sector);
      if (tiles)
        return { terrace: tiles.terrace.slice(), frozen: tiles.frozen.slice() };
      const prng = alea(request.sector + 1);
      const { grid } = prepareSourceGrid(state, entry.source, prng);
      // An unaligned sector needs the builder's local water field on a fresh grid.
      if (!state.request.lightLayout) buildSectorTerrainData(grid, prng, false);
      else for (const tile of grid) tile.frozen = false;
      return recordSectorTiles(grid);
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
  return (
    message: SectorWorkerRequest,
  ): { reply: SectorWorkerReply; transfer: ArrayBuffer[] } => {
    try {
      if (message.type === "globe") {
        const result = buildGlobeClimate(message.request.protectedSectors);
        return { reply: { id: message.id, result }, transfer: [result.buffer] };
      }
      if (message.type === "window") {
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
        return { reply: { id: message.id, result }, transfer: [] };
      }
      return {
        reply: { id: message.id, result: generation.tiles(message.request) },
        transfer: [],
      };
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

/** Records the tile values generation derives, in grid order, for `applySectorTiles`. */
export const recordSectorTiles = (grid: Grid<TerrainHex>): SectorTileResults => {
  const tiles: SectorTileResults = { terrace: [], frozen: [] };
  for (const tile of grid) {
    tiles.terrace.push(tile.terrace);
    tiles.frozen.push(tile.frozen);
  }
  return tiles;
};

/** Copies generated tile values onto a grid prepared from the same sources. */
export const applySectorTiles = (grid: Grid<TerrainHex>, tiles: SectorTileResults) => {
  let index = 0;
  for (const tile of grid) {
    tile.asset = tile.spec?.key;
    tile.terrace = tiles.terrace[index];
    tile.frozen = tiles.frozen[index];
    index++;
  }
};

const prepareSourceGrid = (
  state: GenerationWindow,
  source: SectorSource,
  prng = alea(source.sector + 1),
) =>
  prepareSectorGrid(
    state.request.logicalWidth,
    prng,
    source.globalTileType,
    source.structures,
    source.map,
    state.request.library.terrains,
    source.villageType,
    state.wallPlans.get(source.sector) ?? null,
  );

const createGenerationWindow = (
  request: WindowRequest,
  previous: GenerationWindow["fieldGrids"],
): GenerationWindow => {
  const entries = new Map(request.entries.map((entry) => [entry.source.sector, entry]));
  const placed = request.entries.map((entry) => ({ ...entry.source, ...entry }));
  const wallPlans = planVillageWallWindow(placed);
  const state: GenerationWindow = {
    request,
    entries,
    wallPlans,
    tiles: new Map(),
    results: new Map(),
    fieldGrids: new Map(),
  };
  // One terrain field spans the same aligned grid as travel, without changing its navigation.
  if (request.lightLayout) return state;
  const nav = request.nav ?? buildWindowNav(placed, 10);
  if (!nav) return state;
  const cells = new Map<TerrainHex, TerrainCell>();
  for (const entry of request.entries) {
    const { source } = entry;
    // Settlements stay level; wild sectors rise in steps around their shrines and paths.
    const settled = !!source.villageType;
    const relief = sectorRelief(source.sector, source.map.width, source.map.height);
    const retained = previous.get(source.sector);
    const grid =
      retained?.sourceKey === entry.sourceKey
        ? retained.grid
        : prepareSourceGrid(state, source).grid;
    state.fieldGrids.set(source.sector, { sourceKey: entry.sourceKey, grid });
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
    const grid = state.fieldGrids.get(sector)?.grid;
    if (!grid) continue;
    const local = sectorField(nav, field, entry, grid);
    if (!local) continue;
    applyTerrainField(grid, local, (tile) => hasWorldWaterDepth(tile.spec));
    // Grids are reused on crossings. Snapshot only the values the scene consumes.
    const tiles = recordSectorTiles(grid);
    state.tiles.set(sector, tiles);
    // Each integer terrace has two consecutive letters, one per ice state.
    let key = "";
    for (let i = 0; i < tiles.terrace.length; i++) {
      const level = (tiles.terrace[i] ?? 0) + MAX_SEABED_DEPTH;
      key += String.fromCharCode(65 + 2 * level + Number(tiles.frozen[i]));
    }
    state.results.set(sector, key);
  }
  return state;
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

/** Tile results of the current window and the one a stale request may still name. */
const RETAINED_WINDOWS = 2;

/** Everything a sector's generated content depends on besides its window neighbours. */
export type SectorSource = {
  sector: number;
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
};

/** A sector's place in the window; `sourceKey` changes whenever its source does. */
export type WindowSourceEntry = {
  dx: number;
  dy: number;
  sourceKey: string;
  source: SectorSource;
};

export type WindowRequest = {
  /** Identity of the window's sectors, offsets and sources; equal keys share one field. */
  key: string;
  logicalWidth: number;
  lightLayout: boolean;
  library: SectorLibrary;
  entries: WindowSourceEntry[];
  /** Navigation already built for these entries, shared when generation runs in process. */
  nav?: WindowNav | null;
};

/** The globe climate field (`globeClimate.ts`) for the map's protected land sectors. */
export type GlobeClimateRequest = { protectedSectors: number[] };

export type SectorTileRequest = {
  /** Key of the window request whose field the sector's terrain stands on. */
  window: string;
  sector: number;
};

/** Tile values generation derives, in grid order. */
export type SectorTileResults = {
  terrace: (number | undefined)[];
  frozen: (boolean | undefined)[];
};

/** A window request whose sources and library may be omitted when the worker holds them. */
export type WorkerWindowRequest = Omit<WindowRequest, "library" | "entries" | "nav"> & {
  library?: SectorLibrary;
  entries: (Omit<WindowSourceEntry, "source"> & {
    sector: number;
    source?: SectorSource;
  })[];
};

export type SectorWorkerRequest =
  | { id: number; type: "window"; request: WorkerWindowRequest }
  | { id: number; type: "tiles"; request: SectorTileRequest }
  | { id: number; type: "globe"; request: GlobeClimateRequest };

export type SectorWorkerReply =
  | {
      id: number;
      result: Map<number, string> | SectorTileResults | Uint8Array;
    }
  | { id: number; error: { message: string; stack?: string } };

type GenerationWindow = {
  request: WindowRequest;
  entries: Map<number, WindowSourceEntry>;
  wallPlans: ReturnType<typeof planVillageWallWindow>;
  tiles: Map<number, SectorTileResults>;
  results: Map<number, string>;
  fieldGrids: Map<number, { sourceKey: string; grid: Grid<TerrainHex> }>;
};
