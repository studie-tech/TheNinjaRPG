import type { Grid } from "honeycomb-grid";
import { type Camera, Group } from "three";
import type { TerrainHex } from "@/libs/hexgrid";
import { instanceWorldModel } from "@/libs/rendering/world3d/modelInstances";
import { acquireModelMedia } from "@/libs/rendering/world3d/modelMedia";
import {
  type WallModelKind,
  worldWallLayout,
  worldWallMatrix,
} from "@/libs/rendering/world3d/wallLayout";
import published from "@/libs/rendering/world3d/walls.json";
import type { VillageWallPlan } from "@/libs/sector-map/village-walls";

/** Load only occupied kit roles and instance their physical panels, supports and open gates. */
export const createWorldVillageWalls = async (
  grid: Grid<TerrainHex>,
  plan: VillageWallPlan | null,
  signal: AbortSignal,
) => {
  signal.throwIfAborted();
  const container = new Group();
  const leases: ReturnType<typeof acquireModelMedia>[] = [];
  const instances: ReturnType<typeof instanceWorldModel>[] = [];
  let disposed = false;
  const dispose = () => {
    if (disposed) return;
    disposed = true;
    container.removeFromParent();
    for (const batch of instances) batch.dispose();
    for (const lease of leases) lease.release();
    signal.removeEventListener("abort", dispose);
  };
  const layout = plan ? worldWallLayout(grid, plan, published.maxTowers) : null;
  signal.addEventListener("abort", dispose, { once: true });
  try {
    const missing = await Promise.all(
      (Object.keys(published.models) as WallModelKind[]).map(async (kind) => {
        const placements = layout?.[kind];
        if (!placements?.length) return 0;
        const definition = published.models[kind];
        const lease = acquireModelMedia(definition.model);
        leases.push(lease);
        try {
          const model = await lease.resource;
          signal.throwIfAborted();
          const batch = instanceWorldModel(
            model.scene,
            placements.map((placement) => worldWallMatrix(placement, definition.span)),
            12,
            undefined,
            true,
          );
          instances.push(batch);
          container.add(batch.container);
          return 0;
        } catch (error) {
          if (signal.aborted) throw error;
          return 1;
        }
      }),
    );
    return {
      container,
      updateCulling: (camera: Camera, shadow: Camera) => {
        for (const batch of instances) batch.updateCulling(camera, shadow);
      },
      dispose,
      missingAssets: missing.reduce<number>((total, count) => total + count, 0),
    };
  } catch (error) {
    dispose();
    throw error;
  }
};
