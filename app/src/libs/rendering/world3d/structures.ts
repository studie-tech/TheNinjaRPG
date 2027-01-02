import alea from "alea";
import type { Grid } from "honeycomb-grid";
import {
  Box3,
  type BufferGeometry,
  type Camera,
  Frustum,
  Group,
  LinearSRGBColorSpace,
  type Material,
  MathUtils,
  Matrix4,
  Mesh,
  MeshStandardMaterial,
  Raycaster,
  type Texture,
  Vector3,
} from "three";
import type { TerrainHex } from "@/libs/hexgrid";
import { createCameraSightLine } from "@/libs/rendering/world3d/cameraSightLine";
import { configureWorldCloudMaterials } from "@/libs/rendering/world3d/cloudShadows";
import type { FoundationShade } from "@/libs/rendering/world3d/foundationShade";
import { WORLD_MODEL_SHADOW_LAYER } from "@/libs/rendering/world3d/modelInstances";
import { acquireModelMedia } from "@/libs/rendering/world3d/modelMedia";
import { acquireModelTexture } from "@/libs/rendering/world3d/modelTextures";
import {
  createStreetFittings,
  readStoneStairs,
} from "@/libs/rendering/world3d/streetFittings";
import {
  createStructureBatches,
  snowMaterial,
} from "@/libs/rendering/world3d/structureBatch";
import { createStructureShell } from "@/libs/rendering/world3d/structureDetail";
import {
  STRUCTURE_CLEARANCE,
  type StructureSite,
  worldStructureMatrix,
} from "@/libs/rendering/world3d/structureLayout";
import {
  configureStructureSurface,
  type StructurePigments,
} from "@/libs/rendering/world3d/structureSurface";
import {
  configureWindowGrid,
  createWindowGeometry,
  type WindowLight,
  windowMaterial,
} from "@/libs/rendering/world3d/structureWindows";
import { crossesBox, stepRise } from "@/libs/rendering/world3d/travelJump";
import {
  fitVillageRoof,
  horizonIslets,
  villageArchitecture,
} from "@/libs/rendering/world3d/villageArchitecture";
import { landscapeClimate } from "@/libs/rendering/world3d/winterLandscape";
import { clipFooting, type Footing } from "@/libs/sector-map/footing";
import type { WorldDetails } from "@/libs/visualEffects";

/** Match sparse scenery to the available pixels while keeping window frames legible on short displays. */
export const structureProjectionHeight = (
  scenery: WorldDetails["scenery"],
  viewportHeight: number,
  pixelHeight: number,
) => {
  if (scenery === "sparse")
    return Math.max(600, Math.min(viewportHeight, pixelHeight)) * 0.67;
  return Math.max(600, viewportHeight) * (scenery === "dense" ? 1.24 : 1);
};

// Only the active view controls the shared meshes and batch buffers. Each
// camera keeps its own visibility and detail thresholds across frames.
const structureView = (detailed: boolean) => ({
  detailed,
  street: false,
  pixels: Infinity,
  offscreen: false,
  batchedPanes: false,
  fittings: true,
});

const insideFootprint = (box: Box3, point: Footing) =>
  point.x >= box.min.x &&
  point.x <= box.max.x &&
  point.z >= box.min.z &&
  point.z <= box.max.z;

