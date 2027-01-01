import type { Grid } from "honeycomb-grid";
import {
  Box3,
  type Camera,
  type Frustum,
  Group,
  Matrix4,
  Mesh,
  type Object3D,
  Vector3,
} from "three";
import type { TerrainHex } from "@/libs/hexgrid";
import type { WorldSpriteDescription } from "@/libs/rendering/sectorSprites";
import {
  configureWorldFoliage,
  usesBoulderMaterial,
} from "@/libs/rendering/world3d/foliage";
import {
  createUndergrowth,
  createVergeShelter,
} from "@/libs/rendering/world3d/groundCover";
import {
  createInstanceView,
  instanceWorldModel,
  modelSightLine,
} from "@/libs/rendering/world3d/modelInstances";
import { acquireModelMedia } from "@/libs/rendering/world3d/modelMedia";
import { acquirePlant } from "@/libs/rendering/world3d/plantGeometry";
import { finishPropBatch } from "@/libs/rendering/world3d/propSurface";
import published from "@/libs/rendering/world3d/scenery.json";
import {
  isWorldTree,
  worldSceneryLayout,
} from "@/libs/rendering/world3d/sceneryLayout";
import { scenerySilhouette } from "@/libs/rendering/world3d/scenerySilhouettes";
import type { SectorDressing } from "@/libs/rendering/world3d/sectorDressing";
import { createStreetCargo } from "@/libs/rendering/world3d/streetCargo";
import { createTreeTrunks } from "@/libs/rendering/world3d/treeTrunks";
import { villageArchitecture } from "@/libs/rendering/world3d/villageArchitecture";
import { createVillageLamps } from "@/libs/rendering/world3d/villageLamps";
import { landscapeClimate } from "@/libs/rendering/world3d/winterLandscape";

import type { WorldDetails } from "@/libs/visualEffects";

/** Set the scenery visibility radius from the selected density. */
export const sceneryRange = (detail: WorldDetails["scenery"]) =>
  detail === "sparse" ? 20 : detail === "dense" ? 58 : 34;

/** Instance only scenery used by the sector; immutable geometry/materials remain with their bounded media leases. */
export const createWorldScenery = async (
  descriptions: readonly WorldSpriteDescription[],
  grid: Grid<TerrainHex>,
  signal: AbortSignal,
  cellSize = 16,
  dressing?: SectorDressing,
  sectorPosition?: Vector3,
  yieldToFrame?: () => Promise<void>,
) => {
  signal.throwIfAborted();
  const layout = worldSceneryLayout(descriptions, grid, published, dressing);
  return instanceWorldScenery(
    layout,
    grid,
    signal,
    cellSize,
    dressing,
    sectorPosition,
    yieldToFrame,
  );
};

