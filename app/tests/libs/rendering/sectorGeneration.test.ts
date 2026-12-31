import { describe, expect, it, vi } from "bun:test";
import alea from "alea";
import type { ReturnedBattle } from "@/libs/combat/types";
import {
  applySectorTiles,
  createSectorGeneration,
  createSectorWorkerHandler,
  type GeneratedWindow,
  type SectorWorkerReply,
  type SectorWorkerRequest,
} from "@/libs/rendering/sectorGeneration";
import {
  createSectorGenerator,
  createSectorWorkerTransport,
  generateFieldTerrain,
  type SectorWorkerLike,
  type WindowRequest,
} from "@/libs/rendering/sectorGenerationClient";
import { sectorSpriteDescriptions } from "@/libs/rendering/sectorSprites";
import { getVillageRoadLayout } from "@/libs/rendering/villageLandscape";
import { prepareWorldCombatTerrain } from "@/libs/rendering/world3d/combatTerrain";
import { buildWorldRoadBuffers } from "@/libs/rendering/world3d/roadLayout";
import published from "@/libs/rendering/world3d/scenery.json";
import { worldSceneryLayout } from "@/libs/rendering/world3d/sceneryLayout";
import { planWorldSettlement } from "@/libs/rendering/world3d/structureLayout";
import kit from "@/libs/rendering/world3d/structures.json";
import {
  buildWorldTerrain,
  worldTerrainBorder,
} from "@/libs/rendering/world3d/terrain";
import { prepareWorldTowerDefenseTerrain } from "@/libs/rendering/world3d/towerDefenseTerrain";
import { prepareSectorGrid } from "@/libs/sector-map/sector-grid";
import { createGenericStructure } from "@/libs/sector-map/structures";
import { BUILTIN_TERRAINS_BY_KEY } from "@/libs/sector-map/terrains";
import { sectorMap } from "../../setup/sectorMap";

const library: WindowRequest["library"] = {
  version: "library-1",
  terrains: new Map([
    ["ocean", BUILTIN_TERRAINS_BY_KEY.get("ocean")!],
    ["ice", BUILTIN_TERRAINS_BY_KEY.get("ice")!],
  ]),
};

/** A wild sector; odd sectors have a coast whose seabed the window's field shapes. */
const source = (sector: number, revision: number) => ({
  sector,
  sourceKey: `${sector}:${revision}`,
  map: sectorMap(
    12,
    12,
    (x) =>
      sector % 2 && x >= 7 ? { terrain: "ocean", battleBiome: "ocean" as const } : {},
    { sector },
  ),
  structures: [],
  villageType: null,
  globalTileType: 1,
  locations: [],
});

/** A row of sectors centred on the second; source keys change with `revision`. */
const windowRequest = (sectors: number[], revision = 0): WindowRequest => ({
  logicalWidth: 1024,
  lightLayout: false,
  library,
  entries: sectors.map((sector, index) => ({
    dx: index - 1,
    dy: 0,
    source: source(sector, revision),
  })),
});

const preparedGrid = (window: WindowRequest) => {
  const { source } = window.entries.find((entry) => entry.source.sector === 11)!;
  return prepareSectorGrid(
    window.logicalWidth,
    alea(source.sector + 1),
    source.globalTileType,
    source.structures,
    source.map,
    window.library.terrains,
    source.villageType,
  ).grid;
};

const decoded = (window: WindowRequest, { tiles: results }: GeneratedWindow) => {
  const grid = preparedGrid(window);
  applySectorTiles(grid, results.get(11)!);
  const tiles = grid.toArray();
  return {
    terrace: tiles.map((tile) => tile.terrace),
    frozen: tiles.map((tile) => tile.frozen),
  };
};