/** Load shared buildings, regional palettes and fitted details in parallel without duplicating base geometry. */
export const createWorldStructures = async (
  sites: readonly StructureSite[],
  signal: AbortSignal,
  grid?: Grid<TerrainHex>,
  shade?: FoundationShade,
  sector = 0,
  yieldToFrame?: () => Promise<void>,
) => {
  signal.throwIfAborted();
  const container = new Group();
  const climate = grid ? landscapeClimate(grid) : "temperate";
  const winter = climate === "winter";
  const pigments = districtPigments(grid, climate, sector);
  const village = villageArchitecture(sector);
  if (village) {
    pigments.roof = new Vector3(...village.roof).divideScalar(255);
    pigments.timber.set(...village.wood);
    pigments.cloth = village.cloth;
  }
  const roofs: NonNullable<ReturnType<typeof fitVillageRoof>>[] = [];
  const details: ((
    density: (point: Vector3) => number,
    eye: Vector3 | undefined,
    reflection: boolean,
  ) => void)[] = [];
  const shells = new Map<BufferGeometry, BufferGeometry>();
  const requested = new Set<BufferGeometry>();
  const foundations: {
    instance: Group;
    bounds: Box3;
    sectorBounds: Box3;
    visibleBounds: Box3;
    cameraBounds: Box3;
    door: Vector3;
    contact?: { x: number; z: number; y?: number };
    direct: ReturnType<typeof structureView>;
    reflected: ReturnType<typeof structureView>;
    view: ReturnType<typeof structureView>;
  }[] = [];
  const leases: ReturnType<typeof acquireModelMedia>[] = [];
  const palettes: ReturnType<typeof acquireModelTexture>[] = [];
  const windows = new Map<
    BufferGeometry,
    { geometry: BufferGeometry; lights: WindowLight[] }
  >();
  const materials = new Set<Material>();
  const textures = new Set<Texture>();
  const litWindows: Vector3[] = [];
  const windowLight = shade?.light ?? { value: 0 };
  const batches = createStructureBatches(container, windowLight, {
    winter,
    pigments,
    shade,
  });
  const lighting: (() => void)[] = [];
  const fittings =
    grid && sites.length > 0
      ? createStreetFittings(
          container,
          windowLight,
          winter,
          pigments.cloth,
          village?.tower === "gate" || village?.tower === "moon",
        )
      : undefined;
  const islands =
    village?.tower === "castle" &&
    sites.some((site) => site.definition?.route === "/academy")
      ? horizonIslets(container, village, windowLight)
      : undefined;
  if (islands) roofs.push(islands);
  let disposed = false;
  const dispose = () => {
    if (disposed) return;
    disposed = true;
    batches.dispose();
    for (const release of lighting) release();
    for (const roof of roofs) roof.dispose();
    fittings?.dispose();
    container.removeFromParent();
    container.clear();
    for (const { geometry } of windows.values()) geometry.dispose();
    for (const geometry of shells.values()) {
      // The model lease owns the shared vertex buffers. Release only our indices.
      geometry.attributes = {};
      geometry.dispose();
    }
    for (const material of materials) material.dispose();
    for (const texture of textures) texture.dispose();
    for (const lease of leases) lease.release(signal);
    for (const palette of palettes) palette.release(signal);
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
          if (yieldToFrame) await yieldToFrame();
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
          const surfaces: Mesh[] = [],
            snow: Mesh[] = [];
          const available = overlaysLoaded.flatMap((detail) =>
            detail.status === "fulfilled" ? [detail.value] : [],
          );
          for (const [index, model] of [source, ...available].entries()) {
            const object = model.scene.clone(true);
            object.traverse((child) => {
              if (!(child instanceof Mesh)) return;
              if (index === 0 && distant) surfaces.push(child);
              if (
                index > 0 &&
                !Array.isArray(child.material) &&
                child.material.name === snowMaterial
              )
                snow.push(child);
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
          // The published entrance marks the street end of the steps. Sample the
          // recessed panel once in model space, before scaling and rotating the site.
          const entry = definition.entrance;
          const door = new Vector3(entry.x, entry.y + 1.52, entry.z);
          const probe = new Raycaster();
          probe.ray.origin.copy(door).setZ(bounds.max.z + 1);
          probe.ray.direction.set(0, 0, -1);
          const panel = probe.intersectObject(instance, true)[0];
          // An open arch can see all the way through to the opposite wall.
          if (panel && panel.point.z > entry.z - 3) door.z = panel.point.z;
          const distantWindows = { value: false };
          const panes: WindowLight[] = [];
          // Work in building coordinates before the site rotates or scales the walls.
          for (const mesh of surfaces) {
            if (Array.isArray(mesh.material) || mesh.material.name !== windowMaterial)
              continue;
            const glass = mesh.geometry;
            let grid = windows.get(glass);
            if (!grid) {
              const lights: WindowLight[] = [];
              const geometry = createWindowGeometry(glass, mesh.matrixWorld, lights);
              grid = { geometry, lights };
              windows.set(glass, grid);
            }
            panes.push(...grid.lights);
            mesh.geometry = grid.geometry;
          }
          const shrine = definition.route === "/shrine";
          const rise = bounds.max.y - definition.entrance.y;
          const storeyScale =
            !shrine && rise > 0 ? Math.min(1.37, Math.max(1.12, 6.6 / rise)) : 1;
          const height = (bounds.max.y - bounds.min.y) * storeyScale;
          const visibleBounds = bounds.clone();
          bounds.expandByScalar(STRUCTURE_CLEARANCE);
          instance.applyMatrix4(
            worldStructureMatrix(site.point, definition.entrance, site.yaw)
              .multiply(new Matrix4().makeTranslation(0, definition.entrance.y, 0))
              .multiply(new Matrix4().makeScale(1, storeyScale, 1))
              .multiply(new Matrix4().makeTranslation(0, -definition.entrance.y, 0)),
          );
          const stairs = fittings
            ? readStoneStairs(surfaces, definition.entrance, definition.route)
            : undefined;
          const cameraBounds = visibleBounds.clone();
          if (stairs?.facadeZ !== undefined) cameraBounds.max.z = stairs.facadeZ;
          const direct = structureView(true);
          const foundation = {
            instance,
            bounds,
            sectorBounds: bounds.clone().applyMatrix4(instance.matrix),
            visibleBounds,
            door,
            cameraBounds,
            stairs,
            direct,
            reflected: structureView(false),
            view: direct,
          };
          const paint = Math.abs(
            (site.point.x * 0.187 + site.point.z * 0.237 + sector * 0.618) % 1,
          );
          const surface = { site: foundation, height, paint, ground: site.point.y };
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
              let shell = shells.get(far);
              if (
                !shell &&
                !Array.isArray(mesh.material) &&
                mesh.material.name === "masonry-timber-and-roof"
              ) {
                shell = createStructureShell(far, mesh.matrixWorld);
                if (shell) shells.set(far, shell);
              }
              // Build the intermediate index only for sites that enter this
              // band on screen. Capture the model transform before placement.
              const local =
                shell && near.hasAttribute("uv") ? mesh.matrixWorld.clone() : undefined;
              const street = () => {
                if (local && !requested.has(near)) {
                  requested.add(near);
                  const prepare = () => {
                    if (disposed) return;
                    const geometry = createStructureShell(near, local, "street");
                    if (geometry) shells.set(near, geometry);
                  };
                  if (typeof requestIdleCallback === "function")
                    requestIdleCallback(prepare, { timeout: 500 });
                  else setTimeout(prepare, 0);
                }
                return shells.get(near) ?? near;
              };
              // Keep picking and landing on the full roof through every detail swap.
              const raycast = mesh.raycast;
              mesh.raycast = (ray, hits) => {
                const visible = mesh.geometry;
                mesh.geometry = near;
                try {
                  raycast.call(mesh, ray, hits);
                } finally {
                  mesh.geometry = visible;
                }
              };
              return [{ mesh, near, far, shell, street }];
            });
            if (pairs.length) {
              for (const mesh of surfaces) {
                const shell = pairs.find((pair) => pair.mesh === mesh)?.shell;
                batches.add({ ...surface, mesh, shell });
              }
            }
            const centre = bounds.getCenter(new Vector3());
            const world = new Vector3();
            let detailed = true,
              reduced = false;
            details.push((density, eye, reflection) => {
              const pixels =
                height * density(world.copy(centre).applyMatrix4(instance.matrixWorld));
              const { view } = foundation;
              view.pixels = pixels;
              // The lantern occupies a quarter of the shrine's height. Its frame
              // stays legible at half the screen height of a village facade.
              const threshold = (view.detailed ? 208 : 248) * (shrine ? 0.5 : 1);
              const next = !Number.isFinite(pixels) || pixels >= threshold;
              view.detailed = next;
              const above = !!eye && eye.y >= site.point.y;
              view.street =
                next && !reflection && above && pixels < (view.street ? 288 : 256);
              const compact = next
                ? view.street && !view.offscreen
                : reflection || above;
              // A street shell can finish between two frames at the same zoom.
              if (detailed === next && reduced === compact && !(next && compact))
                return;
              detailed = next;
              reduced = compact;
              distantWindows.value = !detailed && pairs.length > 0;
              for (const { mesh, near, far, shell, street } of pairs) {
                if (detailed) mesh.geometry = reduced ? street() : near;
                else mesh.geometry = reduced && shell ? shell : far;
              }
            });
          }
          // Prepare batch transforms after extracting shells in model space.
          if (snow.length || surfaces.length) instance.updateMatrixWorld(true);
          // Fitted snow has a single full-resolution surface at every distance.
          for (const mesh of snow) batches.add({ ...surface, mesh });
          lighting.push(
            configureWorldCloudMaterials(instance, (material) => {
              configureStructureSurface(material, site.point.y, windowLight, {
                winter,
                pigments:
                  material.name === "masonry-timber-and-roof" ? pigments : undefined,
                height,
                paint,
                shade,
              });
              if (distant && material.name === windowMaterial)
                configureWindowGrid(material, distantWindows, pigments.lattice);
            }),
          );
          if (shade) {
            // Use the same building offset as the glass shader, even on rotated sites.
            const point = new Vector3(),
              outward = new Vector3();
            for (const pane of panes) {
              const room = (pane.tone + paint) % 1;
              const energy =
                MathUtils.smoothstep(room, 0.015, 0.32) * (0.65 + 0.35 * room);
              if (energy > 0) {
                shade.addWindow(
                  point.copy(pane.point).applyMatrix4(instance.matrix),
                  energy,
                  outward.copy(pane.outward).transformDirection(instance.matrix),
                  pane.width,
                  winter,
                );
                // Set the source behind the glass so the reveal does not light itself.
                if (energy > 0.48)
                  litWindows.push(point.clone().addScaledVector(outward, -0.5));
              }
            }
          }
          fittings?.add(foundation, definition.route, instance.matrix, panes);
          if (village) {
            const roof = fitVillageRoof(
              instance,
              definition.route,
              visibleBounds,
              village,
              windowLight,
            );
            if (roof) {
              roofs.push(roof);
              cameraBounds.max.y = visibleBounds.max.y;
            }
          }
          foundations.push(foundation);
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
    if (yieldToFrame) await yieldToFrame();
    signal.throwIfAborted();
    await batches.prepare(signal, yieldToFrame);
    if (yieldToFrame) await yieldToFrame();
    signal.throwIfAborted();
    fittings?.prepare();
    const local = new Vector3();
    const sight = createCameraSightLine();
    const projection = new Matrix4(),
      localProjection = new Matrix4(),
      frustum = new Frustum();
    const roofRay = new Raycaster();
    roofRay.layers.enableAll();
    roofRay.ray.direction.set(0, -1, 0);
    const start = new Vector3();
    // The district can be re-anchored. Transform the stride once into sector
    // space before testing the few overlapping buildings in their rotated axes.
    const sweep = new Box3();
    const footprint = (from: Footing, to?: Footing) => {
      sweep
        .makeEmpty()
        .expandByPoint(container.worldToLocal(start.set(from.x, 0, from.z)));
      if (to) sweep.expandByPoint(container.worldToLocal(start.set(to.x, 0, to.z)));
      sweep.min.y = -Infinity;
      sweep.max.y = Infinity;
    };
    // Only sample triangles above an occupied footprint. Detail swaps and
    // shadow batching must not change the surface under a standing player.
    const contactHeight = (site: (typeof foundations)[number], local: Vector3) => {
      const { instance, visibleBounds: box, contact } = site;
      // A foot can reach the eave from the same clearance band that blocks a step.
      local.x = MathUtils.clamp(local.x, box.min.x, box.max.x);
      local.z = MathUtils.clamp(local.z, box.min.z, box.max.z);
      // The collision mesh is static. Reuse the last contact while standing still.
      if (contact?.x !== local.x || contact.z !== local.z) {
        const { x, z } = local;
        local.y = box.max.y + 1;
        roofRay.ray.origin.copy(instance.localToWorld(local));
        instance.updateMatrixWorld(true);
        site.contact = {
          x,
          z,
          y: roofRay.intersectObject(instance, true)[0]?.point.y,
        };
      }
      return site.contact?.y;
    };
    const roofHeight = (point: Footing, ceiling = Infinity) => {
      const platform = islands?.heightAt(point, ceiling);
      let roof = platform !== undefined && platform <= ceiling ? platform : undefined;
      if (!foundations.length) return roof;
      footprint(point);
      for (const site of foundations) {
        if (!sweep.intersectsBox(site.sectorBounds)) continue;
        site.instance.worldToLocal(local.set(point.x, 0, point.z));
        if (!insideFootprint(site.bounds, local)) continue;
        const y = contactHeight(site, local);
        if (y !== undefined && y <= ceiling) roof = Math.max(roof ?? -Infinity, y);
      }
      return roof;
    };
    const clearance = (point: Footing) => {
      if (!foundations.length) return;
      footprint(point);
      for (const { instance, bounds, sectorBounds } of foundations) {
        if (!sweep.intersectsBox(sectorBounds)) continue;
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
      atmosphere: village?.atmosphere,
      litWindows,
      climate,
      /** Limit the camera in each rotated building's frame, independent of render detail. */
      cameraLimit: (target: Vector3, eye: Vector3) => {
        let fraction = 1;
        for (const { instance, cameraBounds } of foundations)
          fraction = Math.min(
            fraction,
            sight(target, eye, instance.matrixWorld, cameraBounds),
          );
        if (islands)
          for (const tower of islands.towers)
            fraction = Math.min(
              fraction,
              sight(target, eye, container.matrixWorld, tower),
            );
        return fraction;
      },
      /** Keep the panel fixed through detail swaps and sector re-anchoring. */
      doorFor: (id: string, out: Vector3, eye?: Vector3) => {
        const site = foundations.find(({ instance }) =>
          instance.userData.structureIds.includes(id),
        );
        if (!site) return null;
        // A projected panel on the far side would put the action on the roof.
        if (eye && site.instance.worldToLocal(local.copy(eye)).z < site.door.z)
          return null;
        return site.instance.localToWorld(out.copy(site.door));
      },
      /** Only a stride into the front step can enter. Test in the doorway's
       * local frame so rotated buildings and off-centre doors behave alike. */
      doorAt: (from: Footing, to: Footing) => {
        for (const { instance, bounds, door } of foundations) {
          instance.worldToLocal(start.set(from.x, 0, from.z));
          const gap = start.z - bounds.max.z;
          if (gap < -0.0001) continue;
          instance.worldToLocal(local.set(to.x, 0, to.z));
          const inward = start.z - local.z;
          const across = local.x - start.x;
          if (inward <= Math.max(gap + 0.0001, Math.abs(across) * 0.5)) continue;
          const x = start.x + across * (Math.max(0, gap) / inward);
          if (Math.abs(x - door.x) <= 0.65)
            return instance.userData.structureId as string;
        }
      },
      updateDetail: (
        pixelsPerMetre: (point: Vector3) => number,
        interiorLight = 0,
        eye?: Vector3,
        reflection = false,
        camera?: Camera,
      ) => {
        if (camera && (foundations.length || roofs.length))
          projection.multiplyMatrices(
            camera.projectionMatrix,
            camera.matrixWorldInverse,
          );
        for (const site of foundations) {
          const applied = site.view.offscreen;
          const view = reflection ? site.reflected : site.direct;
          site.view = view;
          // Project into the building's own axes. The local bounds contain
          // the complete roof and fitted overlays, even when showing a shell.
          view.offscreen =
            !!camera &&
            !frustum
              .setFromProjectionMatrix(
                localProjection.multiplyMatrices(projection, site.instance.matrixWorld),
                camera.coordinateSystem,
                camera.reversedDepth,
              )
              .intersectsBox(site.visibleBounds);
          const hidden = view.offscreen;
          if (hidden === applied) continue;
          // All fitted parts leave colour and picking together. Physical
          // foundations and sun shadows are independent of the viewing angle.
          site.instance.traverse((part) => {
            if (part instanceof Mesh)
              part.layers.set(hidden ? WORLD_MODEL_SHADOW_LAYER : 0);
          });
        }
        windowLight.value = interiorLight;
        for (const update of details) update(pixelsPerMetre, eye, reflection);
        if (!reflection && roofs.length) {
          const view = camera
            ? frustum.setFromProjectionMatrix(
                projection,
                camera.coordinateSystem,
                camera.reversedDepth,
              )
            : undefined;
          for (const roof of roofs) roof.updateDetail(pixelsPerMetre, view);
        }
        batches.update();
        fittings?.update();
      },
      /** On tile-only arrivals, stand clear of the closest side of a rotated foundation. */
      standingOffset: (point: Footing) =>
        clipFooting(clearance(point) ?? { x: 0, z: 0 }),
      roofHeight,
      blocksStep: (from: Footing, to: Footing, feet?: number) => {
        if (feet !== undefined && islands) {
          const top = islands.heightAt(to, feet + stepRise);
          if (top !== undefined && top > feet + stepRise) {
            // A jump from underneath the deck may already be inside a spire.
            // Let the player steer out, but never enter it from the terrace.
            const current = islands.heightAt(from, feet + stepRise);
            if (current === undefined || current <= feet + stepRise || top > current)
              return true;
          }
        }
        if (!foundations.length) return false;
        footprint(from, to);
        for (const site of foundations) {
          if (!sweep.intersectsBox(site.sectorBounds)) continue;
          const { instance, bounds, visibleBounds } = site;
          instance.worldToLocal(start.set(from.x, 0, from.z));
          instance.worldToLocal(local.set(to.x, 0, to.z));
          const x = (bounds.min.x + bounds.max.x) / 2,
            z = (bounds.min.z + bounds.max.z) / 2;
          if (
            !crossesBox(
              start.x - x,
              start.z - z,
              local.x - x,
              local.z - z,
              (bounds.max.x - bounds.min.x) / 2 - 0.0001,
              (bounds.max.z - bounds.min.z) / 2 - 0.0001,
            )
          )
            continue;
          if (feet === undefined) return true;
          const ridge = instance.localToWorld(start.set(0, visibleBounds.max.y, 0)).y;
          if (feet >= ridge) continue;
          // A stride spanning the building must clear the ridge. Within its
          // footprint only the roof directly ahead can obstruct a jump.
          if (!insideFootprint(bounds, local)) return true;
          const roof = contactHeight(site, local);
          if (roof !== undefined && roof > feet + stepRise) return true;
        }
        return false;
      },
      dispose,
      missingAssets: missing.reduce<number>((total, count) => total + count, 0),
    } as const;
  } catch (error) {
    dispose();
    throw error;
  }
};

// Keep the authored palette and service mark. Trim and counter shades
// make shared house kits belong to the surrounding shore, desert or forest.
const districtPigments = (
  grid: Grid<TerrainHex> | undefined,
  climate: ReturnType<typeof landscapeClimate>,
  sector: number,
): StructurePigments & { cloth: [number, number, number] } => {
  // Seed the trim separately from the plot layout. Two settlements using
  // the same building kit keep their local joinery at every distance.
  const dark = alea(`eaves-${sector}`)() > 0.5;
  if (climate === "winter")
    return {
      cloth: dark ? [88, 9, 24] : [7, 19, 58],
      eaves: dark ? new Vector3(0.85, 0.66, 0.93) : new Vector3(0.77, 0.84, 1.21),
      timber: dark ? new Vector3(1.05, 0.49, 0.5) : new Vector3(0.65, 0.74, 0.91),
      stone: new Vector3(0.191, 0.206, 0.23),
      lattice: dark ? "cross" : "diamond",
    };
  let water = 0,
    sand = 0;
  if (grid)
    for (const tile of grid) {
      if (tile.spec?.isWater) water++;
      else if (tile.spec?.key === "dessert") sand++;
    }
  if (climate === "arid" || (grid && sand > grid.size * 0.43))
    return {
      cloth: dark ? [117, 30, 7] : [10, 63, 74],
      eaves: dark ? new Vector3(1.57, 0.8, 0.55) : new Vector3(1.43, 0.91, 0.61),
      timber: dark ? new Vector3(1.06, 0.6, 0.43) : new Vector3(1.46, 1.18, 0.78),
      stone: dark ? new Vector3(0.31, 0.168, 0.099) : new Vector3(0.41, 0.301, 0.174),
      lattice: dark ? "diamond" : "square",
    };
  if (grid && water > grid.size * 0.32)
    return {
      cloth: dark ? [13, 49, 101] : [4, 66, 61],
      eaves: dark ? new Vector3(0.55, 1.02, 1.36) : new Vector3(0.65, 1.25, 1.14),
      timber: dark ? new Vector3(0.43, 0.74, 1.62) : new Vector3(1.24, 1.29, 1.36),
      stone: new Vector3(0.213, 0.256, 0.244),
      lattice: dark ? "square" : "ring",
    };
  return {
    cloth: dark ? [8, 51, 32] : [87, 12, 23],
    eaves: dark ? new Vector3(0.72, 1.19, 0.94) : new Vector3(1.15, 0.9, 0.89),
    timber: dark ? new Vector3(0.51, 0.76, 0.73) : new Vector3(1.18, 0.86, 0.69),
    stone: dark ? new Vector3(0.15, 0.169, 0.113) : new Vector3(0.244, 0.202, 0.153),
    lattice: dark ? "cross" : "ring",
  };
};
