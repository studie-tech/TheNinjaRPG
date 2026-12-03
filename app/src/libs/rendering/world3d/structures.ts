import type { Grid } from "honeycomb-grid";
import { Group, Mesh } from "three";
import type { VillageStructure } from "@/drizzle/schema";
import type { TerrainHex } from "@/libs/hexgrid";
import { acquireModelMedia } from "@/libs/rendering/world3d/modelMedia";
import published from "@/libs/rendering/world3d/structures.json";
import { worldGroundHeight, worldGroundPoint } from "@/libs/rendering/world3d/terrain";
import { transformImageUrl } from "@/utils/image";

const byArtwork = new Map(
  Object.values(published.structures).map((entry) => [
    `${entry.route}:${transformImageUrl(entry.sourceImage)}`,
    entry.model,
  ]),
);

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
      structures.map(async (structure) => {
        const tile = grid.getHex({ col: structure.longitude, row: structure.latitude });
        const model = byArtwork.get(
          `${structure.route}:${transformImageUrl(structure.image).split(/[?#]/)[0]}`,
        );
        if (!tile || !model) return 1;
        const lease = acquireModelMedia(model);
        leases.push(lease);
        try {
          const source = await lease.resource;
          signal.throwIfAborted();
          const instance = source.scene.clone(true);
          const point = worldGroundPoint(tile, tile.width);
          instance.position.set(point.x, worldGroundHeight(tile), point.z);
          instance.userData.structureId = structure.id;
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
