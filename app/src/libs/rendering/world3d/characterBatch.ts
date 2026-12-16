import type { Object3D } from "three";
import { Matrix4, SkinnedMesh } from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";

/**
 * Batch compatible visible outfit parts after appearance selection. Only merged geometry
 * belongs to this batch; materials, bones and source geometry remain with the model lease.
 */
export const batchCharacterMeshes = (root: Object3D) => {
  root.updateWorldMatrix(true, true);
  // SkinnedMesh updates its bind inverse in updateMatrixWorld, before bounds are measured.
  root.updateMatrixWorld(true);
  const groups = new Map<string, SkinnedMesh[]>();
  root.traverseVisible((part) => {
    if (
      !(part instanceof SkinnedMesh) ||
      Array.isArray(part.material) ||
      part.morphTargetInfluences?.length
    )
      return;
    const attributes = Object.keys(part.geometry.attributes)
      .map((name) => {
        const attribute = part.geometry.getAttribute(name);
        return `${name}:${attribute.itemSize}:${attribute.normalized}:${attribute.array.constructor.name}`;
      })
      .sort()
      .join("|");
    const key = [
      part.material.uuid,
      part.skeleton.uuid,
      part.matrixWorld.elements.join(","),
      part.bindMatrix.elements.join(","),
      attributes,
      !!part.geometry.index,
      part.castShadow,
      part.receiveShadow,
      part.layers.mask,
    ].join("/");
    const entries = groups.get(key) ?? [];
    entries.push(part);
    groups.set(key, entries);
  });
  const batches: { mesh: SkinnedMesh; sources: SkinnedMesh[] }[] = [];
  const inverse = new Matrix4().copy(root.matrixWorld).invert();
  try {
    for (const sources of groups.values()) {
      const first = sources[0];
      if (!first || sources.length < 2) continue;
      const geometry = mergeGeometries(sources.map((source) => source.geometry));
      if (!geometry) throw new Error("Compatible character parts could not be batched");
      const mesh = new SkinnedMesh(geometry, first.material);
      mesh.matrixAutoUpdate = false;
      mesh.matrix.multiplyMatrices(inverse, first.matrixWorld);
      mesh.bindMode = first.bindMode;
      mesh.bind(first.skeleton, first.bindMatrix);
      mesh.castShadow = first.castShadow;
      mesh.receiveShadow = first.receiveShadow;
      mesh.layers.mask = first.layers.mask;
      root.add(mesh);
      mesh.updateMatrixWorld(true);
      for (const source of sources) source.visible = false;
      batches.push({ mesh, sources });
    }
  } catch (error) {
    for (const { mesh, sources } of batches) {
      mesh.removeFromParent();
      mesh.geometry.dispose();
      for (const source of sources) source.visible = true;
    }
    throw error;
  }
  let disposed = false;
  return {
    meshes: batches.map(({ mesh }) => mesh),
    /** Permanent outfits can surrender merged parts except surfaces needed by the cloth sampler. */
    detachSources: (retain: readonly SkinnedMesh[]) => {
      const detached: SkinnedMesh[] = [];
      for (const batch of batches) {
        batch.sources = batch.sources.filter((source) => {
          if (retain.includes(source)) return true;
          source.removeFromParent();
          detached.push(source);
          return false;
        });
      }
      return detached;
    },
    dispose: () => {
      if (disposed) return;
      disposed = true;
      for (const { mesh, sources } of batches) {
        mesh.removeFromParent();
        mesh.geometry.dispose();
        for (const source of sources) source.visible = true;
      }
    },
  };
};
