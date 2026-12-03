import type { Grid } from "honeycomb-grid";
import { Group, Mesh } from "three";
import type { VillageStructure } from "@/drizzle/schema";
import type { TerrainHex } from "@/libs/hexgrid";
import { acquireModelMedia } from "@/libs/rendering/world3d/modelMedia";
import {
  worldStructureLayout,
  worldStructureMatrix,
} from "@/libs/rendering/world3d/structureLayout";

/** Load authored structure identities in parallel and place cloned models on their physical foundations. */
export const createWorldStructures = async (
  structures: readonly VillageStructure[],
  grid: Grid<TerrainHex>,
  signal: AbortSignal,
) => {
  signal.throwIfAborted();
  const container = new Group();
  const leases: ReturnType<typeof acquireModelMedia>[] = [];
  let disposed = false;
  const dispose = () => {
    if (disposed) return;
    disposed = true;
    container.removeFromParent();
    container.clear();
    for (const lease of leases) lease.release();
    signal.removeEventListener("abort", dispose);
  };
  signal.addEventListener("abort", dispose, { once: true });
  try {
    const missing = await Promise.all(
      worldStructureLayout(structures, grid).map(async (site) => {
        const definition = site.definition;
        if (!definition) return 1;
        const lease = acquireModelMedia(definition.model);
        leases.push(lease);
        try {
          const source = await lease.resource;
          signal.throwIfAborted();
          const instance = new Group();
          instance.add(source.scene.clone(true));
          instance.applyMatrix4(worldStructureMatrix(site.point, definition.entrance));
          instance.userData.structureId = site.structureIds[0];
          instance.userData.structureIds = site.structureIds;
          instance.traverse((object) => {
            if (!(object instanceof Mesh)) return;
            object.castShadow = true;
            object.receiveShadow = true;
          });
          container.add(instance);
          return 0;
        } catch (error) {
          if (signal.aborted) throw error;
          return 1;
        }
      }),
    );
    return {
      container,
      dispose,
      missingAssets: missing.reduce<number>((total, count) => total + count, 0),
    };
  } catch (error) {
    dispose();
    throw error;
  }
};
