import type {
  Bone,
  BufferGeometry,
  InterleavedBufferAttribute,
  Object3D,
  Skeleton,
  SkinnedMesh,
} from "three";
import { BufferAttribute, Matrix4 } from "three";
import { characterMaterials } from "@/validators/characterSprites";

/** Keep owned skin and attachment matrices within the GPU budget without removing animated hierarchy nodes. Call before batching or uploading the skeleton. */
export const compactCharacterSkin = (
  skeleton: Skeleton,
  geometries: readonly BufferGeometry[],
  weighted: ReadonlySet<number>,
  attachments: ReadonlySet<Bone>,
) => {
  const used = new Uint8Array(skeleton.bones.length),
    attributes = geometries.flatMap((geometry) =>
      ["skinIndex", "skinIndex1"].flatMap((name) => {
        const joints = geometry.getAttribute(name);
        if (!joints) return [];
        if (!(joints instanceof BufferAttribute))
          throw new Error("Character skin indices must be decoded before compaction");
        return [joints];
      }),
    );
  for (const joint of weighted) {
    if (!skeleton.bones[joint])
      throw new Error("Character skin uses an unavailable joint");
    used[joint] = 1;
  }
  for (const bone of attachments) {
    const index = skeleton.bones.indexOf(bone);
    if (index < 0) throw new Error("Character attachment joint is unavailable");
    used[index] = 1;
  }
  // Empty outfits still need a valid pose-table column while their replacement loads.
  if (!used.includes(1)) used[0] = 1;
  const retained = skeleton.bones.flatMap((bone, index) => {
    if (!used[index]) return [];
    const inverse = skeleton.boneInverses[index];
    if (!inverse) throw new Error("Character skin bind data is missing");
    return [{ bone, inverse, index }];
  });
  if (retained.length > 128)
    throw new Error("Character skin needs at most 128 weighted or attachment joints");
  if (retained.length === skeleton.bones.length) return;
  const remap = new Uint16Array(skeleton.bones.length);
  for (const [index, previous] of retained.entries()) remap[previous.index] = index;
  for (const joints of attributes) {
    // The decoder initializes unused influence slots to zero, which always remaps to zero.
    for (let index = 0; index < joints.array.length; index++)
      joints.array[index] = remap[joints.array[index] ?? 0] ?? 0;
    joints.needsUpdate = true;
  }
  skeleton.bones = retained.map(({ bone }) => bone);
  skeleton.boneInverses = retained.map(({ inverse }) => inverse);
  skeleton.init();
};

/** Read the paired glTF influence sets before remapping a part to the actor's skeleton. */
export const characterPartSkin = (geometry: BufferGeometry) => {
  if (Object.keys(geometry.morphAttributes).length)
    throw new Error("Character part morphs must be resolved before publication");
  const position = geometry.getAttribute("position"),
    joints = geometry.getAttribute("skinIndex"),
    weights = geometry.getAttribute("skinWeight");
  if (!position || !joints || !weights)
    throw new Error("Character part skin data is missing");
  const extraJoints = geometry.getAttribute("joints_1"),
    extraWeights = geometry.getAttribute("weights_1");
  if (!!extraJoints !== !!extraWeights)
    throw new Error("Character part additional skin data is incomplete");
  if (
    joints.itemSize !== 4 ||
    weights.itemSize !== 4 ||
    joints.count !== position.count ||
    weights.count !== position.count ||
    (extraJoints &&
      (extraJoints.itemSize !== 4 || extraJoints.count !== position.count)) ||
    (extraWeights &&
      (extraWeights.itemSize !== 4 || extraWeights.count !== position.count))
  )
    throw new Error("Character part skin attributes do not match its vertices");
  const primary = { joints, weights };
  return extraJoints && extraWeights
    ? ([primary, { joints: extraJoints, weights: extraWeights }] as const)
    : ([primary] as const);
};

