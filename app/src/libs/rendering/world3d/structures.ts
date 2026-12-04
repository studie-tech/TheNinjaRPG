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
import { configureWorldCloudMaterials } from "@/libs/rendering/world3d/cloudShadows";
import { acquireModelMedia } from "@/libs/rendering/world3d/modelMedia";
import { acquireModelTexture } from "@/libs/rendering/world3d/modelTextures";
import {
  worldStructureLayout,
  worldStructureMatrix,
} from "@/libs/rendering/world3d/structureLayout";

/** Load shared buildings, regional palettes and fitted details in parallel without duplicating base geometry. */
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
  const lighting: (() => void)[] = [];
  let disposed = false;
  const dispose = () => {
    if (disposed) return;
    disposed = true;
    for (const release of lighting) release();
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
          const overlays = (definition.overlays ?? []).map(acquireModelMedia);
          leases.push(lease, ...overlays);
          const [source, colours, details] = await Promise.all([
            lease.resource,
            // The model's default colours remain usable when a regional palette is unavailable.
            palette?.resource.catch(() => undefined),
            Promise.allSettled(overlays.map((overlay) => overlay.resource)),
          ]);
          signal.throwIfAborted();
          const instance = new Group();
          instance.applyMatrix4(worldStructureMatrix(site.point, definition.entrance));
          instance.userData.structureId = site.structureIds[0];
          instance.userData.structureIds = site.structureIds;
          const copies = new Map<Material, Material>();
          const recolour = (material: Material) => {
            const existing = copies.get(material);
            if (existing) return existing;
            if (!(material instanceof MeshStandardMaterial) || !material.map)
              throw new Error("World model does not expose a palette texture");
            const copy = material.clone();
            const texture = material.map.clone();
            texture.source = colours?.source ?? material.map.source;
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
          const available = details.flatMap((detail) =>
            detail.status === "fulfilled" ? [detail.value] : [],
          );
          for (const [index, model] of [source, ...available].entries()) {
            const object = model.scene.clone(true);
            object.traverse((child) => {
              if (!(child instanceof Mesh)) return;
              // Snow and other fitted details retain their own materials, independent of regional dyes.
              if (index === 0 && palette)
                child.material = Array.isArray(child.material)
                  ? child.material.map(recolour)
                  : recolour(child.material);
              child.castShadow = true;
              child.receiveShadow = true;
            });
            instance.add(object);
          }
          container.add(instance);
          return details.length - available.length + (palette && !colours ? 1 : 0);
        } catch (error) {
          if (signal.aborted) throw error;
          return 1;
        }
      }),
    );
    lighting.push(configureWorldCloudMaterials(container));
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
