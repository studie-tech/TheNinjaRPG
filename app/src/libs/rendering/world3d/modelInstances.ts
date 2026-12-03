import type { Matrix4, Object3D } from "three";
import { Group, InstancedMesh, Mesh, SkinnedMesh } from "three";

/** Batch static copies while retaining the geometry/material lease and each template node's decode transform. */
export const instanceWorldModel = (
  template: Object3D,
  placements: readonly Matrix4[],
) => {
  const container = new Group();
  const meshes: InstancedMesh[] = [];
  template.updateWorldMatrix(true, true);
  const inverse = template.matrixWorld.clone().invert();
  try {
    if (placements.length)
      template.traverseVisible((source) => {
        if (!(source instanceof Mesh)) return;
        if (source instanceof SkinnedMesh)
          throw new Error("Animated models require their own character rig");
        const mesh = new InstancedMesh(
          source.geometry,
          source.material,
          placements.length,
        );
        const local = source.matrixWorld.clone().premultiply(inverse);
        for (const [index, placement] of placements.entries())
          mesh.setMatrixAt(index, placement.clone().multiply(local));
        mesh.instanceMatrix.needsUpdate = true;
        mesh.castShadow = true;
        mesh.receiveShadow = true;
        mesh.computeBoundingBox();
        mesh.computeBoundingSphere();
        container.add(mesh);
        meshes.push(mesh);
      });
  } catch (error) {
    for (const mesh of meshes) mesh.dispose();
    throw error;
  }
  let disposed = false;
  return {
    container,
    dispose: () => {
      if (disposed) return;
      disposed = true;
      container.removeFromParent();
      container.clear();
      for (const mesh of meshes) mesh.dispose();
    },
  };
};
