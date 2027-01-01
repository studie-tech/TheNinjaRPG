import type { Grid } from "honeycomb-grid";
import { type Camera, type Frustum, Group } from "three";
import type { TerrainHex } from "@/libs/hexgrid";
import {
  createInstanceView,
  instanceWorldModel,
} from "@/libs/rendering/world3d/modelInstances";
import { acquireModelMedia } from "@/libs/rendering/world3d/modelMedia";
import { finishPropBatch } from "@/libs/rendering/world3d/propSurface";
import {
  createWallDetail,
  wallDetailRadius,
} from "@/libs/rendering/world3d/wallDetail";
import {
  type WallModelKind,
  wallObstacles,
  worldWallLayout,
  worldWallMatrix,
} from "@/libs/rendering/world3d/wallLayout";
import published from "@/libs/rendering/world3d/walls.json";
import { isWinterLandscape } from "@/libs/rendering/world3d/winterLandscape";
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
  const instanceView = createInstanceView();
  const instances: ReturnType<typeof instanceWorldModel>[] = [];
  const details: NonNullable<ReturnType<typeof createWallDetail>>[] = [];
  let disposed = false;
  const dispose = () => {
    if (disposed) return;
    disposed = true;
    container.removeFromParent();
    for (const batch of instances) batch.dispose();
    for (const detail of details) detail.dispose();
    for (const lease of leases) lease.release(signal);
    signal.removeEventListener("abort", dispose);
  };
  const layout = plan ? worldWallLayout(grid, plan, published.maxTowers) : null;
  const winter = !!layout && isWinterLandscape(grid);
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
          const detail = createWallDetail(kind, model.scene, batch.container, winter);
          if (detail) details.push(detail);
          else finishPropBatch(batch.container);
          return 0;
        } catch (error) {
          if (signal.aborted) throw error;
          return 1;
        }
      }),
    );
    return {
      container,
      panels: layout?.panel,
      obstacle: layout ? wallObstacles(layout) : undefined,
      updateCulling: (camera: Camera, shadow: Camera, casters?: Frustum) => {
        if (!instances.length) return;
        instanceView.update(camera, shadow, container.matrixWorld);
        const near = wallDetailRadius(camera, true);
        for (const batch of instances)
          batch.updateCulling(
            camera,
            shadow,
            undefined,
            undefined,
            casters,
            near,
            instanceView,
          );
        for (const detail of details) detail.update(camera);
      },
      dispose,
      missingAssets: missing.reduce<number>((total, count) => total + count, 0),
    };
  } catch (error) {
    dispose();
    throw error;
  }
};
