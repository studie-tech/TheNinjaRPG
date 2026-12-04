import type { Matrix4, Object3D } from "three";
import { Group, InstancedMesh, Mesh, SkinnedMesh } from "three";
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
