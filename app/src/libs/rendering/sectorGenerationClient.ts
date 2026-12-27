import { Matrix4 } from "three";
import { buildGlobeClimate } from "@/libs/rendering/globeClimate";
import {
  createSectorGeneration,
  flatSectorTiles,
  type GeneratedSurface,
  type GeneratedWindow,
  type GlobeClimateRequest,
  type SectorWorkerReply,
  type SectorWorkerRequest,
  type TerrainMeshRequest,
  type TerrainWindowRequest,
} from "@/libs/rendering/sectorGeneration";
import { reportRendererFailure } from "@/libs/rendering/telemetry";
import {
  buildWorldTerrain,
  type TerrainBorder,
  type WorldTerrainData,
} from "@/libs/rendering/world3d/terrain";
import { planVillageWallWindow } from "@/libs/sector-map/village-walls";

/**
 * Generate travel sectors, battlefields and the globe climate in a worker shared by every
 * scene, so building the sectors a crossing brings into view leaves the main thread free to
 * keep presenting frames. Where no worker can run, including Bun's test runner, whose
 * TypeScript worker would load outside a suite's module mocks, it runs in process. Once the
 * worker fails, generation continues in process.
 */
export const createSectorGenerator = (
  transport: SectorWorkerTransport | null = sharedTransport(),
): SectorGenerator => {
  let local: ReturnType<typeof createSectorGeneration> | null = null;
  return {
    window: async (request, signal) => {
      if (request.lightLayout)
        return {
          wallPlans: planVillageWallWindow(
            request.entries.map(({ source, dx, dy }) => ({ ...source, dx, dy })),
          ),
          tiles: new Map(
            request.entries.map(({ source: { sector, map } }) => [
              sector,
              flatSectorTiles(map.width * map.height),
            ]),
          ),
        };
      if (transport?.isAvailable())
        try {
          return await transport.window(request);
        } catch (error) {
          if (!(error instanceof WorkerUnavailableError)) throw error;
        }
      signal?.throwIfAborted();
      local ??= createSectorGeneration();
      return local.window(request);
    },
    terrain: async (
      grid,
      roads,
      border,
      { scenery, cap, signal, yieldToFrame } = {},
    ) => {
      if (transport?.isAvailable()) {
        const tiles = grid.toArray();
        const first = tiles[0];
        if (first)
          try {
            const geometry = await transport.terrain({
              width: first.width,
              origin: first.origin,
              roads,
              border,
              cap,
              scenery,
              cells: tiles.map(
                ({
                  col,
                  row,
                  spec,
                  level,
                  terrace,
                  terraceRise,
                  frozen,
                  hasStructure,
                  battleBiome,
                  zone,
                  blocked,
                }) => ({
                  col,
                  row,
                  spec,
                  level,
                  terrace,
                  terraceRise,
                  frozen,
                  hasStructure,
                  battleBiome,
                  zone,
                  blocked,
                }),
              ),
            });
            // Structured cloning retains the doubles but strips Matrix4 methods.
            if (geometry.scenery)
              for (const group of geometry.scenery.groups.values())
                group.matrices = group.matrices.map((matrix) =>
                  new Matrix4().fromArray(matrix.elements),
                );
            return { ...geometry, tiles };
          } catch (error) {
            if (!(error instanceof WorkerUnavailableError)) throw error;
          }
      }
      // Only local meshes spend the scene's main-thread budget. A failed
      // worker can return every neighbour to the same turn of the event loop.
      signal?.throwIfAborted();
      if (yieldToFrame) {
        await yieldToFrame();
        signal?.throwIfAborted();
      }
      return buildWorldTerrain(grid, roads, border, cap);
    },
    globe: async (request) => {
      if (transport?.isAvailable())
        try {
          return await transport.globe(request);
        } catch (error) {
          if (!(error instanceof WorkerUnavailableError)) throw error;
        }
      return buildGlobeClimate(request.protectedSectors);
    },
  };
};

/**
 * Requests to a generation worker, sending only the sources and library it does not already
 * hold. The first failure terminates the worker, rejects every pending request as
 * unavailable and is reported once.
 */
