import type { BufferGeometry, Camera, Object3D } from "three";
import {
  Box3,
  Color,
  DynamicDrawUsage,
  Frustum,
  Group,
  InstancedMesh,
  Matrix4,
  Mesh,
  SkinnedMesh,
  Sphere,
  Vector3,
} from "three";
import { createCameraSightLine } from "@/libs/rendering/world3d/cameraSightLine";
import { configureWorldCloudMaterials } from "@/libs/rendering/world3d/cloudShadows";
import { createWorldWindMaterials } from "@/libs/rendering/world3d/wind";

/** Compact render passes stay separate from source cells used by default-layer ray picking. */
export const WORLD_MODEL_RENDER_LAYER = 1;
export const WORLD_MODEL_SHADOW_LAYER = 2;

// Empty instances still enter Three's draw lists and bind materials. Keep
// their full volume for shadow fitting while taking them off both draw layers.
const setDrawCount = (mesh: InstancedMesh, count: number) => {
  mesh.count = count;
  if (count)
    mesh.layers.set(
      mesh.castShadow ? WORLD_MODEL_SHADOW_LAYER : WORLD_MODEL_RENDER_LAYER,
    );
  else mesh.layers.disableAll();
};

type Detail = "near" | "far" | "small";

// The current instance buffer can belong to either camera. Keep the two
// return margins separate, even when both projections happen to coincide.
const VIEWER = 1;
const MIRROR = 2;
type Visibility = { hidden: boolean; hiddenViews: number };
type Outline = { bounds?: Box3; previous?: Box3; pixels: number };
type Cover = Visibility & {
  bounds: Box3;
  caster?: Box3;
  span: number;
  root?: Matrix4;
  shoots?: readonly Matrix4[];
  close?: boolean;
};
const setHidden = (item: Visibility, view: number, hidden: boolean) => {
  item.hidden = hidden;
  item.hiddenViews = hidden ? item.hiddenViews | view : item.hiddenViews & ~view;
};