/** Runs the worker's handler behind real structured cloning, as a page's worker would. */
const workerFixture = (options: { fails?: boolean } = {}) => {
  const handle = createSectorWorkerHandler();
  const posted: SectorWorkerRequest[] = [];
  const worker: SectorWorkerLike = {
    onmessage: null,
    onerror: null,
    onmessageerror: null,
    terminate: vi.fn(),
    postMessage: (message) => {
      const copy = structuredClone(message);
      posted.push(copy);
      queueMicrotask(async () => {
        if (options.fails) {
          worker.onerror?.({ message: "boom", preventDefault: () => {} } as ErrorEvent);
          return;
        }
        const { reply, transfer } = await handle(copy);
        worker.onmessage?.({
          data: structuredClone(reply, { transfer }),
        } as MessageEvent<SectorWorkerReply>);
      });
    },
  };
  return { worker, posted };
};

describe("sector generation", () => {
  it("preserves battlefield geometry and tile identity across the worker boundary", async () => {
    const { worker, posted } = workerFixture();
    const generator = createSectorGenerator(
      createSectorWorkerTransport(() => worker, vi.fn()),
    );
    const battle = {
      id: "battle",
      width: 12,
      height: 10,
      background: "snow",
    } as ReturnedBattle;
    const combat = prepareWorldCombatTerrain(battle, alea("arena"), false, true);
    const arena = prepareWorldTowerDefenseTerrain("native");
    for (const grid of [combat.surface, arena.grid]) {
      const actual = await generator.terrain(grid, new Set(), new Map());
      expect(actual).toEqual(buildWorldTerrain(grid));
      expect(actual.tiles[0]).toBe(grid.toArray()[0]);
    }
    expect(posted.map((request) => request.type)).toEqual(["terrain", "terrain"]);
  });

  it("transfers the same coast, border and foundation geometry while retaining picking identity", async () => {
    const { worker, posted } = workerFixture();
    const generator = createSectorGenerator(
      createSectorWorkerTransport(() => worker, vi.fn()),
    );
    const window = windowRequest([10, 11, 12]);
    const grid = preparedGrid(window);
    applySectorTiles(grid, (await generator.window(window)).tiles.get(11)!);
    const tile = grid.getHex({ col: 1, row: 2 })!;
    tile.hasStructure = true;
    tile.terrace = 2;
    const roads = new Set(["1,2"]);
    const ground = { grid, roads, winter: false };
    const { border } = worldTerrainBorder(ground, 12, 12, () => ground);
    expect(border.size).toBeGreaterThan(0);
    const actual = await generator.terrain(grid, roads, border);
    expect(posted.at(-1)?.type).toBe("terrain");
    expect(actual).toEqual(buildWorldTerrain(grid, roads, border));
    expect(actual.tiles.find((t) => t.col === 1 && t.row === 2)).toBe(tile);
    const cap = { sector: 11, direction: 1, width: 12, height: 12 };
    const polar = await generator.terrain(grid, roads, new Map(), { cap });
    expect(polar).toEqual(buildWorldTerrain(grid, roads, new Map(), cap));
    expect(polar.tiles).toHaveLength(grid.size);
  });

  it("keeps every scenery transform and ignores a replaced worker source", async () => {
    const { worker } = workerFixture();
    const generator = createSectorGenerator(
      createSectorWorkerTransport(() => worker, vi.fn()),
    );
    const window = windowRequest([10, 11, 12]);
    const entry = window.entries[1]!.source;
    const decorations = new Map();
    window.library = { ...library, decorations };
    const grid = preparedGrid(window);
    applySectorTiles(grid, (await generator.window(window)).tiles.get(11)!);
    const roads = new Set(["1,2", "1,3"]);
    const request = { sector: 11, key: entry.sourceKey, sites: [] };
    const layout = getVillageRoadLayout(grid, roads);
    const descriptions = sectorSpriteDescriptions({
      grid,
      roads,
      map: entry.map,
      decorations,
      structures: [],
      wall: null,
      lightLayout: false,
    });
    const direct = worldSceneryLayout(descriptions, grid, published, {
      sector: 11,
      sites: [],
      roads: layout,
      walls: new Set(),
      anchors: entry.map.anchors,
    });
    expect(direct.groups.size).toBeGreaterThan(0);
    const surface = await generator.terrain(grid, roads, new Map(), {
      scenery: request,
    });
    expect(surface.scenery).toEqual(direct);
    expect(surface.roads).toEqual(await buildWorldRoadBuffers(grid, roads, 11));
    for (const group of surface.scenery!.groups.values())
      expect(group.matrices[0]!.clone().elements).toEqual(group.matrices[0]!.elements);
    await generator.window(windowRequest([10, 11, 12], 1));
    expect(
      (await generator.terrain(grid, roads, new Map(), { scenery: request })).scenery,
    ).toBeUndefined();
  });

  it("orients village entrances and routes streets on the same field as the live grid", async () => {
    const { worker } = workerFixture();
    const generator = createSectorGenerator(
      createSectorWorkerTransport(() => worker, vi.fn()),
    );
    const window = windowRequest([10, 11, 12]);
    const village = window.entries[1]!.source;
    village.villageType = "Village";
    const academy = kit.structures["akikaze/academy"];
    village.structures = [2, 8].map((longitude) =>
      createGenericStructure({
        name: "Academy",
        image: academy.sourceImage,
        route: academy.route,
        longitude,
        latitude: 5,
      }),
    );
    const result = await generator.window(window);
    const grid = preparedGrid(window);
    applySectorTiles(grid, result.tiles.get(11)!);
    const plan = result.settlements?.get(11);
    expect(plan?.sites).toHaveLength(2);
    expect(plan?.roads.size).toBeGreaterThan(0);
    expect(plan).toEqual(
      planWorldSettlement(
        grid,
        village.structures,
        village.map,
        result.wallPlans.get(11) ?? null,
      ),
    );
    const crossed = windowRequest([11, 12, 13]);
    crossed.entries[0]!.source = village;
    expect((await generator.window(crossed)).settlements?.get(11)).toEqual(
      createSectorGeneration().window(crossed).settlements?.get(11),
    );
  });

  it("records tile values a grid prepared elsewhere takes on", () => {
    const generation = createSectorGeneration();
    const window = windowRequest([10, 11, 12]);
    window.entries[1]!.source.map.tiles[0]!.walkCost = 4;
    const tiles = generation.window(window).tiles.get(11)!;
    const grid = preparedGrid(window);
    expect(tiles).toHaveLength(grid.size);
    applySectorTiles(grid, tiles);
    // The coast's seabed comes from the window's field, which the caller never builds.
    expect(grid.getHex({ col: 11, row: 6 })!.terrace).toBeLessThan(0);
    expect(grid.getHex({ col: 2, row: 6 })!.spec?.key).toBe("ground");
    expect(grid.getHex({ col: 0, row: 0 })!.cost).toBe(5);
  });

  for (const terrain of ["ground", "ocean", "coast"] as const)
    it(`keeps an unchanged ${terrain} sector's revision across a crossing`, () => {
      const generation = createSectorGeneration();
      const before = windowRequest([10, 11, 12]);
      const after = windowRequest([11, 12, 13]);
      for (const { source } of [...before.entries, ...after.entries]) {
        if (terrain === "coast") source.villageType = "Village";
        source.map = sectorMap(
          26,
          26,
          (x) => {
            if (terrain !== "coast") return { terrain, battleBiome: terrain };
            return source.sector === 11 && x === 0
              ? { terrain: "ocean", battleBiome: "ocean" }
              : {};
          },
          { sector: source.sector },
        );
      }
      const original = generation.window(before);
      const crossed = generation.window(after);
      expect(crossed.tiles.get(11)).toBe(original.tiles.get(11));
      expect(decoded(after, crossed)).toEqual(decoded(before, original));
    });

  it("changes the revision when the coast thaws at the same depth", () => {
    const generation = createSectorGeneration();
    const ice = windowRequest([10, 11, 12]);
    const thaw = windowRequest([10, 11, 14]);
    ice.entries[2]!.source.map = sectorMap(12, 12, () => ({ terrain: "ice" }), {
      sector: 12,
    });
    const frozen = generation.window(ice);
    const thawed = generation.window(thaw);
    expect(thawed.tiles.get(11)).not.toBe(frozen.tiles.get(11));
    const before = decoded(ice, frozen);
    const after = decoded(thaw, thawed);
    expect(after.terrace).toEqual(before.terrace);
    expect(before.frozen).toContain(true);
    expect(after.frozen).not.toContain(true);
  });

  it("keeps in-process tile results independent of the retained window", () => {
    const generation = createSectorGeneration();
    const window = windowRequest([10, 11, 12]);
    const results = generation.window(window);
    expect(results.tiles.has(13)).toBe(false);
    const original = decoded(window, results);
    results.tiles.clear();
    expect(decoded(window, generation.window(window))).toEqual(original);
  });

  it("leaves a retained dry sector without terraces outside the aligned window", () => {
    const generation = createSectorGeneration();
    const aligned = windowRequest([10, 11, 12]);
    aligned.entries[1]!.source.map = sectorMap(12, 12);
    const original = decoded(aligned, generation.window(aligned));
    expect(original.terrace).not.toContain(undefined);
    const outside = windowRequest([11, 12, 13]);
    outside.entries[0]!.source.map = aligned.entries[1]!.source.map;
    outside.entries[0]!.dx = -2;
    const tiles = decoded(outside, generation.window(outside));
    expect(tiles.terrace).toEqual(Array(12 * 12).fill(undefined));
    expect(tiles.frozen).toEqual(Array(12 * 12).fill(false));
  });

  it("keeps local seabed and ice for a sector outside the aligned window", () => {
    const generation = createSectorGeneration();
    const window = windowRequest([10, 11, 12]);
    const entry = window.entries[1]!;
    entry.dx = 2;
    entry.source.map = sectorMap(
      12,
      12,
      (x) => ({
        terrain: x === 11 ? "ice" : x >= 7 ? "ocean" : "ground",
      }),
      { sector: 11 },
    );
    const tiles = decoded(window, generation.window(window));
    const coast = 6 * 12 + 7;
    expect(tiles.terrace.slice(coast, coast + 5)).toEqual([-1, -2, -2, -1, 0]);
    expect(tiles.frozen.slice(coast, coast + 5)).toEqual([
      false,
      false,
      true,
      true,
      false,
    ]);
  });
});