export const createSectorWorkerTransport = (
  start: () => SectorWorkerLike,
  onFailure: (cause: unknown) => void,
) => {
  const pending = new Map<
    number,
    { resolve: (value: unknown) => void; reject: (error: unknown) => void }
  >();
  let worker: SectorWorkerLike | null = null;
  let isBroken = false;
  let nextId = 0;
  let sentLibrary: string | null = null;
  let sentSources = new Map<number, string>();

  const abandon = (cause: unknown) => {
    if (isBroken) return;
    isBroken = true;
    worker?.terminate();
    worker = null;
    onFailure(cause);
    for (const waiting of pending.values())
      waiting.reject(new WorkerUnavailableError("Sector generation worker stopped"));
    pending.clear();
  };

  const connect = () => {
    if (worker || isBroken) return worker;
    try {
      const started = start();
      started.onmessage = ({ data }) => {
        const waiting = pending.get(data.id);
        if (!waiting) return;
        pending.delete(data.id);
        if ("error" in data) {
          const error = new Error(data.error.message);
          if (data.error.stack) error.stack = data.error.stack;
          waiting.reject(error);
        } else waiting.resolve(data.result);
      };
      started.onerror = (event) => {
        event.preventDefault();
        abandon(new Error(event.message || "Sector generation worker failed"));
      };
      started.onmessageerror = () =>
        abandon(new Error("Sector generation worker sent an unreadable reply"));
      worker = started;
    } catch (error) {
      abandon(error);
    }
    return worker;
  };

  const post = <T>(message: WithoutId<SectorWorkerRequest>) => {
    const target = connect();
    if (!target)
      return Promise.reject<T>(
        new WorkerUnavailableError("Sector generation worker is unavailable"),
      );
    const id = ++nextId;
    return new Promise<T>((resolve, reject) => {
      pending.set(id, { resolve: resolve as (value: unknown) => void, reject });
      try {
        target.postMessage({ ...message, id });
      } catch (error) {
        abandon(error);
      }
    });
  };

  return {
    isAvailable: () => !isBroken,
    window: async (request: TerrainWindowRequest) => {
      const sendLibrary = sentLibrary !== request.library.version;
      const sources = new Map<number, string>();
      const entries = request.entries.map(({ source, dx, dy }) => {
        const { sector, sourceKey } = source;
        sources.set(sector, sourceKey);
        return sentSources.get(sector) === sourceKey
          ? { sector, dx, dy }
          : { sector, dx, dy, source };
      });
      sentLibrary = request.library.version;
      sentSources = sources;
      try {
        return await post<GeneratedWindow>({
          type: "window",
          request: {
            logicalWidth: request.logicalWidth,
            library: sendLibrary ? request.library : undefined,
            entries,
          },
        });
      } catch (error) {
        // The worker may hold only part of this request; send everything next time.
        sentLibrary = null;
        sentSources = new Map();
        throw error;
      }
    },
    terrain: (request: TerrainMeshRequest) =>
      post<GeneratedSurface>({ type: "terrain", request }),
    globe: (request: GlobeClimateRequest) =>
      post<Uint8Array>({ type: "globe", request }),
  };
};

/** Battlefields have no roads or neighbouring sectors to stitch into the mesh. */
export const generateFieldTerrain = (
  grid: Parameters<typeof buildWorldTerrain>[0],
  signal?: AbortSignal,
) =>
  createSectorGenerator().terrain(grid, new Set(), new Map(), {
    signal,
    yieldToFrame: () => new Promise<void>((resolve) => setTimeout(resolve, 0)),
  });

/** The standalone portal ships no Next.js worker chunk and uses the in-process generator. */
const sharedTransport = () => {
  if (shared !== undefined) return shared;
  shared =
    typeof window === "undefined" ||
    typeof Worker === "undefined" ||
    window.__SHURIKEN_SIEGE__ ||
    process.env.NODE_ENV === "test"
      ? null
      : createSectorWorkerTransport(
          () =>
            new Worker(new URL("./sectorGeneration.worker.ts", import.meta.url), {
              type: "module",
              name: "sector-generation",
            }),
          (cause) =>
            reportRendererFailure(cause, { surface: "travel", phase: "generation" }),
        );
  return shared;
};

let shared: SectorWorkerTransport | null | undefined;

/** Marks a request the worker never answered, which in-process generation then serves. */
class WorkerUnavailableError extends Error {}

export type WindowRequest = TerrainWindowRequest & { lightLayout: boolean };

export type SectorGenerator = {
  terrain: (
    grid: Parameters<typeof buildWorldTerrain>[0],
    roads: ReadonlySet<string>,
    border: TerrainBorder,
    options?: {
      scenery?: TerrainMeshRequest["scenery"];
      cap?: TerrainMeshRequest["cap"];
      signal?: AbortSignal;
      yieldToFrame?: () => Promise<void>;
    },
  ) => Promise<WorldTerrainData & Pick<GeneratedSurface, "scenery" | "roads">>;
  window: (request: WindowRequest, signal?: AbortSignal) => Promise<GeneratedWindow>;
  globe: (request: GlobeClimateRequest) => Promise<Uint8Array>;
};

export type SectorWorkerTransport = ReturnType<typeof createSectorWorkerTransport>;

/** The parts of a `Worker` generation uses. */
export type SectorWorkerLike = {
  postMessage: (message: SectorWorkerRequest) => void;
  terminate: () => void;
  onmessage: ((event: MessageEvent<SectorWorkerReply>) => void) | null;
  onerror: ((event: ErrorEvent) => void) | null;
  onmessageerror: ((event: MessageEvent) => void) | null;
};

type WithoutId<T> = T extends unknown ? Omit<T, "id"> : never;