/** Batch static copies with shared source resources; finite ground cells let the camera cull distant copies independently. */
export const instanceWorldModel = (
  template: Object3D,
  placements: readonly Matrix4[],
  cellSize = Number.POSITIVE_INFINITY,
  windBend?: number,
  compact: boolean | "solid" = false,
  groundCover: boolean | "prominent" = false,
  distant?: BufferGeometry,
  silhouette?: BufferGeometry,
  undergrowth?: {
    range: number;
    capacity: number;
    patch?: { add: (root: Matrix4) => void; finish: () => void };
    shoots: (root: Matrix4) => readonly Matrix4[];
  },
) => {
  if (!(cellSize > 0)) throw new Error("Instance cells require a positive size");
  const container = new Group();
  const meshes: InstancedMesh[] = [];
  const worldCover = new Box3(),
    worldCentre = new Vector3(),
    localEye = new Vector3(),
    toLocal = new Matrix4();
  const pools: {
    mesh: InstancedMesh;
    cells: InstancedMesh[];
    shadow: boolean;
    projection: Matrix4;
    frustum: Frustum;
    selected: boolean[];
    primary?: boolean[];
    cover?: (Cover[] | undefined)[];
    hiddenViews: number;
    view: number;
    level?: Detail;
    distances?: WeakMap<Box3, Detail>;
    outlines?: Outline[];
    density: number;
    horizon: number;
    retain: number;
    margin: number;
  }[] = [];
  const cells = new Map<string, Matrix4[]>();
  for (const placement of placements) {
    const key = `${Math.floor(placement.elements[12] / cellSize)},${Math.floor(placement.elements[14] / cellSize)}`;
    const cell = cells.get(key) ?? [];
    cell.push(placement);
    cells.set(key, cell);
  }
  template.updateWorldMatrix(true, true);
  const inverse = template.matrixWorld.clone().invert();
  // Solid batches keep the same bounds, camera culling and picking as rigid
  // props, but never cut holes through impassable walls to expose the player.
  const rigid = compact && !groundCover && !windBend;
  const sight = rigid && compact !== "solid" ? createCameraSightLine() : undefined;
  const volume = new Box3();
  // Alternate meshes can protrude past the source, including nested parts.
  // Keep the receiver test conservative without changing picking or projected size.
  const hasLevels = !!(distant || silhouette);
  const casterVolume = compact && hasLevels ? new Box3() : undefined;
  if (compact || windBend) {
    const local = new Matrix4(),
      box = new Box3();
    template.traverseVisible((source) => {
      if (!(source instanceof Mesh)) return;
      if (!source.geometry.boundingBox) source.geometry.computeBoundingBox();
      local.multiplyMatrices(inverse, source.matrixWorld);
      if (source.geometry.boundingBox)
        volume.union(box.copy(source.geometry.boundingBox).applyMatrix4(local));
      if (casterVolume) {
        for (const geometry of [distant, silhouette]) {
          if (!geometry) continue;
          if (!geometry.boundingBox) geometry.computeBoundingBox();
          if (geometry.boundingBox)
            casterVolume.union(box.copy(geometry.boundingBox).applyMatrix4(local));
        }
      }
    });
  }
  // Ground cover is optional visual detail. Use the largest plant in
  // the batch, so every part of a multi-mesh clump changes level together.
  const coverDiameter =
    compact && groundCover && !volume.isEmpty()
      ? volume.getSize(new Vector3()).length() *
        placements.reduce(
          (scale, matrix) => Math.max(scale, matrix.getMaxScaleOnAxis()),
          0,
        )
      : 0;
  const obstacles =
    sight && !volume.isEmpty()
      ? [...cells.values()].map((cell) =>
          cell.map((matrix) => ({
            bounds: volume.clone().applyMatrix4(matrix),
            hidden: false,
            hiddenViews: 0,
          })),
        )
      : undefined;
  // Measure the authored profile before placement. Rotating a slender clump's
  // world-aligned box otherwise changes its detail as the player pans.
  const extent = volume.getSize(new Vector3());
  const diameter = Math.max(extent.x, extent.y, extent.z);
  casterVolume?.union(volume);
  const coverBounds =
    compact && !volume.isEmpty()
      ? [...cells.values()].map((cell, index) =>
          hasLevels || groundCover || rigid || cell.length > 1
            ? cell.map((matrix, i) => {
                // Keep quantised profile edges inside the render bounds without
                // changing the obstacle that controls camera cutaways.
                const bounds =
                  obstacles?.[index]?.[i]?.bounds.clone().expandByScalar(0.001) ??
                  volume.clone().applyMatrix4(matrix);
                const caster = casterVolume?.clone().applyMatrix4(matrix);
                if (windBend) {
                  const reach = (bounds.max.y - bounds.min.y) * windBend;
                  caster?.expandByScalar(reach);
                  bounds.min.x -= reach;
                  bounds.max.x += reach;
                  bounds.min.z -= reach;
                  bounds.max.z += reach;
                }
                return {
                  bounds,
                  caster: caster ?? bounds,
                  span: diameter * matrix.getMaxScaleOnAxis(),
                  root: undergrowth ? matrix : undefined,
                };
              })
            : undefined,
        )
      : undefined;
  // Reserve up to 384 triangles per profile and pass for outlines at
  // least a metre across. Reuse the same colour picks for shadows.
  const indices =
    groundCover === "prominent" && template instanceof Mesh && !template.children.length
      ? (silhouette ?? template.geometry).index
      : undefined;
  const capacity =
    indices?.count && coverBounds?.some((cell) => cell?.some((item) => item.span >= 1))
      ? Math.min(4, Math.floor((3 * 384) / indices.count))
      : 0;
  const outlines = capacity ? new WeakMap<Camera, Outline[]>() : undefined;
  // Main and reflection cameras can alternate over the same instance buffer.
  // Keep the distance band for each camera independent of the last drawn pass.
  const levels = hasLevels
    ? new WeakMap<
        Camera,
        {
          range: number;
          smallLimit: number;
          detail: WeakMap<Box3, Detail>;
          casters: WeakMap<Box3, Detail>;
        }
      >()
    : undefined;

  const wind =
    windBend !== undefined && windBend !== 0
      ? createWorldWindMaterials(volume, windBend)
      : undefined;
  try {
    if (placements.length)
      template.traverseVisible((source) => {
        if (!(source instanceof Mesh)) return;
        if (source instanceof SkinnedMesh)
          throw new Error("Animated models require their own character rig");
        const local = source.matrixWorld.clone().premultiply(inverse);
        const parts: InstancedMesh[] = [];
        for (const cell of cells.values()) {
          const mesh = new InstancedMesh(source.geometry, source.material, cell.length);
          for (const [index, placement] of cell.entries())
            mesh.setMatrixAt(index, placement.clone().multiply(local));
          mesh.instanceMatrix.needsUpdate = true;
          mesh.castShadow = true;
          mesh.receiveShadow = true;
          mesh.computeBoundingBox();
          mesh.computeBoundingSphere();
          wind?.apply(source, local, mesh);
          container.add(mesh);
          meshes.push(mesh);
          parts.push(mesh);
        }
        if (
          compact &&
          (parts.length > 1 || obstacles || groundCover || coverBounds?.[0]) &&
          !Array.isArray(source.material) &&
          !source.material.transparent
        ) {
          // Hidden cells retain exact CPU picking and culling bounds; each GPU pass owns its compact buffer.
          for (const [i, part] of parts.entries()) {
            part.visible = false;
            const mask = obstacles?.[i];
            if (mask) {
              const raycast = part.raycast;
              part.raycast = (ray, hits) => {
                const start = hits.length;
                raycast.call(part, ray, hits);
                if (!ray.camera?.userData.travelTarget) return;
                const view = ray.camera.userData.worldReflection ? MIRROR : VIEWER;
                for (let j = hits.length - 1; j >= start; j--) {
                  const item = mask[hits[j]?.instanceId ?? -1];
                  if (item && item.hiddenViews & view) hits.splice(j, 1);
                }
              };
            }
          }
          const passes: { level: Detail; shadow: boolean }[] = [
            { level: "near", shadow: false },
          ];
          if (distant) passes.push({ level: "far", shadow: false });
          // A close trunk must not promote all distant shadows to full
          // geometry. A two-level profile keeps one conservative caster pass.
          if (silhouette) {
            passes.push({ level: "small", shadow: false });
            passes.push(...passes.map(({ level }) => ({ level, shadow: true })));
          } else passes.push({ level: "near", shadow: true });
          // All levels of a mesh use the source bounds. Test each cell only
          // once for the viewer and once for the light, then reuse the result.
          const colourCells = parts.map(() => true),
            casterCells = parts.map(() => true);
          for (const { level, shadow } of passes) {
            const primary = shadow ? casterCells : colourCells;
            const reduced = level === "far" || level === "small";
            const mesh = new InstancedMesh(
              level === "far"
                ? distant
                : level === "small"
                  ? silhouette
                  : source.geometry,
              source.material,
              placements.length + (shadow ? 0 : (undergrowth?.capacity ?? 0)),
            );
            mesh.count = placements.length;
            let offset = 0;
            for (const part of parts) {
              mesh.instanceMatrix.array.set(part.instanceMatrix.array, offset);
              offset += part.count * 16;
            }
            mesh.instanceMatrix.setUsage(DynamicDrawUsage);
            mesh.instanceMatrix.needsUpdate = true;
            mesh.castShadow = shadow;
            mesh.receiveShadow = !shadow;
            mesh.computeBoundingBox();
            mesh.computeBoundingSphere();
            wind?.apply(source, local, mesh);
            // Keep the shadow-fitting volume identical to the original independently padded cells.
            mesh.boundingBox = parts.reduce(
              (bounds, part) =>
                part.boundingBox ? bounds.union(part.boundingBox) : bounds,
              new Box3(),
            );
            mesh.boundingSphere = mesh.boundingBox.getBoundingSphere(new Sphere());
            container.add(mesh);
            meshes.push(mesh);
            setDrawCount(mesh, reduced ? 0 : placements.length);
            pools.push({
              mesh,
              cells: parts,
              shadow,
              projection: new Matrix4().makeScale(0, 0, 0),
              frustum: new Frustum(),
              selected: reduced ? parts.map(() => false) : primary,
              primary: reduced ? primary : undefined,
              level: hasLevels && (!shadow || silhouette) ? level : undefined,
              density: Infinity,
              hiddenViews: 0,
              view: VIEWER,
              cover: coverBounds?.map((cell) =>
                cell?.map(({ bounds, caster, span, root }) => ({
                  root: shadow ? undefined : root,
                  bounds,
                  caster: shadow ? caster : undefined,
                  span,
                  hidden: false,
                  hiddenViews: 0,
                })),
              ),
              horizon: Infinity,
              retain: 0,
              margin: groundCover
                ? parts.reduce(
                    (margin, cell) =>
                      Math.max(margin, cell.boundingSphere?.radius ?? 0),
                    0,
                  )
                : 0,
            });
          }
        }
      });
  } catch (error) {
    distant?.dispose();
    silhouette?.dispose();
    wind?.dispose();
    for (const mesh of meshes) mesh.dispose();
    throw error;
  }
  const releaseLighting = configureWorldCloudMaterials(container);
  const previousView = hasLevels || groundCover || rigid ? new Matrix4() : undefined;
  const previousCasters = coverBounds ? new Frustum() : undefined;
  let restricted = false;
  const colourProjection = new Matrix4(),
    shadowProjection = new Matrix4();
  let disposed = false;
  return {
    container,
    /** Preserve each pass's original cell visibility, uploading matrices only when its visible cells change. */
    updateCulling: (
      camera: Camera,
      shadowCamera: Camera,
      coverRange = Infinity,
      pixelHeight = Infinity,
      casters?: Frustum,
      // Preserve nearby placements that select a shared detail level for the batch.
      keepNear = 0,
    ) => {
      if (disposed || !pools.length) return;
      previousView?.copy(colourProjection);
      colourProjection
        .multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse)
        .multiply(container.matrixWorld);
      const moved = previousView && !previousView.equals(colourProjection);
      shadowProjection
        .multiplyMatrices(
          shadowCamera.projectionMatrix,
          shadowCamera.matrixWorldInverse,
        )
        .multiply(container.matrixWorld);
      const perspective = "fov" in camera;
      if (coverBounds && perspective && (groundCover || hasLevels || keepNear))
        localEye
          .copy(camera.position)
          .applyMatrix4(toLocal.copy(container.matrixWorld).invert());
      const retain =
        perspective && keepNear > 0 ? keepNear * toLocal.getMaxScaleOnAxis() : 0;
      // The density uses the active render target, including the planar reflection.
      // Reflections use a shorter distance budget and reuse the main shadow map.
      const mirror = camera.userData.worldReflection === true;
      const view = mirror ? MIRROR : VIEWER;
      // The receiver floor or mirror can change while the snapped map stays put.
      let casterChange = false;
      if (previousCasters && !mirror) {
        casterChange =
          restricted !== !!casters ||
          !!casters?.planes.some(
            (plane, i) => !previousCasters.planes[i]?.equals(plane),
          );
        if (casters && casterChange) previousCasters.copy(casters);
        restricted = !!casters;
      }
      let band = levels?.get(camera);
      const screenScale =
        pixelHeight * Math.abs(camera.projectionMatrix.elements[5]) * 0.5;
      const density = screenScale * container.matrixWorld.getMaxScaleOnAxis();
      // The clip-space w coordinate is the eye-space depth, so off-axis props
      // retain their size. An object crossing the eye plane stays fully detailed.
      const m = colourProjection.elements;
      const projected = (bounds: Box3, span: number) => {
        if (!Number.isFinite(density)) return Infinity;
        if (!perspective) return density * span;
        const depth =
          m[3] * (bounds.min.x + bounds.max.x) +
          m[7] * (bounds.min.y + bounds.max.y) +
          m[11] * (bounds.min.z + bounds.max.z) +
          2 * m[15];
        return depth > 0 ? (2 * density * span) / depth : Infinity;
      };
      // Keep the trunk and branching until the whole tree is small. A rock
      // or cactus skips the intermediate tree mesh and switches much later.
      const sparse = coverRange <= 23;
      const smallLimit = distant ? (sparse ? 64 : 44) : sparse ? 34 : 24;
      const thinCover = extent.y * 4 < diameter;
      const coverLimit = (thinCover ? 9 : 4) + (sparse ? 3 : 0);
      // Orthographic zoom scales all trees equally, regardless of eye position.
      // Compare their projected size with the same range on a 560 px, 49° view.
      // Keep the compact silhouette until the canopy grows another 15%.
      const lowDensity =
        levels &&
        !perspective &&
        screenScale * Math.max(23, coverRange) < (band?.range === 0 ? 705 : 614);
      const range = perspective
        ? Math.max(23, coverRange * (mirror ? 0.5 : 1))
        : lowDensity
          ? 0
          : Infinity;
      // Keep nearby branch shadows detailed. In sparse scenery, use the
      // smaller crown beyond the foreground without dropping the shadow.
      const casterRange = Number.isFinite(range)
        ? Math.min(range, sparse ? 12 : 24)
        : range;
      if (levels && (band?.range !== range || band.smallLimit !== smallLimit)) {
        band = { range, smallLimit, detail: new WeakMap(), casters: new WeakMap() };
        levels.set(camera, band);
      }
      let picks: Outline[] | undefined;
      if (
        outlines &&
        perspective &&
        !mirror &&
        Number.isFinite(coverRange) &&
        Number.isFinite(density)
      ) {
        picks = outlines.get(camera);
        if (!picks) {
          picks = Array.from({ length: capacity }, () => ({ pixels: 0 }));
          outlines.set(camera, picks);
        }
      }
      const coverPixels =
        coverDiameter > 0 && !perspective ? coverDiameter * density : Infinity;
      let firstCut = Infinity;
      if (obstacles && sight) {
        const target = camera.userData.travelTarget;
        const line =
          target instanceof Vector3
            ? sight.set(camera.position, target, container.matrixWorld)
            : undefined;
        for (const [index, cell] of obstacles.entries()) {
          for (const item of cell) {
            const hidden =
              !!line && line.crosses(item.bounds, !!(item.hiddenViews & view));
            if (hidden !== item.hidden) firstCut = Math.min(firstCut, index);
            setHidden(item, view, hidden);
          }
        }
      }
      for (const pool of pools) {
        if (pool.shadow && mirror) continue;
        const patch = !pool.shadow && !mirror ? undergrowth?.patch : undefined;
        if (coverDiameter > 0) {
          // An orthographic overview gives every ground patch the same
          // scale. Skip tiny casters first, with a 15% return margin.
          const cutoff = (pool.shadow ? 156 : 108) / Math.max(1, coverRange);
          pool.mesh.visible =
            coverPixels >= cutoff * (pool.hiddenViews & view ? 1.15 : 1);
          pool.hiddenViews = pool.mesh.visible
            ? pool.hiddenViews & ~view
            : pool.hiddenViews | view;
          if (!pool.mesh.visible) {
            if (patch && pool.view) {
              // Returning to the exact chase projection must resubmit these roots.
              patch.finish();
              pool.selected.fill(false);
              pool.view = 0;
            }
            continue;
          }
        }
        if (
          pool.shadow &&
          distant &&
          !silhouette &&
          pool.mesh.boundingBox &&
          pool.cells[0]
        ) {
          const radius = Number.isFinite(range) ? Math.min(range, 36) : Infinity;
          const threshold = radius - (pool.mesh.geometry === distant ? 2 : 0);
          pool.mesh.geometry =
            lowDensity || pool.mesh.boundingBox.distanceToPoint(localEye) > threshold
              ? distant
              : pool.cells[0].geometry;
        }
        const history = pool.shadow ? band?.casters : band?.detail;
        const projection = pool.shadow ? shadowProjection : colourProjection;
        // Tiny leaves stop casting costly shadows before they stop drawing.
        const horizon =
          groundCover && perspective ? coverRange * (pool.shadow ? 0.72 : 1) : Infinity;
        if (
          (pool.shadow || firstCut === Infinity) &&
          pool.projection.equals(projection) &&
          (!groundCover || pool.view === view) &&
          pool.outlines === picks &&
          horizon === pool.horizon &&
          retain === pool.retain &&
          pool.density === density &&
          (!pool.level || pool.distances === history) &&
          !(
            pool.shadow &&
            (casterChange ||
              (moved && (retain || pool.level || Number.isFinite(horizon))))
          )
        )
          continue;
        pool.outlines = picks;
        pool.view = view;
        pool.horizon = horizon;
        pool.retain = retain;
        pool.distances = history;
        pool.density = density;
        pool.projection.copy(projection);
        pool.frustum.setFromProjectionMatrix(projection);
        const rank = !pool.shadow && !pool.primary ? picks : undefined;
        if (rank) {
          for (const slot of rank) {
            slot.previous = slot.bounds;
            slot.bounds = undefined;
            slot.pixels = 0;
          }
        }
        // The entire cluster must be outside the pass before its cells can be skipped.
        const cluster = pool.mesh.boundingBox;
        if (
          cluster &&
          (!pool.frustum.intersectsBox(cluster) ||
            (!picks &&
              Number.isFinite(horizon) &&
              worldCover
                .copy(cluster)
                .applyMatrix4(container.matrixWorld)
                .distanceToPoint(camera.position) >
                horizon + pool.margin))
        ) {
          pool.selected.fill(false);
          setDrawCount(pool.mesh, 0);
          patch?.finish();
          continue;
        }
        // Rank only visible cells after rejecting the full cluster. A small
        // return margin avoids trading places while panning. Matrices stay
        // in source order, independent of rank.
        if (rank && pool.cover) {
          for (let i = 0; i < pool.cover.length; i++) {
            const cell = pool.cover[i],
              box = pool.cells[i]?.boundingBox;
            if (!cell || (box && !pool.frustum.intersectsBox(box))) continue;
            for (const { bounds, span } of cell) {
              if (
                span < 1 ||
                !pool.frustum.intersectsBox(bounds) ||
                bounds.distanceToPoint(localEye) <= coverRange * 0.72
              )
                continue;
              let pixels = projected(bounds, span);
              if (!Number.isFinite(pixels)) continue;
              let smallest: Outline | undefined;
              for (const slot of rank) {
                if (slot.previous === bounds) pixels *= 1.12;
                if (!smallest || slot.pixels < smallest.pixels) smallest = slot;
              }
              if (smallest && pixels >= 38 && pixels > smallest.pixels) {
                smallest.bounds = bounds;
                smallest.pixels = pixels;
              }
            }
          }
        }
        // The extra shoots reuse the parent material in the close colour pass.
        // Leave exact picking, shadows and the reflection on the base clumps.
        const detailed =
          undergrowth &&
          perspective &&
          !mirror &&
          !pool.shadow &&
          coverRange === undergrowth.range;
        let firstChanged = pool.shadow
          ? pool.cells.length
          : Math.min(pool.cells.length, firstCut);
        for (let index = 0; index < pool.cells.length; index++) {
          const cell = pool.cells[index];
          if (!cell) continue;
          const inside =
            pool.primary?.[index] ??
            (!!cell.boundingSphere &&
              pool.frustum.intersectsSphere(cell.boundingSphere) &&
              (!cell.boundingBox || pool.frustum.intersectsBox(cell.boundingBox)));
          // A box corner can sit inside the range even when the tighter cell
          // sphere does not. Only the reserved outline may cross either limit.
          const beyond =
            inside &&
            (!pool.primary || !!picks) &&
            Number.isFinite(horizon) &&
            !!cell.boundingSphere &&
            camera.position.distanceToSquared(
              worldCentre
                .copy(cell.boundingSphere.center)
                .applyMatrix4(container.matrixWorld),
            ) >
              (horizon + cell.boundingSphere.radius) ** 2;
          const visible = inside && (!beyond || !!picks);
          if (visible !== pool.selected[index])
            firstChanged = Math.min(firstChanged, index);
          pool.selected[index] = visible;
          const cover = pool.cover?.[index];
          if (visible && cover) {
            for (let i = 0; i < cover.length; i++) {
              const item = cover[i];
              if (!item) continue;
              let keep = false;
              if (picks)
                for (const slot of picks) if (slot.bounds === item.bounds) keep = true;
              let level: Detail = "near";
              if (pool.level && history) {
                const current = history.get(item.bounds) ?? "near";
                level = current;
                // The first pass resolves all levels, with a return margin to
                // keep small camera movements from swapping buffers repeatedly.
                if (pool.level === "near") {
                  const distance = perspective
                    ? item.bounds.distanceToPoint(localEye)
                    : 1;
                  // Offscreen casters can still throw visible shadows, even behind the viewer.
                  const pixels = pool.shadow
                    ? (density * item.span) / distance
                    : projected(item.bounds, item.span);
                  const small =
                    silhouette &&
                    (beyond ||
                      (picks && distance > horizon - (current === "small" ? 1.5 : 0)) ||
                      pixels <
                        smallLimit *
                          (current === "small" ? 1.12 : 1) *
                          (pool.shadow ? 1.34 : 1));
                  const limit = pool.shadow ? casterRange : range;
                  const far =
                    distant &&
                    (lowDensity ||
                      (perspective &&
                        (distance > limit - (current === "near" ? 0 : 1.5) ||
                          pixels < (current === "near" ? 108 : 124))));
                  level = small ? "small" : far ? "far" : "near";
                  if (level !== current) history.set(item.bounds, level);
                }
              }
              const near =
                retain > 0 && item.bounds.distanceToPoint(localEye) <= retain;
              const hidden =
                (pool.level !== undefined && level !== pool.level) ||
                (!pool.shadow && obstacles?.[index]?.[i]?.hidden === true) ||
                (!near && !pool.frustum.intersectsBox(item.bounds)) ||
                (!keep &&
                  Number.isFinite(horizon) &&
                  (beyond ||
                    item.bounds.distanceToPoint(localEye) > horizon ||
                    projected(item.bounds, item.span) <
                      coverLimit *
                        (pool.shadow ? 1.2 : 1) *
                        (item.hiddenViews & view ? 1.12 : 1)));
              if (undergrowth && item.root) {
                const close =
                  detailed &&
                  !hidden &&
                  item.bounds.distanceToPoint(localEye) < (item.close ? 18 : 16) &&
                  projected(item.bounds, item.span) > (item.close ? 24 : 28);
                if (close) item.shoots ??= undergrowth.shoots(item.root);
                if (close !== !!item.close)
                  firstChanged = Math.min(firstChanged, index);
                item.close = close;
              }
              const wasHidden = item.hidden;
              if (groundCover) setHidden(item, view, hidden);
              else item.hidden = hidden;
              // Receiver clipping must not raise the return threshold for small plants.
              if (
                !hidden &&
                !near &&
                casters &&
                item.caster &&
                !casters.intersectsBox(
                  worldCover.copy(item.caster).applyMatrix4(container.matrixWorld),
                )
              )
                item.hidden = true;
              if (item.hidden !== wasHidden)
                firstChanged = Math.min(firstChanged, index);
            }
          }
        }
        if (firstChanged === pool.cells.length) continue;
        let count = 0,
          start = 0,
          remaining = detailed ? undergrowth.capacity : 0;
        for (let index = 0; index < pool.cells.length; index++) {
          const cell = pool.cells[index];
          if (!cell) continue;
          if (index === firstChanged) start = count;
          if (!pool.selected[index]) continue;
          const cover = pool.cover?.[index];
          if (cover?.some((entry) => entry.hidden)) {
            for (const [i, entry] of cover.entries()) {
              if (entry.hidden) continue;
              if (index >= firstChanged)
                pool.mesh.instanceMatrix.array.set(
                  cell.instanceMatrix.array.subarray(i * 16, (i + 1) * 16),
                  count * 16,
                );
              count++;
            }
          } else {
            if (index >= firstChanged)
              pool.mesh.instanceMatrix.array.set(cell.instanceMatrix.array, count * 16);
            count += cell.count;
          }
          if (remaining && cover) {
            for (const clump of cover) {
              if (!clump.close || !clump.shoots) continue;
              for (const shoot of clump.shoots) {
                if (!remaining) break;
                patch?.add(shoot);
                if (index >= firstChanged) pool.mesh.setMatrixAt(count, shoot);
                count++;
                remaining--;
              }
            }
          }
        }
        patch?.finish();
        setDrawCount(pool.mesh, count);
        if (count > start) {
          // A culled or disabled shadow pass may still have an upload pending.
          const pending = pool.mesh.instanceMatrix.updateRanges[0];
          if (pending) {
            const end = Math.max(count * 16, pending.start + pending.count);
            pending.start = Math.min(start * 16, pending.start);
            pending.count = end - pending.start;
          } else {
            pool.mesh.instanceMatrix.addUpdateRange(start * 16, (count - start) * 16);
          }
          pool.mesh.instanceMatrix.needsUpdate = true;
        }
      }
    },
    dispose: () => {
      if (disposed) return;
      disposed = true;
      undergrowth?.patch?.finish();
      releaseLighting();
      distant?.dispose();
      silhouette?.dispose();
      wind?.dispose();
      container.removeFromParent();
      container.clear();
      for (const mesh of meshes) mesh.dispose();
    },
  };
};

