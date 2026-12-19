import type { Camera, Object3D } from "three";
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

/** Batch static copies with shared source resources; finite ground cells let the camera cull distant copies independently. */
export const instanceWorldModel = (
  template: Object3D,
  placements: readonly Matrix4[],
  cellSize = Number.POSITIVE_INFINITY,
  windBend?: number,
  compact = false,
  groundCover = false,
) => {
  if (!(cellSize > 0)) throw new Error("Instance cells require a positive size");
  const container = new Group();
  const meshes: InstancedMesh[] = [];
  const worldCentre = new Vector3();
  const pools: {
    mesh: InstancedMesh;
    cells: InstancedMesh[];
    shadow: boolean;
    projection: Matrix4;
    frustum: Frustum;
    selected: boolean[];
    horizon: number;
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
  // Rigid panels and props retain their full source instances for collision.
  // Filter only the camera buffer, with one shared decision across model parts.
  const sight =
    compact && !groundCover && !windBend ? createCameraSightLine() : undefined;
  const volume = new Box3();
  if (sight || windBend) {
    const local = new Matrix4(),
      box = new Box3();
    template.traverseVisible((source) => {
      if (!(source instanceof Mesh)) return;
      if (!source.geometry.boundingBox) source.geometry.computeBoundingBox();
      local.multiplyMatrices(inverse, source.matrixWorld);
      if (source.geometry.boundingBox)
        volume.union(box.copy(source.geometry.boundingBox).applyMatrix4(local));
    });
  }
  const obstacles =
    sight && !volume.isEmpty()
      ? [...cells.values()].map((cell) =>
          cell.map((matrix) => ({
            bounds: volume.clone().applyMatrix4(matrix),
            hidden: false,
          })),
        )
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
          (parts.length > 1 || obstacles) &&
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
                for (let j = hits.length - 1; j >= start; j--)
                  if (mask[hits[j]?.instanceId ?? -1]?.hidden) hits.splice(j, 1);
              };
            }
          }
          for (const shadow of [false, true]) {
            const mesh = new InstancedMesh(
              source.geometry,
              source.material,
              placements.length,
            );
            let offset = 0;
            for (const part of parts) {
              mesh.instanceMatrix.array.set(part.instanceMatrix.array, offset);
              offset += part.count * 16;
            }
            mesh.instanceMatrix.setUsage(DynamicDrawUsage);
            mesh.instanceMatrix.needsUpdate = true;
            mesh.castShadow = shadow;
            mesh.receiveShadow = !shadow;
            mesh.layers.set(
              shadow ? WORLD_MODEL_SHADOW_LAYER : WORLD_MODEL_RENDER_LAYER,
            );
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
            pools.push({
              mesh,
              cells: parts,
              shadow,
              projection: new Matrix4().makeScale(0, 0, 0),
              frustum: new Frustum(),
              selected: parts.map(() => true),
              horizon: Infinity,
            });
          }
        }
      });
  } catch (error) {
    wind?.dispose();
    for (const mesh of meshes) mesh.dispose();
    throw error;
  }
  const releaseLighting = configureWorldCloudMaterials(container);
  const colourProjection = new Matrix4(),
    shadowProjection = new Matrix4();
  let disposed = false;
  return {
    container,
    /** Preserve each pass's original cell visibility, uploading matrices only when its visible cells change. */
    updateCulling: (camera: Camera, shadowCamera: Camera, coverRange = Infinity) => {
      if (disposed || !pools.length) return;
      colourProjection
        .multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse)
        .multiply(container.matrixWorld);
      shadowProjection
        .multiplyMatrices(
          shadowCamera.projectionMatrix,
          shadowCamera.matrixWorldInverse,
        )
        .multiply(container.matrixWorld);
      let firstCut = Infinity;
      if (obstacles && sight) {
        const target = camera.userData.travelTarget;
        const line =
          target instanceof Vector3
            ? sight.set(camera.position, target, container.matrixWorld)
            : undefined;
        for (const [index, cell] of obstacles.entries()) {
          for (const item of cell) {
            const hidden = !!line && line.crosses(item.bounds, item.hidden);
            if (hidden !== item.hidden) firstCut = Math.min(firstCut, index);
            item.hidden = hidden;
          }
        }
      }
      for (const pool of pools) {
        const projection = pool.shadow ? shadowProjection : colourProjection;
        // Tiny leaves stop casting costly shadows before they stop drawing.
        const horizon =
          groundCover && "fov" in camera
            ? coverRange * (pool.shadow ? 0.72 : 1)
            : Infinity;
        if (
          (pool.shadow || firstCut === Infinity) &&
          pool.projection.equals(projection) &&
          horizon === pool.horizon &&
          !(pool.shadow && Number.isFinite(horizon))
        )
          continue;
        pool.horizon = horizon;
        pool.projection.copy(projection);
        pool.frustum.setFromProjectionMatrix(projection);
        let firstChanged = pool.shadow
          ? pool.cells.length
          : Math.min(pool.cells.length, firstCut);
        for (const [index, cell] of pool.cells.entries()) {
          const visible =
            !!cell.boundingSphere &&
            pool.frustum.intersectsSphere(cell.boundingSphere) &&
            (!cell.boundingBox || pool.frustum.intersectsBox(cell.boundingBox)) &&
            (!Number.isFinite(horizon) ||
              camera.position.distanceToSquared(
                worldCentre
                  .copy(cell.boundingSphere.center)
                  .applyMatrix4(container.matrixWorld),
              ) <=
                (horizon + cell.boundingSphere.radius) ** 2);
          if (visible !== pool.selected[index])
            firstChanged = Math.min(firstChanged, index);
          pool.selected[index] = visible;
        }
        if (firstChanged === pool.cells.length) continue;
        let count = 0,
          start = 0;
        for (const [index, cell] of pool.cells.entries()) {
          if (index === firstChanged) start = count;
          if (!pool.selected[index]) continue;
          const mask = pool.shadow ? undefined : obstacles?.[index];
          if (mask?.some((entry) => entry.hidden)) {
            for (const [i, entry] of mask.entries()) {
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
        }
        pool.mesh.count = count;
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
      releaseLighting();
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
