import type { Grid } from "honeycomb-grid";
import {
  Group,
  LinearSRGBColorSpace,
  type Material,
  Mesh,
  MeshStandardMaterial,
  type Texture,
} from "three";
import type { VillageStructure } from "@/drizzle/schema";
import type { TerrainHex } from "@/libs/hexgrid";
import { acquireModelMedia } from "@/libs/rendering/world3d/modelMedia";
import { acquireModelTexture } from "@/libs/rendering/world3d/modelTextures";
import {
  worldStructureLayout,
  worldStructureMatrix,
} from "@/libs/rendering/world3d/structureLayout";

/** Load models and regional palettes in parallel; instances share geometry and own their material/sampler copies. */
export const createWorldStructures = async (
  structures: readonly VillageStructure[],
  grid: Grid<TerrainHex>,
  signal: AbortSignal,
) => {
  signal.throwIfAborted();
  const container = new Group();
  const leases: ReturnType<typeof acquireModelMedia>[] = [];
  const palettes: ReturnType<typeof acquireModelTexture>[] = [];
  const materials = new Set<Material>();
  const textures = new Set<Texture>();
  let disposed = false;
  const dispose = () => {
    if (disposed) return;
    disposed = true;
    container.removeFromParent();
    container.clear();
    for (const material of materials) material.dispose();
    for (const texture of textures) texture.dispose();
    for (const lease of leases) lease.release();
    for (const palette of palettes) palette.release();
    signal.removeEventListener("abort", dispose);
  };
  signal.addEventListener("abort", dispose, { once: true });
  try {
    const missing = await Promise.all(
      worldStructureLayout(structures, grid).map(async (site) => {
        const definition = site.definition;
        if (!definition) return 1;
        try {
          const palette = definition.palette && acquireModelTexture(definition.palette);
          if (palette) palettes.push(palette);
          const lease = acquireModelMedia(definition.model);
          leases.push(lease);
          const [source, colours] = await Promise.all([
            lease.resource,
            palette?.resource,
          ]);
          signal.throwIfAborted();
          const instance = new Group();
          instance.add(source.scene.clone(true));
          instance.applyMatrix4(worldStructureMatrix(site.point, definition.entrance));
          instance.userData.structureId = site.structureIds[0];
          instance.userData.structureIds = site.structureIds;
          const copies = new Map<Material, Material>();
          const recolour = (material: Material) => {
            const existing = copies.get(material);
            if (existing) return existing;
            if (
              !colours ||
              !(material instanceof MeshStandardMaterial) ||
              !material.map
            )
              throw new Error("World model does not expose a palette texture");
            const copy = material.clone();
            const texture = material.map.clone();
            texture.source = colours.source;
            // These bytes already contain linear vertex colours; sRGB decoding would darken them.
            texture.colorSpace = LinearSRGBColorSpace;
            texture.needsUpdate = true;
            copy.map = texture;
            copy.needsUpdate = true;
            copies.set(material, copy);
            materials.add(copy);
            textures.add(texture);
            return copy;
          };
          instance.traverse((object) => {
            if (!(object instanceof Mesh)) return;
            if (colours)
              object.material = Array.isArray(object.material)
                ? object.material.map(recolour)
                : recolour(object.material);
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
