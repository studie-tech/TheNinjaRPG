import {
  Box3,
  type BufferGeometry,
  Group,
  LinearSRGBColorSpace,
  type Material,
  Matrix4,
  Mesh,
  MeshStandardMaterial,
  type Texture,
  Vector3,
} from "three";
import { createCameraSightLine } from "@/libs/rendering/world3d/cameraSightLine";
import { configureWorldCloudMaterials } from "@/libs/rendering/world3d/cloudShadows";
import { WORLD_MODEL_SHADOW_LAYER } from "@/libs/rendering/world3d/modelInstances";
import { acquireModelMedia } from "@/libs/rendering/world3d/modelMedia";
import { acquireModelTexture } from "@/libs/rendering/world3d/modelTextures";
import {
  type StructureSite,
  worldStructureMatrix,
} from "@/libs/rendering/world3d/structureLayout";
import { configureStructureSurface } from "@/libs/rendering/world3d/structureSurface";
import {
  configureWindowGrid,
  createWindowGeometry,
  windowMaterial,
} from "@/libs/rendering/world3d/structureWindows";
import { clipFooting, type Footing } from "@/libs/sector-map/footing";

/** Load shared buildings, regional palettes and fitted details in parallel without duplicating base geometry. */
export const createWorldStructures = async (
  sites: readonly StructureSite[],
  signal: AbortSignal,
) => {
  signal.throwIfAborted();
  const container = new Group();
  const details: ((density: (point: Vector3) => number) => void)[] = [];
  const foundations: { instance: Group; bounds: Box3; cutaway: boolean }[] = [];
  const leases: ReturnType<typeof acquireModelMedia>[] = [];
  const palettes: ReturnType<typeof acquireModelTexture>[] = [];
  const windows = new Map<BufferGeometry, BufferGeometry>();
  const materials = new Set<Material>();
  const textures = new Set<Texture>();
  const windowLight = { value: 0 };
  const lighting: (() => void)[] = [];
  let disposed = false;
  const dispose = () => {
    if (disposed) return;
    disposed = true;
    for (const release of lighting) release();
    container.removeFromParent();
    container.clear();
    for (const geometry of windows.values()) geometry.dispose();
    for (const material of materials) material.dispose();
    for (const texture of textures) texture.dispose();
    for (const lease of leases) lease.release();
    for (const palette of palettes) palette.release();
    signal.removeEventListener("abort", dispose);
  };
  signal.addEventListener("abort", dispose, { once: true });
  try {
    const missing = await Promise.all(
      sites.map(async (site) => {
        const definition = site.definition;
        if (!definition) return 1;
        try {
          const palette = definition.palette && acquireModelTexture(definition.palette);
          if (palette) palettes.push(palette);
          const lease = acquireModelMedia(definition.model);
          const overlays = (definition.overlays ?? []).map(acquireModelMedia);
          leases.push(lease, ...overlays);
          const [source, colours, overlaysLoaded] = await Promise.all([
            lease.resource,
            // The model's default colours remain usable when a regional palette is unavailable.
            palette?.resource.catch(() => undefined),
            Promise.allSettled(overlays.map((overlay) => overlay.resource)),
          ]);
          signal.throwIfAborted();
          const instance = new Group();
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
          const distant = source.scenes?.find((scene) => scene.name === "Distant");
          const distantParts: Mesh[] = [];
          distant?.traverse((node) => {
            if (node instanceof Mesh) distantParts.push(node);
          });
          const surfaces: Mesh[] = [];
          const available = overlaysLoaded.flatMap((detail) =>
            detail.status === "fulfilled" ? [detail.value] : [],
          );
          for (const [index, model] of [source, ...available].entries()) {
            const object = model.scene.clone(true);
            object.traverse((child) => {
              if (!(child instanceof Mesh)) return;
              if (index === 0 && distant) surfaces.push(child);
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
          // Preserve the published road footprint and scale about the doorstep.
          const bounds = new Box3().setFromObject(instance);
          const distantWindows = { value: false };
          // Work in building coordinates before the site rotates or scales the walls.
          for (const mesh of surfaces) {
            if (Array.isArray(mesh.material) || mesh.material.name !== windowMaterial)
              continue;
            const glass = mesh.geometry;
            let grid = windows.get(glass);
            if (!grid) {
              grid = createWindowGeometry(glass, mesh.matrixWorld);
              windows.set(glass, grid);
            }
            mesh.geometry = grid;
          }
          const rise = bounds.max.y - definition.entrance.y;
          const storeyScale = rise > 0 ? Math.min(1.37, Math.max(1.12, 6.6 / rise)) : 1;
          const height = (bounds.max.y - bounds.min.y) * storeyScale;
          bounds.expandByScalar(0.35);
          instance.applyMatrix4(
            worldStructureMatrix(site.point, definition.entrance, site.yaw)
              .multiply(new Matrix4().makeTranslation(0, definition.entrance.y, 0))
              .multiply(new Matrix4().makeScale(1, storeyScale, 1))
              .multiply(new Matrix4().makeTranslation(0, -definition.entrance.y, 0)),
          );
          // Both scenes share vertex attributes, transforms and palette slots.
          // Only the triangle indices change. Doors and collision keep full bounds.
          if (surfaces.length && surfaces.length === distantParts.length) {
            const pairs = surfaces.flatMap((mesh, i) => {
              const near = mesh.geometry;
              const far = distantParts[i]?.geometry;
              if (
                !far ||
                far === near ||
                far.attributes.position !== near.attributes.position
              )
                return [];
              return [{ mesh, near, far }];
            });
            const centre = bounds.getCenter(new Vector3());
            const world = new Vector3();
            let detailed = true;
            details.push((density) => {
              const pixels =
                height * density(world.copy(centre).applyMatrix4(instance.matrixWorld));
              const next = !Number.isFinite(pixels) || pixels >= (detailed ? 208 : 248);
              if (detailed === next) return;
              detailed = next;
              distantWindows.value = !detailed && pairs.length > 0;
              for (const { mesh, near, far } of pairs)
                mesh.geometry = detailed ? near : far;
            });
          }
          lighting.push(
            configureWorldCloudMaterials(instance, (material) => {
              configureStructureSurface(material, site.point.y, windowLight);
              if (distant && material.name === windowMaterial)
                configureWindowGrid(material, distantWindows);
            }),
          );
          foundations.push({ instance, bounds, cutaway: false });
          container.add(instance);
          return (
            overlaysLoaded.length - available.length + (palette && !colours ? 1 : 0)
          );
        } catch (error) {
          if (signal.aborted) throw error;
          return 1;
        }
      }),
    );
    const local = new Vector3();
    const sight = createCameraSightLine();
    const clearance = (point: Footing) => {
      for (const { instance, bounds } of foundations) {
        instance.worldToLocal(local.set(point.x, 0, point.z));
        const { x, z } = local;
        if (
          x <= bounds.min.x + 0.0001 ||
          x >= bounds.max.x - 0.0001 ||
          z <= bounds.min.z + 0.0001 ||
          z >= bounds.max.z - 0.0001
        )
          continue;
        const dx =
          x - bounds.min.x < bounds.max.x - x ? bounds.min.x - x : bounds.max.x - x;
        const dz =
          z - bounds.min.z < bounds.max.z - z ? bounds.min.z - z : bounds.max.z - z;
        if (Math.abs(dx) < Math.abs(dz)) local.x += dx;
        else local.z += dz;
        const moved = instance.localToWorld(local);
        return { x: moved.x - point.x, z: moved.z - point.z };
      }
    };

    return {
      container,
      updateDetail: (
        pixelsPerMetre: (point: Vector3) => number,
        interiorLight = 0,
        eye?: Vector3,
        target?: Vector3,
      ) => {
        for (const site of foundations) {
          const hidden =
            !!eye &&
            !!target &&
            sight
              .set(eye, target, site.instance.matrixWorld)
              .crosses(site.bounds, site.cutaway, 0.18);
          if (hidden === site.cutaway) continue;
          site.cutaway = hidden;
          // All fitted parts leave colour and picking together. Physical
          // foundations and sun shadows are independent of the viewing angle.
          site.instance.traverse((part) => {
            if (part instanceof Mesh)
              part.layers.set(hidden ? WORLD_MODEL_SHADOW_LAYER : 0);
          });
        }
        windowLight.value = interiorLight;
        for (const update of details) update(pixelsPerMetre);
      },
      /** On tile-only arrivals, stand clear of the closest side of a rotated foundation. */
      standingOffset: (point: Footing) =>
        clipFooting(clearance(point) ?? { x: 0, z: 0 }),
      blocksStep: (from: Footing, to: Footing) => {
        const into = clearance(to);
        if (!into) return false;
        // A saved cell can be entirely under a roof. Always allow a way back outside.
        const out = clearance(from);
        return !out || Math.hypot(into.x, into.z) > Math.hypot(out.x, out.z) + 0.0001;
      },
      dispose,
      missingAssets: missing.reduce<number>((total, count) => total + count, 0),
    };
  } catch (error) {
    dispose();
    throw error;
  }
};
