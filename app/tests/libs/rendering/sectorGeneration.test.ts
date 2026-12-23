import { describe, expect, it, vi } from "bun:test";
import alea from "alea";
import {
  applySectorTiles,
  createSectorGeneration,
  createSectorWorkerHandler,
  recordSectorTiles,
  type SectorWorkerReply,
  type SectorWorkerRequest,
  type WindowRequest,
} from "@/libs/rendering/sectorGeneration";
import {
  createSectorGenerator,
  createSectorWorkerTransport,
  type SectorWorkerLike,
} from "@/libs/rendering/sectorGenerationClient";
import { prepareSectorGrid } from "@/libs/sector-map/sector-grid";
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
const source = (sector: number) => ({
  sector,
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
  key: JSON.stringify([sectors, revision]),
  logicalWidth: 1024,
  lightLayout: false,
  library,
  entries: sectors.map((sector, index) => ({
    dx: index - 1,
    dy: 0,
    sourceKey: `${sector}:${revision}`,
    source: source(sector),
  })),
});

const tileRequest = (window: WindowRequest, sector: number) => ({
  window: window.key,
  sector,
});

const preparedGrid = (window: WindowRequest) => {
  const { source } = window.entries[1]!;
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
      queueMicrotask(() => {
        if (options.fails) {
          worker.onerror?.({ message: "boom", preventDefault: () => {} } as ErrorEvent);
          return;
        }
        const { reply, transfer } = handle(copy);
        worker.onmessage?.({
          data: structuredClone(reply, { transfer }),
        } as MessageEvent<SectorWorkerReply>);
      });
    },
  };
  return { worker, posted };
};

