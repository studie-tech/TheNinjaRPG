import {
  Box3,
  InstancedMesh,
  Matrix4,
  Mesh,
  type Object3D,
  SkinnedMesh,
  Sphere,
  Vector3,
} from "three";

/** Bound shadow participants without reskinning every vertex on each frame. */
export const createWorldShadowBounds = (includeNonShadowing = false) => {
  const bounds = new Box3(),
    part = new Box3(),
    transformed = new Box3();
  const matrix = new Matrix4(),
    origin = new Vector3(),
    padding = new Vector3();
  const skins = new WeakMap<SkinnedMesh, ReturnType<typeof skinBounds>>();
  return (root: Object3D) => {
    bounds.makeEmpty();
    root.traverseVisible((object) => {
      if (
        !(object instanceof Mesh) ||
        (!includeNonShadowing && !object.castShadow && !object.receiveShadow)
      )
        return;
      part.makeEmpty();
      if (
        object.geometry.morphAttributes.position?.length &&
        !(object instanceof InstancedMesh)
      ) {
        // Morph-driven actors use their exact posed vertices; ordinary rigs retain the cheaper bone boxes.
        const positions = object.geometry.getAttribute("position");
        for (let index = 0; index < positions.count; index++)
          part.expandByPoint(object.getVertexPosition(index, transformed.min));
      } else if (object instanceof SkinnedMesh) {
        let held = skins.get(object);
        if (!held) {
          held = skinBounds(object);
          skins.set(object, held);
        }
        for (let index = 0; index < held.bones.length; index++) {
          const box = held.bones[index];
          if (!box || box.isEmpty()) continue;
          const bone = object.skeleton.bones[index];
          if (!bone) continue;
          matrix.multiplyMatrices(object.bindMatrixInverse, bone.matrixWorld);
          part.union(transformed.copy(box).applyMatrix4(matrix));
        }
        // Positive skin weights form a convex combination. Quantized sums may slightly exceed one.
        part.expandByPoint(origin);
        part.min.multiplyScalar(held.weightScale);
        part.max.multiplyScalar(held.weightScale);
        // CPU picking applies the inverse bind translation with w=1, unlike a quantized shader sum.
        const inverse = object.bindMatrixInverse.elements;
        part.expandByVector(
          padding
            .set(
              Math.abs(inverse[12] ?? 0),
              Math.abs(inverse[13] ?? 0),
              Math.abs(inverse[14] ?? 0),
            )
            .multiplyScalar(held.weightError),
        );
      } else if (object instanceof InstancedMesh) {
        if (!object.boundingBox) object.computeBoundingBox();
        if (object.boundingBox) part.copy(object.boundingBox);
      } else {
        if (!object.geometry.boundingBox) object.geometry.computeBoundingBox();
        if (object.geometry.boundingBox) part.copy(object.geometry.boundingBox);
      }
      if (object instanceof SkinnedMesh) {
        // Three reuses these for colour/shadow frusta and picking, so every pose keeps valid bounds.
        object.boundingBox ??= new Box3();
        object.boundingBox.copy(part);
        object.boundingSphere ??= new Sphere();
        part.getBoundingSphere(object.boundingSphere);
      }
      if (!part.isEmpty()) bounds.union(part.applyMatrix4(object.matrixWorld));
    });
    return bounds;
  };
};

/** Immutable bind-space boxes per influenced bone support both four- and eight-weight garments. */
const skinBounds = (mesh: SkinnedMesh) => {
  const positions = mesh.geometry.getAttribute("position"),
    bones = mesh.skeleton.bones.map(() => new Box3()),
    transforms = mesh.skeleton.boneInverses.map((inverse) =>
      new Matrix4().multiplyMatrices(inverse, mesh.bindMatrix),
    );
  const vertex = new Vector3(),
    bound = new Vector3();
  const influences = ["", "1"]
    .map((suffix) => ({
      joints: mesh.geometry.getAttribute(`skinIndex${suffix}`),
      weights: mesh.geometry.getAttribute(`skinWeight${suffix}`),
    }))
    .filter((attributes) => attributes.joints && attributes.weights);
  let weightScale = 1,
    weightError = 0;
  for (let index = 0; index < positions.count; index++) {
    vertex.fromBufferAttribute(positions, index);
    let sum = 0;
    for (const { joints, weights } of influences) {
      for (let component = 0; component < 4; component++) {
        const weight = weights.getComponent(index, component);
        if (!Number.isFinite(weight) || weight < 0)
          throw new Error("Shadow geometry requires finite nonnegative skin weights");
        if (!(weight > 0)) continue;
        const joint = joints.getComponent(index, component),
          transform = transforms[joint],
          box = bones[joint];
        if (!transform || !box)
          throw new Error("Shadow geometry references an unavailable bone");
        box.expandByPoint(bound.copy(vertex).applyMatrix4(transform));
        sum += weight;
      }
    }
    weightScale = Math.max(weightScale, sum);
    weightError = Math.max(weightError, Math.abs(1 - sum));
  }
  return { bones, weightScale, weightError };
};
