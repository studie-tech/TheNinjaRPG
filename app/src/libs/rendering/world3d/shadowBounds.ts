import type { BufferGeometry, InterleavedBufferAttribute, Object3D } from "three";
import {
  Box3,
  BufferAttribute,
  InstancedMesh,
  Matrix4,
  Mesh,
  SkinnedMesh,
  Sphere,
  Vector3,
} from "three";
import { characterContactGeometry } from "@/libs/rendering/world3d/characterSilhouette";

const rigidSectors = new WeakMap<Object3D, Box3>();
const retainedBounds = new WeakMap<SkinnedMesh, ReturnType<typeof skinBounds>>();

/**
 * A masked outfit keeps the full silhouette for stable shadow-camera fitting and crowd
 * culling even after its unused vertices leave the draw buffers.
 */
export const retainSkinBounds = (mesh: SkinnedMesh) => {
  retainedBounds.set(mesh, skinBounds(mesh));
};

const strideTarget = (geometry: BufferGeometry) => {
  const targets = geometry.morphAttributes.position;
  if (
    geometry.morphTargetsRelative &&
    targets?.length === 1 &&
    targets[0]?.name === "Stride"
  )
    return targets[0];
};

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
  return (root: Object3D, skinsOnly = false) => {
    bounds.makeEmpty();
    const visit = (object: Object3D) => {
      if (
        !(object instanceof Mesh) ||
        (skinsOnly
          ? !(object instanceof SkinnedMesh)
          : !includeNonShadowing && !object.castShadow && !object.receiveShadow)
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
        affineBounds(held.origins, object.matrixWorld, part);
        part.min.addScaledVector(held.offsets.min, scale);
        part.max.addScaledVector(held.offsets.max, scale);
        bounds.union(part);
        return;
      }
      const weight = object.morphTargetInfluences?.[0] ?? 0;
      if (
        object.geometry.morphAttributes.position?.length &&
        !(object instanceof InstancedMesh) &&
        !(
          object instanceof SkinnedMesh &&
          strideTarget(object.geometry) &&
          weight >= 0 &&
          weight <= 1
        )
      ) {
        // Multi-target or extrapolated morphs need the exact pose.
        const positions = object.geometry.getAttribute("position");
        for (let index = 0; index < positions.count; index++)
          part.expandByPoint(object.getVertexPosition(index, transformed.min));
      } else if (object instanceof SkinnedMesh) {
        let held = skins.get(object);
        // Index-only silhouettes share the same positions, skin weights and stride.
        if (!held || held.geometryId !== characterContactGeometry(object.geometry).id) {
          held = retainedBounds.get(object) ?? skinBounds(object);
          skins.set(object, held);
        }
        for (const { index, box } of held.bones) {
          const bone = object.skeleton.bones[index];
          if (!bone) continue;
          matrix.multiplyMatrices(object.bindMatrixInverse, bone.matrixWorld);
          part.union(affineBounds(box, matrix, transformed));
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
      if (!part.isEmpty())
        bounds.union(affineBounds(part, object.matrixWorld, transformed));
    };
    if (root.visible) {
      visit(root);
      for (const child of root.children) {
        if (!child.visible) continue;
        const sector = !includeNonShadowing && rigidSectors.get(child);
        if (!sector) child.traverseVisible(visit);
        else if (!skinsOnly)
          bounds.union(affineBounds(sector, child.matrixWorld, transformed));
      }
    }
    return bounds;
  };
};

const measureSector = createWorldShadowBounds();

/** Capture the complete rigid sector at the origin, before per-view instance
 * compaction. Only its root moves when travel recentres the sector window. */
export const retainSectorShadowBounds = (sector: Object3D) => {
  // A seam can refresh while camera culling has hidden some of the original casters.
  const bounds = rigidSectors.get(sector) ?? new Box3();
  rigidSectors.set(sector, bounds.union(measureSector(sector)));
};

/** Evaluate affine box extrema directly instead of transforming all eight corners per part or bone. */
export const affineBounds = (box: Box3, matrix: Matrix4, target: Box3) => {
  const e = matrix.elements;
  const w = e[15];
  if (e[3] !== 0 || e[7] !== 0 || e[11] !== 0 || !(w > 0) || !Number.isFinite(w))
    return target.copy(box).applyMatrix4(matrix);
  if (box.isEmpty()) return target.copy(box);
  const x0 = box.min.x,
    y0 = box.min.y,
    z0 = box.min.z,
    x1 = box.max.x,
    y1 = box.max.y,
    z1 = box.max.z;
  target.min.set(
    e[0] * (e[0] >= 0 ? x0 : x1) +
      e[4] * (e[4] >= 0 ? y0 : y1) +
      e[8] * (e[8] >= 0 ? z0 : z1) +
      e[12],
    e[1] * (e[1] >= 0 ? x0 : x1) +
      e[5] * (e[5] >= 0 ? y0 : y1) +
      e[9] * (e[9] >= 0 ? z0 : z1) +
      e[13],
    e[2] * (e[2] >= 0 ? x0 : x1) +
      e[6] * (e[6] >= 0 ? y0 : y1) +
      e[10] * (e[10] >= 0 ? z0 : z1) +
      e[14],
  );
  target.max.set(
    e[0] * (e[0] >= 0 ? x1 : x0) +
      e[4] * (e[4] >= 0 ? y1 : y0) +
      e[8] * (e[8] >= 0 ? z1 : z0) +
      e[12],
    e[1] * (e[1] >= 0 ? x1 : x0) +
      e[5] * (e[5] >= 0 ? y1 : y0) +
      e[9] * (e[9] >= 0 ? z1 : z0) +
      e[13],
    e[2] * (e[2] >= 0 ? x1 : x0) +
      e[6] * (e[6] >= 0 ? y1 : y0) +
      e[10] * (e[10] >= 0 ? z1 : z0) +
      e[14],
  );
  // Inverse bind transforms can round w away from one. A constant positive
  // divisor preserves both extrema, even for reflected or sheared bones.
  if (w !== 1) {
    target.min.multiplyScalar(1 / w);
    target.max.multiplyScalar(1 / w);
  }
  return target;
};

/** Cache world-upright effect extents, including bounded shader sway, without scanning vertices for every pose. */
const flameBounds = (geometry: BufferGeometry) => {
  const origins = new Box3(),
    offsets = new Box3().expandByPoint(new Vector3()),
    origin = new Vector3(),
    offset = new Vector3(),
    point = new Vector3(),
    emitters = geometry.getAttribute("characterFlameOrigin"),
    shapes = geometry.getAttribute("characterFlameShape");
  for (let i = 0; i < shapes.count; i++) {
    origins.expandByPoint(origin.fromBufferAttribute(emitters, i));
    offset.fromBufferAttribute(shapes, i);
    const height = emitters.getW(i),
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

// Read tightly packed influences directly while building a new level. Encoded
// weights, custom accessors and interleaved streams still need Three's decoder.
const packed = (attribute: BufferAttribute | InterleavedBufferAttribute) =>
  attribute instanceof BufferAttribute &&
  !attribute.normalized &&
  attribute.getComponent === BufferAttribute.prototype.getComponent
    ? attribute.array
    : undefined;

/** Immutable bind-space boxes per influenced bone support both four- and eight-weight garments. */
const skinBounds = (mesh: SkinnedMesh) => {
  const positions = mesh.geometry.getAttribute("position"),
    stride = strideTarget(mesh.geometry),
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
    .filter((attributes) => attributes.joints && attributes.weights)
    .map(({ joints, weights }) => ({
      joints,
      weights,
      jointArray: packed(joints),
      weightArray: packed(weights),
    }));
  const strideOffset = new Vector3();
  let weightScale = 1,
    weightError = 0;
  for (let index = 0; index < positions.count; index++) {
    vertex.fromBufferAttribute(positions, index);
    if (stride) strideOffset.fromBufferAttribute(stride, index).add(vertex);
    let sum = 0;
    for (const { joints, weights, jointArray, weightArray } of influences) {
      for (let component = 0; component < weights.itemSize; component++) {
        const weight =
          weightArray?.[index * weights.itemSize + component] ??
          weights.getComponent(index, component);
        if (!Number.isFinite(weight) || weight < 0)
          throw new Error("Shadow geometry requires finite nonnegative skin weights");
        if (!(weight > 0)) continue;
        const joint =
            jointArray?.[index * joints.itemSize + component] ??
            joints.getComponent(index, component),
          transform = transforms[joint],
          box = bones[joint];
        if (!transform || !box)
          throw new Error("Shadow geometry references an unavailable bone");
        box.expandByPoint(bound.copy(vertex).applyMatrix4(transform));
        // A stride blends linearly between these endpoints before skinning.
        if (stride) box.expandByPoint(bound.copy(strideOffset).applyMatrix4(transform));
        sum += weight;
      }
    }
    weightScale = Math.max(weightScale, sum);
    weightError = Math.max(weightError, Math.abs(1 - sum));
  }
  return {
    geometryId: characterContactGeometry(mesh.geometry).id,
    // Outfits share a rig, but each piece follows only its weighted joints.
    bones: bones.flatMap((box, index) => (box.isEmpty() ? [] : [{ index, box }])),
    weightScale,
    weightError,
  };
};