/** Build the batches from the same placements used to choose combat footing. */
export const instanceWorldScenery = async (
  layout: ReturnType<typeof worldSceneryLayout>,
  grid: Grid<TerrainHex>,
  signal: AbortSignal,
  /** Compact battlefields can share one batch; travel retains cells for independent distance culling. */
  cellSize = Infinity,
  dressing?: SectorDressing,
  sectorPosition?: Vector3,
  yieldToFrame?: () => Promise<void>,
) => {
  signal.throwIfAborted();
  const canopy = dressing && villageArchitecture(dressing.sector)?.canopy;
  const container = new Group();
  const trunks = createTreeTrunks(sectorPosition ?? container.position);
  const lights = createVillageLamps(container);
  const releases: ReturnType<typeof acquireModelMedia>["release"][] = [];
  const instanceView = createInstanceView();
  const instances: ReturnType<typeof instanceWorldModel>[] = [];
  let cargo: ReturnType<typeof createStreetCargo> | undefined;
  let disposed = false;
  const dispose = () => {
    if (disposed) return;
    disposed = true;
    container.removeFromParent();
    lights.dispose();
    cargo?.dispose();
    for (const batch of instances) batch.dispose();
    for (const release of releases) release(signal);
    signal.removeEventListener("abort", dispose);
  };
  signal.addEventListener("abort", dispose, { once: true });
  try {
    const climate = landscapeClimate(grid);
    const winter = climate === "winter";
    const shelter =
      dressing && !winter ? createVergeShelter(grid, layout.groups) : undefined;
    if (layout.cargo.length)
      cargo = createStreetCargo(container, layout.cargo, dressing?.shade);
    const missing = await Promise.all(
      [...layout.groups].map(async ([id, { definition, matrices, locationId }]) => {
        const plant = locationId
          ? undefined
          : acquirePlant(id, definition.displayHeight, winter);
        const lease = plant ?? acquireModelMedia(definition.media);
        releases.push(lease.release);
        try {
          const source = await lease.resource;
          // Cached media can resolve together. Share the window budget even on cache hits.
          if (yieldToFrame) await yieldToFrame();
          signal.throwIfAborted();
          const cover =
            !locationId && id !== "camp.lantern-post" && definition.displayHeight < 2.1;
          const prominent = /^(camp\.bush-|cactus\.(cluster|barrel)-)/.test(id);
          const batch = instanceWorldModel(
            source.scene,
            matrices,
            cellSize,
            definition.wind,
            true,
            cover && prominent ? "prominent" : cover,
            definition.wind ? plant?.distant?.() : undefined,
            !locationId ? scenerySilhouette(id, source.scene) : undefined,
            !locationId && plant && dressing && !winter
              ? createUndergrowth(id, grid, dressing, sceneryRange("dense"), shelter)
              : undefined,
          );
          // Procedural models own their paint, including the ribbed cactus surface.
          if (!locationId && (plant || definition.wind || usesBoulderMaterial(id)))
            configureWorldFoliage(batch.container, id, winter, canopy);
          else if (
            locationId ||
            (/^(quest|wreck|camp|training|oasis|world|woodland)\./.test(id) &&
              !id.startsWith("woodland.lantern-") &&
              !id.startsWith("woodland.ninja-"))
          )
            finishPropBatch(batch.container);
          const trunk = isWorldTree(id) || id.startsWith("woodland.golden-tree-");
          if (
            dressing?.shade &&
            !locationId &&
            (trunk ||
              id.startsWith("cactus.") ||
              id.startsWith("rock.") ||
              id.startsWith("ground-detail.snow-juniper-") ||
              (dressing.shade.sceneryOnly &&
                /^ground-detail\.(grass|dry-grass|desert-sprig|flowers|fern)-/.test(
                  id,
                )) ||
              id.startsWith("woodland.flower-bush-") ||
              id.includes("pebbles-") ||
              id.startsWith("camp.bush-"))
          ) {
            const canopy =
              dressing.shade.sceneryOnly &&
              climate === "temperate" &&
              trunk &&
              id.startsWith("woodland.")
                ? definition.displayHeight *
                  (id.startsWith("woodland.oak-") ? 0.56 : 0.43)
                : 0;
            const footprint = trunk ? undefined : clusterFootprint(source.scene);
            for (const { elements: m } of matrices) {
              const scale = Math.hypot(m[0], m[2]);
              if (!footprint) {
                const radius = Math.min(
                  1.47,
                  0.28 + definition.displayHeight * scale * 0.27,
                );
                dressing.shade.addContact(
                  m[12],
                  m[14],
                  canopy ? Math.atan2(-m[2], m[0]) : 0,
                  radius,
                  radius,
                  canopy * scale,
                );
                continue;
              }
              const { center, size } = footprint;
              // Leave a soft margin beyond the footprint before the squared falloff.
              dressing.shade.addContact(
                m[12] + center.x * m[0] + center.z * m[8],
                m[14] + center.x * m[2] + center.z * m[10],
                Math.atan2(-m[2], m[0]),
                0.24 + 0.8 * size.x * scale,
                0.24 + 0.8 * size.z * Math.hypot(m[8], m[10]),
              );
            }
          }
          if (sectorPosition && !locationId && isWorldTree(id))
            trunks.add(matrices, definition.displayHeight);
          if (!locationId) lights.add(id, batch.container, matrices);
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
    signal.throwIfAborted();
    lights.prepare(grid);
    return {
      container,
      lanterns: lights.lamps,
      sightLine: () => modelSightLine(instances),
      trunks,
      dispose,
      /** Prepare separate colour and shadow instance buffers before either pass uploads them. */
      updateCulling: (
        camera: Camera,
        shadowCamera: Camera,
        coverRange?: number,
        pixelHeight?: number,
        casters?: Frustum,
      ) => {
        cargo?.update(camera, coverRange);
        if (instances.length) {
          instanceView.update(camera, shadowCamera, container.matrixWorld);
          for (const batch of instances)
            batch.updateCulling(
              camera,
              shadowCamera,
              coverRange,
              pixelHeight,
              casters,
              0,
              instanceView,
            );
        }
        lights.update(camera, pixelHeight ?? Infinity);
      },
      missingAssets:
        layout.missingAssets + missing.reduce((sum, value) => sum + value, 0),
    };
  } catch (error) {
    dispose();
    throw error;
  }
};

// Measure one template in the same local space used by the instance buffers.
// A cactus arm or a raised flower contributes no contact at ground level.
const clusterFootprint = (template: Object3D) => {
  const inverse = template.matrixWorld.clone().invert();
  const bounds = new Box3(),
    local = new Matrix4(),
    point = new Vector3();
  template.traverseVisible((part) => {
    if (!(part instanceof Mesh)) return;
    const positions = part.geometry.getAttribute("position");
    if (!positions) return;
    local.multiplyMatrices(inverse, part.matrixWorld);
    for (let i = 0; i < positions.count; i++) {
      point.fromBufferAttribute(positions, i).applyMatrix4(local);
      if (point.y <= 0.15) bounds.expandByPoint(point);
    }
  });
  if (bounds.isEmpty()) return;
  return { center: bounds.getCenter(point), size: bounds.getSize(new Vector3()) };
};