/** Retain authored rigid-part transforms and leased geometry while reusing scene-owned instance buffers. */
export const createWorldModelInstances = (
  source: Object3D,
  initialCapacity: number,
  normalization = new Matrix4(),
) => {
  const container = new Group(),
    parts: { mesh: InstancedMesh; local: Matrix4 }[] = [],
    temporary = new Matrix4(),
    color = new Color();
  source.updateWorldMatrix(true, true);
  let capacity = 0,
    count = 0,
    disposed = false,
    release = () => {};
  const reserve = (required: number) => {
    if (!Number.isSafeInteger(required) || required < 0 || required > 65_536)
      throw new Error("Invalid model instance capacity");
    if (required <= capacity) return;
    capacity = Math.max(1, capacity, initialCapacity);
    while (capacity < required) capacity *= 2;
    release();
    for (const { mesh } of parts) {
      mesh.dispose();
      mesh.removeFromParent();
    }
    parts.length = 0;
    source.traverseVisible((part) => {
      if (!(part instanceof Mesh)) return;
      if ("isSkinnedMesh" in part)
        throw new Error("Rigid instances cannot contain skinned meshes");
      const mesh = new InstancedMesh(part.geometry, part.material, capacity);
      mesh.instanceMatrix.setUsage(DynamicDrawUsage);
      mesh.setColorAt(0, color);
      mesh.instanceColor?.setUsage(DynamicDrawUsage);
      mesh.count = 0;
      mesh.frustumCulled = false;
      mesh.receiveShadow = true;
      parts.push({ mesh, local: normalization.clone().multiply(part.matrixWorld) });
      container.add(mesh);
    });
    release = configureWorldCloudMaterials(container);
  };
  reserve(Math.max(1, initialCapacity));
  return {
    container,
    /** Grow only at frame boundaries, so all simulated objects remain visible without reallocating on every frame. */
    begin: (required = 0) => {
      if (!disposed) {
        reserve(required);
        count = 0;
      }
    },
    add: (matrix: Matrix4, tint = 0xffffff) => {
      if (disposed) return;
      if (count >= capacity)
        throw new Error("Model instances exceed their reserved capacity");
      for (const part of parts) {
        part.mesh.setMatrixAt(count, temporary.multiplyMatrices(matrix, part.local));
        part.mesh.setColorAt(count, color.setHex(tint));
      }
      count++;
    },
    commit: () => {
      if (!disposed)
        for (const { mesh } of parts) {
          mesh.count = count;
          // Ray picking also uses these bounds, even when render frustum culling is disabled.
          mesh.boundingBox = null;
          mesh.boundingSphere = null;
          mesh.visible = count > 0;
          if (count) {
            mesh.instanceMatrix.needsUpdate = true;
            if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
          }
        }
    },
    dispose: () => {
      if (disposed) return;
      disposed = true;
      release();
      for (const { mesh } of parts) mesh.dispose();
      container.removeFromParent();
    },
  };
};