/** All weighted joints must decode the same source space. Only the renderer has the actor's rest pose. */
export const characterPartBindTransform = (
  source: Skeleton,
  inverse: Matrix4,
  weighted: ReadonlySet<number> | ReadonlyMap<number, number>,
  target?: Skeleton,
) => {
  const identity = new Matrix4();
  let decode: Matrix4 | undefined;
  for (const [joint, targetIndex] of weighted.entries()) {
    const bone = source.bones[joint],
      sourceBind = source.boneInverses[joint];
    if (!bone || !sourceBind) throw new Error("Character part bind data is missing");
    const rest = new Matrix4().multiplyMatrices(inverse, bone.matrixWorld);
    if (target) {
      const bind = target.boneInverses[targetIndex];
      if (!bind) throw new Error("Character part bind data is missing");
      if (!nearMatrix(rest.clone().multiply(bind), identity))
        throw new Error("Character part does not match the canonical rest pose");
    }
    const matrix = rest.multiply(sourceBind);
    if (decode && !nearMatrix(decode, matrix))
      throw new Error("Character part bind transforms are inconsistent");
    decode = matrix;
  }
  const determinant = decode?.determinant() ?? 0;
  if (!decode || !Number.isFinite(determinant) || determinant <= 0)
    throw new Error("Character part needs a valid oriented bind transform");
  return decode;
};

/**
 * Decode a rest-posed part into actor-local bind space and remap its joint indices.
 * A shared canonical rig can then animate separately downloaded outfit pieces.
 * The caller owns the returned geometry; source geometry and inverse binds stay immutable.
 */
export const characterPartGeometry = (
  source: SkinnedMesh,
  modelRoot: Object3D,
  skeleton: Skeleton,
  usedJoints?: Set<number>,
) => {
  const [primary, additional] = characterPartSkin(source.geometry);
  modelRoot.parent?.updateWorldMatrix(true, false);
  modelRoot.updateMatrixWorld(true);
  const inverse = modelRoot.matrixWorld.clone().invert();
  const targetIndices = new Map(
    skeleton.bones.map((bone, index) => [bone.name, index]),
  );
  // Choose one index width for the entire rig so its garment buffers can batch.
  // Joint indices are unnormalized and include zero, so 256 joints fit in one byte.
  const JointArray = skeleton.bones.length <= 256 ? Uint8Array : Uint16Array;
  const used = new Map<number, number>();
  const remap = ({ joints, weights }: typeof primary) => {
    const indices = new JointArray(joints.count * 4);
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
    return indices;
  };
  const indices = remap(primary);
  const extraIndices = additional && remap(additional);
  const decode = characterPartBindTransform(source.skeleton, inverse, used, skeleton);
  const geometry = source.geometry.clone();
  try {
    packCharacterPartLabels(geometry);
  } catch (error) {
    geometry.dispose();
    throw error;
  }
  // Quantized normalized positions cannot hold physical coordinates outside [-1, 1].
  geometry.setAttribute(
    "position",
    new BufferAttribute(packedFloats(geometry.getAttribute("position"), 3), 3),
  );
  geometry.setAttribute("skinIndex", new BufferAttribute(indices, 4));
  if (extraIndices && additional) {
    geometry.setAttribute("skinIndex1", new BufferAttribute(extraIndices, 4));
    geometry.setAttribute("skinWeight1", additional.weights.clone());
    geometry.deleteAttribute("joints_1");
    geometry.deleteAttribute("weights_1");
  }
  geometry.applyMatrix4(decode);
  geometry.computeBoundingBox();
  geometry.computeBoundingSphere();
  // Reuse the decode's joint map instead of rescanning every influence when allocating the skin palette.
  for (const target of used.values()) usedJoints?.add(target);
  return geometry;
};

const partLabels = [
  ["_surface", "surface", 8],
  ["_body_region", "body coverage label", 7],
  ["_dye_channel", "dye channel", characterMaterials.length],
  ["_dye_region", "cloth region", 7],
] as const;

