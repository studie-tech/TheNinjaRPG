import type { Raycaster } from "three";
import { Group, InstancedMesh, Matrix4, Quaternion, Vector3 } from "three";
import { FARM_GROWTH_STAGES } from "@/drizzle/constants";
import { FARM_SOIL_HEIGHT, farmPlotPosition } from "@/libs/rendering/scenes/farmLayout";
import { createWorldModelInstances } from "@/libs/rendering/world3d/modelInstances";
import {
  acquireModelMedia,
  batchModelUpdates,
  type ModelMediaReference,
} from "@/libs/rendering/world3d/modelMedia";
import { configurePropSurface } from "@/libs/rendering/world3d/propSurface";
import type { FarmPlotState } from "@/validators/farming";

/** Stable seed identities select authored growth-stage assemblies independently of inventory icon changes. */
export type FarmCropReferences = {
  seeds: Record<string, string>;
  models: Record<string, ModelMediaReference>;
};

/** Lease only planted species and share stage geometry between plots; late loads cannot resurrect harvested plants. */
export const createFarmCrops = (
  references: FarmCropReferences,
  options: {
    signal: AbortSignal;
    invalidate: () => void;
    onError: (error: unknown) => void;
  },
) => {
  options.signal.throwIfAborted();
  const container = new Group(),
    entries = new Map<string, Entry>(),
    matrix = new Matrix4(),
    q = new Quaternion(),
    position = new Vector3(),
    scale = new Vector3(1, 1, 1),
    up = new Vector3(0, 1, 0);
  let disposed = false,
    retry: ReturnType<typeof setTimeout> | undefined;
  const release = (entry: Entry) => {
    if (entry.released) return;
    entry.released = true;
    entry.lease.release(options.signal);
    for (const stage of entry.stages) stage.pool.dispose();
    entry.stages.length = 0;
  };
  const invalidate = batchModelUpdates(() => {
    if (!disposed) options.invalidate();
  }, options.onError);
  const scheduleRetry = () => {
    if (retry !== undefined) clearTimeout(retry);
    const next = Math.min(
      ...[...entries.values()].flatMap((entry) =>
        entry.retryAt ? [entry.retryAt] : [],
      ),
    );
    retry = Number.isFinite(next)
      ? setTimeout(
          () => {
            retry = undefined;
            if (!disposed) options.invalidate();
          },
          Math.max(1, next - Date.now()),
        )
      : undefined;
  };
  const dispose = () => {
    if (disposed) return;
    disposed = true;
    if (retry !== undefined) clearTimeout(retry);
    for (const entry of entries.values()) release(entry);
    entries.clear();
    container.removeFromParent();
    options.signal.removeEventListener("abort", dispose);
  };
  options.signal.addEventListener("abort", dispose, { once: true });
  const identity = (plot: FarmPlotState) =>
    plot.seedItemId ? references.seeds[plot.seedItemId] : undefined;
  return {
    container,
    dispose,
    /** Readiness belongs to each plot: absent or failed artwork never hides its soil or controls. */
    status: (plot: FarmPlotState): "empty" | "loading" | "ready" | "unavailable" => {
      if (!plot.seedItemId) return "empty";
      const id = identity(plot),
        entry = id ? entries.get(id) : undefined;
      if (!id || !references.models[id] || entry?.retryAt) return "unavailable";
      return entry && entry.stages.length === FARM_GROWTH_STAGES ? "ready" : "loading";
    },
    sync: (plots: readonly FarmPlotState[]) => {
      if (disposed) return;
      const wanted = new Set(
        plots.flatMap((plot) => {
          const id = identity(plot);
          return id ? [id] : [];
        }),
      );
      for (const [id, entry] of entries)
        if (!wanted.has(id)) {
          release(entry);
          entries.delete(id);
        }
      for (const id of wanted) {
        const existing = entries.get(id),
          reference = references.models[id];
        if (
          !reference ||
          (existing && (!existing.retryAt || Date.now() < existing.retryAt))
        )
          continue;
        if (existing) {
          release(existing);
          entries.delete(id);
        }
        const entry: Entry = {
          lease: acquireModelMedia(reference),
          stages: [],
          released: false,
        };
        entries.set(id, entry);
        void entry.lease.resource
          .then((source) => {
            if (disposed || entry.released || entries.get(id) !== entry) return;
            for (let stage = 1; stage <= FARM_GROWTH_STAGES; stage++) {
              const model = source.scene.getObjectByName(`${id}-stage-${stage}`);
              if (!model) throw new Error("Crop growth stage is unavailable");
              const pool = createWorldModelInstances(model, 4, undefined, (material) =>
                  configurePropSurface(material, "organic"),
                ),
                slots: number[] = [];
              pool.container.traverse((part) => {
                if (part instanceof InstancedMesh) {
                  part.castShadow = true;
                  part.userData.farmSlots = slots;
                }
              });
              entry.stages.push({ pool, slots });
              container.add(pool.container);
            }
            invalidate();
          })
          .catch((error: unknown) => {
            if (disposed || entry.released || entries.get(id) !== entry) return;
            release(entry);
            entry.retryAt = Date.now() + 30_000;
            options.onError(error);
            scheduleRetry();
            invalidate();
          });
      }
      scheduleRetry();
    },
    render: (plots: readonly FarmPlotState[], total: number) => {
      if (disposed) return;
      for (const entry of entries.values())
        for (const stage of entry.stages) {
          stage.slots.length = 0;
          stage.pool.begin(total);
          stage.pool.container.traverse((part) => {
            if (part instanceof InstancedMesh) {
              part.castShadow = true;
              part.userData.farmSlots = stage.slots;
            }
          });
        }
      for (const plot of plots) {
        const id = identity(plot),
          entry = id ? entries.get(id) : undefined;
        if (!entry || entry.released || entry.retryAt) continue;
        const stage =
          entry.stages[Math.max(1, Math.min(FARM_GROWTH_STAGES, plot.growthStage)) - 1];
        if (!stage) continue;
        const at = farmPlotPosition(plot.slotIndex, total);
        position.set(at.x, FARM_SOIL_HEIGHT, at.y);
        q.setFromAxisAngle(up, ((plot.slotIndex % 4) * Math.PI) / 2);
        stage.pool.add(matrix.compose(position, q, scale));
        stage.slots.push(plot.slotIndex);
      }
      for (const entry of entries.values())
        for (const stage of entry.stages) stage.pool.commit();
    },
    /** Hitting a tall plant selects its own bed even when its canopy projects over a neighbouring plot. */
    hit: (ray: Raycaster): number | undefined => {
      for (const hit of ray.intersectObject(container, true)) {
        if (!(hit.object instanceof InstancedMesh) || hit.instanceId === undefined)
          continue;
        const slots = hit.object.userData.farmSlots as number[] | undefined,
          slot = slots?.[hit.instanceId];
        if (slot !== undefined) return slot;
      }
      return undefined;
    },
  };
};

type Entry = {
  lease: ReturnType<typeof acquireModelMedia>;
  stages: { pool: ReturnType<typeof createWorldModelInstances>; slots: number[] }[];
  released: boolean;
  retryAt?: number;
};