describe("sector generation", () => {
  it("records tile values a grid prepared elsewhere takes on", () => {
    const generation = createSectorGeneration();
    const window = windowRequest([10, 11, 12]);
    window.entries[1]!.source.map.tiles[0]!.walkCost = 4;
    generation.window(window);
    const tiles = generation.tiles(tileRequest(window, 11));
    const grid = preparedGrid(window);
    expect(recordSectorTiles(grid)).not.toEqual(tiles);
    applySectorTiles(grid, tiles);
    expect(recordSectorTiles(grid)).toEqual(tiles);
    // The coast's seabed comes from the window's field, which the caller never builds.
    expect(grid.getHex({ col: 11, row: 6 })!.terrace).toBeLessThan(0);
    expect(grid.getHex({ col: 2, row: 6 })!.asset).toBe("ground");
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
      const revision = generation.window(before).get(11);
      const tiles = generation.tiles(tileRequest(before, 11));
      expect(revision).toBeDefined();
      const crossed = generation.window(after).get(11);
      expect(generation.tiles(tileRequest(after, 11))).toEqual(tiles);
      expect(crossed).toBe(revision);
    });

  it("changes the revision when the coast thaws at the same depth", () => {
    const generation = createSectorGeneration();
    const ice = windowRequest([10, 11, 12]);
    const thaw = windowRequest([10, 11, 14]);
    ice.entries[2]!.source.map = sectorMap(12, 12, () => ({ terrain: "ice" }), {
      sector: 12,
    });
    const revision = generation.window(ice).get(11);
    const before = generation.tiles(tileRequest(ice, 11));
    expect(generation.window(thaw).get(11)).not.toBe(revision);
    const after = generation.tiles(tileRequest(thaw, 11));
    expect(after.terrace).toEqual(before.terrace);
    expect(before.frozen).toContain(true);
    expect(after.frozen).not.toContain(true);
  });

  it("keeps in-process tile results independent of the retained window", () => {
    const generation = createSectorGeneration();
    const window = windowRequest([10, 11, 12]);
    generation.window(window);
    const request = tileRequest(window, 11);
    const tiles = generation.tiles(request);
    const original = structuredClone(tiles);
    tiles.terrace[0] = 100;
    tiles.frozen[0] = true;
    expect(generation.tiles(request)).toEqual(original);
  });

  it("names a request's window and refuses sectors outside it", () => {
    const generation = createSectorGeneration();
    const window = windowRequest([10, 11, 12]);
    expect(() => generation.tiles(tileRequest(window, 11))).toThrow();
    generation.window(window);
    expect(() => generation.tiles(tileRequest(window, 13))).toThrow();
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
    expect(generation.window(window).has(11)).toBe(false);
    const tiles = generation.tiles(tileRequest(window, 11));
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
  it("sends only terrain tile values for the 3D scene, including on return crossings", async () => {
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
    const read = (window: WindowRequest) =>
      generator.tiles({ window: window.key, sector: 11 });
    const revision = (await generator.window(first)).get(11);
    const original = await read(first);
    expect(Object.keys(original).sort()).toEqual(["frozen", "terrace"]);
    expect(posted.at(-1)).toEqual({
      id: expect.any(Number),
      type: "tiles",
      request: { window: first.key, sector: 11 },
    });
    const shore = 6 * 12 + 11;
    expect(original.terrace[shore]).toBe(-1);
    expect(original.frozen[shore]).toBe(true);
    // Dropping the eastern ice shelf deepens and thaws the retained sector's water.
    expect((await generator.window(crossed)).get(11)).not.toEqual(revision);
    const changed = await read(crossed);
    expect(changed.frozen).not.toContain(true);
    expect(changed.terrace[shore]).toBe(-4);
    expect(await read(first)).toEqual(original);
  });

  it("matches the light layout without a shared terrain field", async () => {
    const generator = createSectorGenerator(null);
    const window = { ...windowRequest([10, 11, 12]), lightLayout: true };
    await generator.window(window);
    const tiles = await generator.tiles({ window: window.key, sector: 11 });
    const grid = preparedGrid(window);
    applySectorTiles(grid, tiles);
    expect(grid.toArray().map((tile) => tile.asset)).toEqual(
      window.entries[1]!.source.map.tiles.map((tile) => tile.terrain),
    );
    expect(tiles.frozen).toEqual(Array(12 * 12).fill(false));
    expect(tiles.terrace).toEqual(Array(12 * 12).fill(undefined));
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
    expect(await generator.tiles(tileRequest(first, 11))).toEqual(
      local.tiles(tileRequest(first, 11)),
    );
    // A crossing brings one sector into the window; the rest are already held.
    const crossed = windowRequest([11, 12, 13]);
    expect(await generator.window(crossed)).toEqual(local.window(crossed));
    expect(await generator.tiles(tileRequest(crossed, 13))).toEqual(
      local.tiles(tileRequest(crossed, 13)),
    );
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
    // Changed sources are sent again.
    await generator.window(windowRequest([11, 12, 13], 1));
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
    await generator.window(window);
    await expect(generator.tiles(tileRequest(window, 99))).rejects.toThrow(
      "not part of the requested window",
    );
    expect(transport.isAvailable()).toBe(true);
    expect(onFailure).not.toHaveBeenCalled();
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
    expect(await generator.tiles(tileRequest(window, 12))).toEqual(
      local.tiles(tileRequest(window, 12)),
    );
    expect(onFailure).toHaveBeenCalledTimes(1);
    expect(worker.terminate).toHaveBeenCalledTimes(1);
    expect(start).toHaveBeenCalledTimes(1);
  });

  it("builds the window's field in process when the worker stops after building it", async () => {
    const { worker } = workerFixture();
    const transport = createSectorWorkerTransport(() => worker, vi.fn());
    const generator = createSectorGenerator(transport);
    const window = windowRequest([10, 11, 12]);
    await generator.window(window);
    worker.onerror?.({ message: "lost", preventDefault: () => {} } as ErrorEvent);
    const local = createSectorGeneration();
    local.window(window);
    expect(await generator.tiles(tileRequest(window, 11))).toEqual(
      local.tiles(tileRequest(window, 11)),
    );
  });
});
