import type { Object3D, Skeleton, SkinnedMesh } from "three";
import { BufferAttribute, Matrix4 } from "three";

/**
 * Decode a rest-posed part into actor-local bind space and remap its joint indices.
 * A shared canonical rig can then animate separately downloaded outfit pieces.
 * The caller owns the returned geometry; source geometry and inverse binds stay immutable.
 */
export const characterPartGeometry = (
  source: SkinnedMesh,
  modelRoot: Object3D,
  skeleton: Skeleton,
) => {
  if (Object.keys(source.geometry.morphAttributes).length)
    throw new Error("Character part morphs must be resolved before publication");
  const position = source.geometry.getAttribute("position"),
    joints = source.geometry.getAttribute("skinIndex"),
    weights = source.geometry.getAttribute("skinWeight");
  if (!position || !joints || !weights)
    throw new Error("Character part skin data is missing");
  if (
    joints.itemSize !== 4 ||
    weights.itemSize !== 4 ||
    joints.count !== position.count ||
    weights.count !== position.count
  )
    throw new Error("Character part skin attributes do not match its vertices");
  modelRoot.updateWorldMatrix(true, true);
  modelRoot.updateMatrixWorld(true);
  const inverse = modelRoot.matrixWorld.clone().invert();
  const targetIndices = new Map(
    skeleton.bones.map((bone, index) => [bone.name, index]),
  );
  const indices = new Uint16Array(joints.count * 4);
  const used = new Map<number, number>();
  for (let vertex = 0; vertex < joints.count; vertex++) {
    for (let component = 0; component < 4; component++) {
      if (weights.getComponent(vertex, component) === 0) continue;
      const joint = joints.getComponent(vertex, component);
      const bone = source.skeleton.bones[joint];
      const target = bone && targetIndices.get(bone.name);
      if (target === undefined)
        throw new Error("Character part uses an unavailable joint");
      used.set(joint, target);
      indices[vertex * 4 + component] = target;
    }
  }
  const identity = new Matrix4();
  let decode: Matrix4 | undefined;
  for (const [joint, target] of used) {
    const bone = source.skeleton.bones[joint],
      sourceBind = source.skeleton.boneInverses[joint],
      targetBind = skeleton.boneInverses[target];
    if (!bone || !sourceBind || !targetBind)
      throw new Error("Character part bind data is missing");
    const rest = new Matrix4().multiplyMatrices(inverse, bone.matrixWorld);
    if (!nearMatrix(rest.clone().multiply(targetBind), identity))
      throw new Error("Character part does not match the canonical rest pose");
    const matrix = rest.multiply(sourceBind);
    if (decode && !nearMatrix(decode, matrix))
      throw new Error("Character part bind transforms are inconsistent");
    decode = matrix;
  }
  if (!decode || !Number.isFinite(decode.determinant()) || decode.determinant() <= 0)
    throw new Error("Character part needs a valid oriented bind transform");
  // Quantized normalized positions cannot hold physical coordinates outside [-1, 1].
  const positions = new Float32Array(position.count * 3);
  for (let vertex = 0; vertex < position.count; vertex++) {
    positions[vertex * 3] = position.getX(vertex);
    positions[vertex * 3 + 1] = position.getY(vertex);
    positions[vertex * 3 + 2] = position.getZ(vertex);
  }
  const geometry = source.geometry.clone();
  geometry.setAttribute("position", new BufferAttribute(positions, 3));
  geometry.setAttribute("skinIndex", new BufferAttribute(indices, 4));
  geometry.applyMatrix4(decode);
  geometry.computeBoundingBox();
  geometry.computeBoundingSphere();
  return geometry;
};

const nearMatrix = (a: Matrix4, b: Matrix4) =>
  a.elements.every(
    (value, index) => Math.abs(value - (b.elements[index] ?? 0)) <= 1e-4,
  );
