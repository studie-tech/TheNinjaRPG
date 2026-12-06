import type { BufferGeometry, Object3D } from "three";
import {
  Box3,
  InstancedMesh,
  Matrix4,
  Mesh,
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
    padding = new Vector3(),
    basisX = new Vector3(),
    basisY = new Vector3(),
    basisZ = new Vector3();
  const skins = new WeakMap<SkinnedMesh, ReturnType<typeof skinBounds>>();
  const flames = new WeakMap<BufferGeometry, ReturnType<typeof flameBounds>>();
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
        !(object instanceof InstancedMesh) &&
        object.geometry.hasAttribute("characterFlameShape")
      ) {
        let held = flames.get(object.geometry);
        if (!held) {
          held = flameBounds(object.geometry);
          flames.set(object.geometry, held);
        }
        // Emitters follow their sockets; shader offsets rise in world axes. A sphere around every
        // emitter remains useful for frustum culling but makes portraits needlessly small.
        object.matrixWorld.extractBasis(basisX, basisY, basisZ);
        // Gram row sums bound stretch under shear and stay exact for ordinary orthogonal TRS axes.
        const xy = Math.abs(basisX.dot(basisY)),
          xz = Math.abs(basisX.dot(basisZ)),
          yz = Math.abs(basisY.dot(basisZ)),
          scale = Math.sqrt(
            Math.max(
              basisX.lengthSq() + xy + xz,
              basisY.lengthSq() + xy + yz,
              basisZ.lengthSq() + xz + yz,
            ),
          );
        part.copy(held.origins).applyMatrix4(object.matrixWorld);
        part.min.addScaledVector(held.offsets.min, scale);
        part.max.addScaledVector(held.offsets.max, scale);
        bounds.union(part);
        return;
      }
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

/** Cache world-upright effect extents, including bounded shader sway, without scanning vertices for every pose. */
const flameBounds = (geometry: BufferGeometry) => {
  const origins = new Box3(),
    offsets = new Box3().expandByPoint(new Vector3()),
    origin = new Vector3(),
    offset = new Vector3(),
    point = new Vector3(),
    emitters = geometry.getAttribute("characterFlameOrigin"),
    shapes = geometry.getAttribute("characterFlameShape"),
    heights = geometry.getAttribute("characterFlameExtent");
  for (let i = 0; i < shapes.count; i++) {
    origins.expandByPoint(origin.fromBufferAttribute(emitters, i));
    offset.fromBufferAttribute(shapes, i);
    const height = heights.getX(i),
      fraction = Math.max(0, Math.min(1, offset.y / height)),
      sway = height * fraction;
    offsets.expandByPoint(
      point.set(
        offset.x - 0.07 * sway,
        offset.y - 0.04 * Math.abs(offset.y),
        offset.z - 0.05 * sway,
      ),
    );
    offsets.expandByPoint(
      point.set(
        offset.x + 0.07 * sway,
        offset.y + 0.04 * Math.abs(offset.y),
        offset.z + 0.05 * sway,
      ),
    );
  }
  return { origins, offsets };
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