/** Validate vertex labels on owned geometry at import and render time, packing compatible parts for batching. */
export const packCharacterPartLabels = (geometry: BufferGeometry) => {
  const count = geometry.getAttribute("position").count;
  const floor = geometry.getAttribute("_cloth_floor");
  if (floor) {
    let valid = floor.itemSize === 1 && floor.count === count;
    for (let index = 0; valid && index < floor.count; index++) {
      const value = floor.getX(index);
      valid = Number.isFinite(value) && value >= 0 && value <= 0.05;
    }
    if (!valid) throw new Error("Cloth floor contacts need bounded local clearances");
  }
  for (const [name, label, maximum] of partLabels) {
    const attribute = geometry.getAttribute(name);
    if (!attribute) continue;
    if (attribute.itemSize !== 1 || attribute.count !== count)
      throw new Error(
        `Character attributes must label each model vertex with one ${label}.`,
      );
    const values = new Uint8Array(count);
    for (let vertex = 0; vertex < count; vertex++) {
      const value = attribute.getX(vertex);
      if (!Number.isInteger(value) || value < 0 || value > maximum)
        throw new Error(
          `The model has an invalid ${label}. Character part labels must contain bounded integer codes.`,
        );
      values[vertex] = value;
    }
    geometry.setAttribute(name, new BufferAttribute(values, 1));
  }
  // Explicit and inherited dye regions share the same batch layout and colour semantics.
  const bodyRegion = geometry.getAttribute("_body_region");
  if (bodyRegion && !geometry.hasAttribute("_dye_region"))
    geometry.setAttribute("_dye_region", bodyRegion);
};

const nearMatrix = (a: Matrix4, b: Matrix4) =>
  a.elements.every(
    (value, index) => Math.abs(value - (b.elements[index] ?? 0)) <= 1e-4,
  );

/** Share the center of a long hem between both thighs so a wide stride cannot pull one edge across the entire opening. */
export const blendCharacterHem = (
  geometry: BufferGeometry,
  skeleton: Skeleton,
  used: Set<number>,
) => {
  const base = skeleton.bones.findIndex((bone) => bone.name === "base"),
    left = skeleton.bones.findIndex((bone) => bone.name === "leg-1"),
    right = skeleton.bones.findIndex((bone) => bone.name === "leg1");
  if (base < 0 || left < 0 || right < 0) return;
  const position = geometry.getAttribute("position"),
    joints = geometry.getAttribute("skinIndex"),
    weights = geometry.getAttribute("skinWeight"),
    extra = geometry.getAttribute("skinWeight1");
  // Work in decoded rig space. Fade out at the side seams and waistband.
  const halfWidth = 0.23;
  vertices: for (let i = 0; i < position.count; i++) {
    const x = position.getX(i) / halfWidth,
      y = position.getY(i);
    if (Math.abs(x) >= 1 || y >= 0.96) continue;
    let a = 0,
      b = 0;
    for (let j = 0; j < 4; j++) {
      // Preserve separately controlled panels and any extended skin.
      if (extra?.getComponent(i, j)) continue vertices;
      const weight = weights.getComponent(i, j);
      if (!weight) continue;
      const joint = joints.getComponent(i, j);
      if (joint === left) a += weight;
      else if (joint === right) b += weight;
      else if (joint !== base) continue vertices;
    }
    const blend = (1 - Math.abs(x)) ** 2 * Math.min(1, (0.96 - y) / 0.32);
    a += ((1 - x) * 0.5 - a) * blend;
    b += ((1 + x) * 0.5 - b) * blend;
    joints.setXYZW(i, base, left, right, 0);
    weights.setXYZW(i, Math.max(0, 1 - a - b), a, b, 0);
    used.add(base).add(left).add(right);
  }
};

/** Decode packed components, reusing contiguous floats. Pass an owned attribute before mutating the result. */
export const packedFloats = (
  source: BufferAttribute | InterleavedBufferAttribute,
  size: 2 | 3,
) => {
  if (
    source instanceof BufferAttribute &&
    source.array instanceof Float32Array &&
    !source.normalized &&
    source.itemSize === size
  )
    return source.array;
  const values = new Float32Array(source.count * size);
  for (let i = 0; i < source.count; i++) {
    values[size * i] = source.getX(i);
    values[size * i + 1] = source.getY(i);
    if (size === 3) values[size * i + 2] = source.getZ(i);
  }
  return values;
};