describe("sector generation worker", () => {
  it("returns all tile values in one request per window, including return crossings", async () => {
    const { worker, posted } = workerFixture();
    const generator = createSectorGenerator(
      createSectorWorkerTransport(() => worker, vi.fn()),
    );
    const first = windowRequest([10, 11, 12]);
    first.entries[2]!.source.map = sectorMap(
      12,
      12,
      () => ({ terrain: "ice", battleBiome: "ice" }),
      { sector: 12 },
    );
    const crossed = windowRequest([8, 10, 11]);
    const original = decoded(first, await generator.window(first));
    const shore = 6 * 12 + 11;
    expect(original.terrace[shore]).toBe(-1);
    expect(original.frozen[shore]).toBe(true);
    // Dropping the eastern ice shelf deepens and thaws the retained sector's water.
    const changed = decoded(crossed, await generator.window(crossed));
    expect(changed.frozen).not.toContain(true);
    expect(changed.terrace[shore]).toBe(-4);
    expect(decoded(first, await generator.window(first))).toEqual(original);
    expect(posted.map((message) => message.type)).toEqual([
      "window",
      "window",
      "window",
    ]);
  });

  it("returns flat tiles for the light layout without starting the worker", async () => {
    const { worker, posted } = workerFixture();
    const start = vi.fn(() => worker);
    const generator = createSectorGenerator(
      createSectorWorkerTransport(start, vi.fn()),
    );
    const window = { ...windowRequest([10, 11, 12]), lightLayout: true };
    const { tiles: results } = await generator.window(window);
    expect(start).not.toHaveBeenCalled();
    expect(posted).toHaveLength(0);
    for (const { source } of window.entries)
      expect(results.get(source.sector)).toHaveLength(source.map.tiles.length);
    const grid = preparedGrid(window);
    applySectorTiles(grid, results.get(11)!);
    expect(grid.toArray().map((tile) => tile.spec?.key)).toEqual(
      window.entries[1]!.source.map.tiles.map((tile) => tile.terrain),
    );
    for (const tile of grid) {
      expect(tile.frozen).toBe(false);
      expect(tile.terrace).toBeUndefined();
    }
  });

  it("matches in-process results while sending each source only once", async () => {
    const { worker, posted } = workerFixture();
    const start = vi.fn(() => worker);
    const generator = createSectorGenerator(
      createSectorWorkerTransport(start, vi.fn()),
    );
    const local = createSectorGeneration();
    const first = windowRequest([10, 11, 12]);
    expect(await generator.window(first)).toEqual(local.window(first));
    // A crossing brings one sector into the window; the rest are already held.
    const crossed = windowRequest([11, 12, 13]);
    expect(await generator.window(crossed)).toEqual(local.window(crossed));
    const sent = posted.flatMap((message) =>
      message.type === "window"
        ? [
            {
              library: !!message.request.library,
              sources: message.request.entries
                .filter((entry) => entry.source)
                .map((entry) => entry.sector),
            },
          ]
        : [],
    );
    expect(sent).toEqual([
      { library: true, sources: [10, 11, 12] },
      { library: false, sources: [13] },
    ]);
    expect(await generator.window(crossed)).toEqual(local.window(crossed));
    const repeat = posted.at(-1);
    expect(repeat?.type === "window" && repeat.request).toStrictEqual({
      logicalWidth: crossed.logicalWidth,
      library: undefined,
      entries: [
        { sector: 11, dx: -1, dy: 0 },
        { sector: 12, dx: 0, dy: 0 },
        { sector: 13, dx: 1, dy: 0 },
      ],
    });
    // A changed source invalidates the field even with the same sectors and offsets.
    const revised = windowRequest([11, 12, 13], 1);
    revised.entries[0]!.source.map = sectorMap(12, 12, () => ({}), { sector: 11 });
    const updated = await generator.window(revised);
    expect(updated.tiles.get(11)).not.toBe(local.window(crossed).tiles.get(11));
    expect(updated).toEqual(createSectorGeneration().window(revised));
    expect(posted.at(-1)).toMatchObject({ type: "window" });
    const last = posted.at(-1);
    expect(
      last?.type === "window" && last.request.entries.filter((entry) => entry.source),
    ).toHaveLength(3);
    expect(start).toHaveBeenCalledTimes(1);
  });

  it("passes generation errors on and keeps the worker", async () => {
    const { worker } = workerFixture();
    const onFailure = vi.fn();
    const transport = createSectorWorkerTransport(() => worker, onFailure);
    const generator = createSectorGenerator(transport);
    const window = windowRequest([10, 11, 12]);
    const post = worker.postMessage;
    worker.postMessage = (message) => {
      if (message.type === "window") message.request.entries[0]!.source = undefined;
      post(message);
    };
    await expect(generator.window(window)).rejects.toThrow(
      "Sector 10 source was never sent",
    );
    worker.postMessage = post;
    expect(await generator.window(window)).toEqual(
      createSectorGeneration().window(window),
    );
    expect(transport.isAvailable()).toBe(true);
    expect(onFailure).not.toHaveBeenCalled();
  });

  it("releases every pending request when posting throws and budgets the local mesh", async () => {
    const { worker } = workerFixture();
    const onFailure = vi.fn();
    const transport = createSectorWorkerTransport(() => worker, onFailure);
    const generator = createSectorGenerator(transport);
    const window = windowRequest([10, 11, 12]);
    const grid = preparedGrid(window);
    const failure = new DOMException("Cannot clone", "DataCloneError");
    worker.postMessage = (message) => {
      if (message.type === "terrain") throw failure;
    };
    const pending = generator.window(window);
    const yieldToFrame = vi.fn(async () => {});
    const mesh = generator.terrain(grid, new Set(), new Map(), { yieldToFrame });
    expect(await pending).toEqual(createSectorGeneration().window(window));
    expect(await mesh).toEqual(buildWorldTerrain(grid));
    expect(yieldToFrame).toHaveBeenCalledTimes(1);
    expect(transport.isAvailable()).toBe(false);
    expect(worker.terminate).toHaveBeenCalledTimes(1);
    expect(onFailure).toHaveBeenCalledTimes(1);
    expect(onFailure).toHaveBeenCalledWith(failure);
  });

  it("posts meshes together and skips cancelled work when the worker fails", async () => {
    const { worker, posted } = workerFixture({ fails: true });
    const generator = createSectorGenerator(
      createSectorWorkerTransport(() => worker, vi.fn()),
    );
    const owner = new AbortController();
    const grid = preparedGrid(windowRequest([10, 11, 12]));
    const yieldToFrame = vi.fn(async () => {});
    const current = generator.terrain(grid, new Set(), new Map(), { yieldToFrame });
    const obsolete = generator.terrain(grid, new Set(), new Map(), {
      signal: owner.signal,
      yieldToFrame,
    });
    expect(posted).toHaveLength(2);
    expect(yieldToFrame).not.toHaveBeenCalled();
    owner.abort();
    await expect(obsolete).rejects.toBe(owner.signal.reason);
    expect(await current).toEqual(buildWorldTerrain(grid));
    expect(yieldToFrame).toHaveBeenCalledTimes(1);
  });

  it("skips a local field cancelled before its turn to build", async () => {
    const owner = new AbortController();
    const grid = preparedGrid(windowRequest([10, 11, 12]));
    const tiles = vi.spyOn(grid, "toArray");
    const mesh = generateFieldTerrain(grid, owner.signal);
    owner.abort();
    await expect(mesh).rejects.toBe(owner.signal.reason);
    expect(tiles).not.toHaveBeenCalled();
    tiles.mockRestore();
  });

  it("generates in process once the worker fails, reporting the failure once", async () => {
    const { worker } = workerFixture({ fails: true });
    const onFailure = vi.fn();
    const start = vi.fn(() => worker);
    const generator = createSectorGenerator(
      createSectorWorkerTransport(start, onFailure),
    );
    const local = createSectorGeneration();
    const window = windowRequest([10, 11, 12]);
    expect(await generator.window(window)).toEqual(local.window(window));
    const crossed = windowRequest([11, 12, 13]);
    expect(await generator.window(crossed)).toEqual(local.window(crossed));
    expect(onFailure).toHaveBeenCalledTimes(1);
    expect(worker.terminate).toHaveBeenCalledTimes(1);
    expect(start).toHaveBeenCalledTimes(1);
  });

  it("keeps delivered tiles usable if the worker stops before a crossing", async () => {
    const { worker } = workerFixture();
    const transport = createSectorWorkerTransport(() => worker, vi.fn());
    const generator = createSectorGenerator(transport);
    const window = windowRequest([10, 11, 12]);
    const results = await generator.window(window);
    worker.onerror?.({ message: "lost", preventDefault: () => {} } as ErrorEvent);
    const local = createSectorGeneration();
    expect(decoded(window, results)).toEqual(decoded(window, local.window(window)));
    const crossed = windowRequest([11, 12, 13]);
    expect(await generator.window(crossed)).toEqual(local.window(crossed));
  });
});
