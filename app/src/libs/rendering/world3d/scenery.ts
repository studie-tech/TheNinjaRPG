import type { Grid } from "honeycomb-grid";
import type { Camera } from "three";
import { Group, Vector3 } from "three";
import type { TerrainHex } from "@/libs/hexgrid";
import type { WorldSpriteDescription } from "@/libs/rendering/sectorSprites";
import { instanceWorldModel } from "@/libs/rendering/world3d/modelInstances";
import { acquireModelMedia } from "@/libs/rendering/world3d/modelMedia";
import published from "@/libs/rendering/world3d/scenery.json";
import {
  isWorldTree,
  worldSceneryLayout,
} from "@/libs/rendering/world3d/sceneryLayout";
import type { SectorDressing } from "@/libs/rendering/world3d/sectorDressing";
import { createTreeTrunks } from "@/libs/rendering/world3d/treeTrunks";

/** Instance only scenery used by the sector; immutable geometry/materials remain with their bounded media leases. */
export const createWorldScenery = async (
  descriptions: readonly WorldSpriteDescription[],
  grid: Grid<TerrainHex>,
  signal: AbortSignal,
  /** Compact battlefields can share one batch; travel retains cells for independent distance culling. */
  cellSize = 16,
  compact = false,
  dressing?: SectorDressing,
  sectorPosition?: Vector3,
) => {
  signal.throwIfAborted();
  const container = new Group();
  const trunks = createTreeTrunks(sectorPosition ?? container.position);
  const lanterns: Vector3[] = [];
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
  signal.addEventListener("abort", dispose, { once: true });
  try {
    const layout = worldSceneryLayout(descriptions, grid, published, dressing);
    const missing = await Promise.all(
      [...layout.groups].map(async ([id, { definition, matrices, locationId }]) => {
        const lease = acquireModelMedia(definition.media);
        leases.push(lease);
        try {
          const source = await lease.resource;
          signal.throwIfAborted();
          const batch = instanceWorldModel(
            source.scene,
            matrices,
            cellSize,
            definition.wind,
            compact,
            !locationId && definition.displayHeight < 2.1,
          );
          if (sectorPosition && !locationId && isWorldTree(id))
            trunks.add(matrices, definition.displayHeight);
          if (id === "camp.lantern-post")
            for (const matrix of matrices)
              lanterns.push(new Vector3(0, 1.61, 0).applyMatrix4(matrix));
          if (locationId) batch.container.userData.locationId = locationId;
          instances.push(batch);
          container.add(batch.container);
          return 0;
        } catch (error) {
          if (signal.aborted) throw error;
          return matrices.length;
        }
      }),
    );
    return {
      container,
      lanterns,
      trunks,
      dispose,
      /** Prepare separate colour and shadow instance buffers before either pass uploads them. */
      updateCulling: (camera: Camera, shadowCamera: Camera, coverRange?: number) => {
        for (const batch of instances)
          batch.updateCulling(camera, shadowCamera, coverRange);
      },
      missingAssets:
        layout.missingAssets + missing.reduce((sum, value) => sum + value, 0),
    };
  } catch (error) {
    dispose();
    throw error;
  }
};
