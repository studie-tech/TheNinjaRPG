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
  objectFootprints,
  sectorRelief,
  type TerrainCell,
  type TerrainField,
  waterSampleKey,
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
      return state.results;
    },
    /** 3D scenes build their own meshes and scenery and need only the window's tile values. */
    tiles: (request: SectorTileRequest): SectorTileResults => {
      const state = windows.get(request.window);
      const entry = state?.entries.get(request.sector);
      if (!state || !entry)
        throw new Error(`Sector ${request.sector} is not part of the requested window`);
      const grid =
        state.fieldGrids.get(request.sector)?.grid ??
        prepareSourceGrid(state, entry.source).grid;
      const field = sectorField(state, entry, grid);
      if (!field && !state.request.lightLayout) {
        // An unaligned sector needs the builder's local water field on a fresh grid.
        const prng = alea(request.sector + 1);
        const local = prepareSourceGrid(state, entry.source, prng).grid;
        buildSectorTerrainData(local, prng, false);
        return recordSectorTiles(local);
      }
      // Grids can be shared across windows. Recompute all window-dependent values
      // before snapshotting them into independent arrays, even on a return crossing.
      if (field)
        applyTerrainField(grid, field, (tile) => hasWorldWaterDepth(tile.spec));
      for (const tile of grid) {
        tile.asset = tile.spec?.key;
        if (!field) tile.frozen = false;
      }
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
  const tiles: SectorTileResults = { asset: [], cost: [], terrace: [], frozen: [] };
  for (const tile of grid) {
    tiles.asset.push(tile.asset);
    tiles.cost.push(tile.cost);
    tiles.terrace.push(tile.terrace);
    tiles.frozen.push(tile.frozen);
  }
  return tiles;
};

/** Copies generated tile values onto a grid prepared from the same sources. */
export const applySectorTiles = (grid: Grid<TerrainHex>, tiles: SectorTileResults) => {
  let index = 0;
  for (const tile of grid) {
    tile.asset = tiles.asset[index];
    tile.cost = tiles.cost[index] ?? tile.cost;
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
    nav: null,
    field: null,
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
  Object.assign(state, { nav, field });
  for (const entry of request.entries) {
    const origin = nav.toUnified(entry.dx, entry.dy, 0, 0);
    if (origin)
      state.results.set(
        entry.source.sector,
        terrainResultKey(nav.pathFinder.grid, cells, field, origin, entry.source.map),
      );
  }
  return state;
};

/** The window's terrain field seen from one sector, whose local points map onto the window grid. */
const sectorField = (
  state: GenerationWindow,
  entry: WindowSourceEntry,
  grid: Grid<TerrainHex>,
): TerrainField | undefined => {
  const { nav, field } = state;
  const { dx, dy } = entry;
  const unifiedOrigin = nav?.toUnified(dx, dy, 0, 0),
    localOrigin = grid.getHex({ col: 0, row: 0 });
  if (!nav || !field || !unifiedOrigin || !localOrigin) return undefined;
  const toWindow = (point: { x: number; y: number }) => ({
    x:
      unifiedOrigin.x +
      ((point.x - localOrigin.x) * unifiedOrigin.width) / localOrigin.width,
    y:
      unifiedOrigin.y +
      ((point.y - localOrigin.y) * unifiedOrigin.height) / localOrigin.height,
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

/**
 * What the terrain field gives one sector: its tiles' terraces, its water's ice and shore
 * samples, and the terraces just across its borders that its edge walls drop to. Window
 * changes that leave these alone keep the sector's terrain and artwork.
 */
const terrainResultKey = (
  grid: Grid<TerrainHex>,
  cells: ReadonlyMap<TerrainHex, TerrainCell>,
  field: TerrainField,
  origin: TerrainHex,
  map: Pick<NormalizedSectorMap, "width" | "height">,
): TerrainResultKey => {
  let inside = "",
    edge = "";
  for (let row = origin.row - 1; row <= origin.row + map.height; row++) {
    for (let col = origin.col - 1; col <= origin.col + map.width; col++) {
      const isInside =
        col >= origin.col &&
        col < origin.col + map.width &&
        row >= origin.row &&
        row < origin.row + map.height;
      const tile = grid.getHex({ col, row });
      const cell = tile && cells.get(tile);
      let part = " ";
      if (tile && cell) {
        part = String.fromCharCode(76 + field.level(tile));
        if (isInside && cell.isWater)
          for (const corner of tile.corners)
            part += waterSampleKey(field.sample(corner));
      }
      if (isInside) inside += part;
      else edge += part;
    }
    inside += "/";
  }
  return { inside, edge };
};

/** Fields of the current window and the one a stale request may still name. */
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

export type TerrainResultKey = { inside: string; edge: string };

/** Tile values generation derives, in grid order. */
export type SectorTileResults = {
  asset: (string | undefined)[];
  cost: number[];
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
      result: Map<number, TerrainResultKey> | SectorTileResults | Uint8Array;
    }
  | { id: number; error: { message: string; stack?: string } };

type GenerationWindow = {
  request: WindowRequest;
  entries: Map<number, WindowSourceEntry>;
  wallPlans: ReturnType<typeof planVillageWallWindow>;
  nav: WindowNav | null;
  field: TerrainField | null;
  results: Map<number, TerrainResultKey>;
  fieldGrids: Map<number, { sourceKey: string; grid: Grid<TerrainHex> }>;
};
