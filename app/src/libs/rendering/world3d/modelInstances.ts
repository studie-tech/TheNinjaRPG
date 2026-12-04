import type { Object3D } from "three";
import {
  Color,
  DynamicDrawUsage,
  Group,
  InstancedMesh,
  Matrix4,
  Mesh,
  SkinnedMesh,
} from "three";
import { configureWorldCloudMaterials } from "@/libs/rendering/world3d/cloudShadows";
import { createWorldWindMaterials } from "@/libs/rendering/world3d/wind";

/** Batch static copies with shared source resources; finite ground cells let the camera cull distant copies independently. */
export const instanceWorldModel = (
  template: Object3D,
  placements: readonly Matrix4[],
  cellSize = Number.POSITIVE_INFINITY,
  windBend?: number,
) => {
  if (!(cellSize > 0)) throw new Error("Instance cells require a positive size");
  const container = new Group();
  const meshes: InstancedMesh[] = [];
  const cells = new Map<string, Matrix4[]>();
  for (const placement of placements) {
    const key = `${Math.floor(placement.elements[12] / cellSize)},${Math.floor(placement.elements[14] / cellSize)}`;
    const cell = cells.get(key) ?? [];
    cell.push(placement);
    cells.set(key, cell);
  }
  template.updateWorldMatrix(true, true);
  const inverse = template.matrixWorld.clone().invert();
  const wind =
    windBend !== undefined && windBend !== 0
      ? createWorldWindMaterials(template, inverse, windBend)
      : undefined;
  try {
    if (placements.length)
      template.traverseVisible((source) => {
        if (!(source instanceof Mesh)) return;
        if (source instanceof SkinnedMesh)
          throw new Error("Animated models require their own character rig");
        const local = source.matrixWorld.clone().premultiply(inverse);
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
        }
      });
  } catch (error) {
    wind?.dispose();
    for (const mesh of meshes) mesh.dispose();
    throw error;
  }
  const releaseLighting = configureWorldCloudMaterials(container);
  let disposed = false;
  return {
    container,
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
