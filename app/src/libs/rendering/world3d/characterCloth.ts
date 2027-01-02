import type {
  AnimationClip,
  BufferGeometry,
  Object3D,
  Skeleton,
  SkinnedMesh,
} from "three";
import { Bone, MathUtils, Matrix4, Quaternion, Vector3 } from "three";
import { createCharacterClothContacts } from "@/libs/rendering/world3d/characterClothContacts";
import { createCharacterClothSimulation } from "@/libs/rendering/world3d/characterClothSimulation";
import { canonicalJson } from "@/utils/canonicalJson";
import { characterClothValidator } from "@/validators/characterModel";

const cloth = new WeakMap<Object3D, ClothState>();
const down = new Vector3(0, -1, 0);
const swayAxis = new Vector3(0, 0, 1);

/** Append declared garment joints to an owned rig; leased source bones and ordinary attachments stay unchanged. */
export const extendCharacterClothRig = (
  root: Object3D,
  bones: Bone[],
  pieces: readonly { meshes: readonly SkinnedMesh[] }[],
) => {
  const byName = new Map(bones.map((bone) => [bone.name, bone]));
  const controllers = new Set<Bone>();
  const add = (source: Object3D, active = new Set<Object3D>()): Bone => {
    const settings = readCharacterClothSettings(source);
    const existing = byName.get(source.name);
    if (existing) {
      const previous = readCharacterClothSettings(existing);
      if (
        existing.parent?.name !== source.parent?.name ||
        !existing.position.equals(source.position) ||
        !existing.quaternion.equals(source.quaternion) ||
        !existing.scale.equals(source.scale) ||
        !!previous.visibilityOnly !== !!settings.visibilityOnly ||
        // Baked controls share a trajectory; each garment can retain its own unused contact bounds.
        (!(previous.animationOnly && settings.animationOnly) &&
          canonicalJson(previous) !== canonicalJson(settings))
      )
        throw new Error("Cloth joints must have unique, consistent definitions");
      controllers.add(existing);
      return existing;
    }
    if (active.has(source) || active.size >= 32 || !source.parent)
      throw new Error("Cloth needs a bounded chain attached to the character rig");
    active.add(source);
    const parent =
      byName.get(source.parent.name) ??
      (source.parent.userData.characterCloth ? add(source.parent, active) : undefined);
    // Keep parent/controller nodes for animation; the assembled skin retains at most 128 GPU joints.
    if (!parent || bones.length >= 256)
      throw new Error(
        "Cloth needs an available parent and at most 256 hierarchy joints",
      );
    const bone = new Bone();
    bone.name = source.name;
    bone.position.copy(source.position);
    bone.quaternion.copy(source.quaternion);
    bone.scale.copy(source.scale);
    bone.userData.characterCloth = settings;
    parent.add(bone);
    bones.push(bone);
    byName.set(bone.name, bone);
    controllers.add(bone);
    active.delete(source);
    return bone;
  };
  for (const bone of bones)
    if (bone.userData.characterCloth) {
      readCharacterClothSettings(bone);
      controllers.add(bone);
    }
  for (const piece of pieces)
    for (const mesh of piece.meshes)
      for (const bone of mesh.skeleton.bones)
        if (bone.userData.characterCloth) add(bone);
  if (bones.length > 256) throw new Error("Cloth needs at most 256 hierarchy joints");
  if (!controllers.size) return [];
  root.updateMatrixWorld(true);
  const depth = (bone: Object3D) => {
    let value = 0;
    for (let parent = bone.parent; parent; parent = parent.parent) value++;
    return value;
  };
  return [...controllers].sort((a, b) => depth(a) - depth(b));
};

/** Own rest transforms and reusable scratch values for explicit-time cloth sampling. */
export const configureCharacterCloth = (
  root: Object3D,
  bones: readonly Bone[],
  body: readonly { geometry: BufferGeometry; skeleton: Skeleton }[] = [],
  fabric: readonly SkinnedMesh[] = [],
) => {
  bones = bones.filter((bone) => !readCharacterClothSettings(bone).animationOnly);
  if (!bones.length) return () => {};
  root.updateMatrixWorld(true);
  const state: ClothState = {
    contacts: bones.some((bone) => readCharacterClothSettings(bone).collideWithBody)
      ? createCharacterClothContacts(root, body)
      : undefined,
    joints: bones.map((bone) => {
      const settings = readCharacterClothSettings(bone);
      return {
        bone,
        rest: bone.quaternion.clone(),
        position: bone.position.clone(),
        settings,
        support: new Float32Array(settings.support?.flat() ?? [0, -settings.length, 0]),
        phase: bone.position.x * 2.7 + bone.position.z * 1.3,
      };
    }),
    parent: new Quaternion(),
    rotation: new Quaternion(),
    wave: new Quaternion(),
    axis: new Vector3(),
    direction: new Vector3(),
    pivot: new Vector3(),
    end: new Vector3(),
    scale: new Vector3(),
    inverse: new Matrix4(),
  };
  if (state.contacts)
    state.simulation = createCharacterClothSimulation(
      root,
      state.joints.filter((joint) => joint.settings.collideWithBody),
      state.contacts,
      fabric,
    );
  cloth.set(root, state);
  return () => {
    state.simulation?.dispose();
    restoreCharacterCloth(root);
    cloth.delete(root);
  };
};

/** Prepare garment motion before making an actor or optional action available to the scene. */
export const prepareCharacterCloth = (
  root: Object3D,
  clips: readonly AnimationClip[],
) => cloth.get(root)?.simulation?.prepare(clips) ?? Promise.resolve();

/** Keep a ready actor visible until a replacement garment trajectory is complete. */
export const isCharacterClothReady = (root: Object3D, clip: AnimationClip) =>
  cloth.get(root)?.simulation?.ready(clip) ?? true;

/** Restore secondary joints before another pose or backwards seek, without changing body animation. */
export const restoreCharacterCloth = (root: Object3D) => {
  for (const { bone, rest, position } of cloth.get(root)?.joints ?? []) {
    bone.quaternion.copy(rest);
    bone.position.copy(position);
  }
};

/** Sample gentle cloth sway and gravity settling from clip time; crowds bake the same joints into their pose table. */
export const sampleCharacterCloth = (
  root: Object3D,
  clip: AnimationClip,
  seconds: number,
  secondary?: AnimationClip,
  weight = 0,
) => {
  const state = cloth.get(root);
  if (!state) return;
  restoreCharacterCloth(root);
  root.updateMatrixWorld(true);
  const time = Number.isFinite(seconds) ? Math.max(0, seconds) : 0,
    duration = Math.max(0.001, clip.duration),
    settling =
      clip.name === "die"
        ? MathUtils.smoothstep(Math.min(1, time / duration), 0.15, 0.9)
        : 0,
    phase = ((time % duration) / duration) * Math.PI * 2,
    ground = state.pivot.setFromMatrixPosition(root.matrixWorld).y;
  for (const joint of state.joints) {
    const { bone, rest, settings, support, phase: offset } = joint;
    if (settings.collideWithBody) continue;
    const parent = bone.parent;
    if (!parent) continue;
    parent.getWorldQuaternion(state.parent).invert();
    state.axis.copy(down).applyQuaternion(rest);
    state.direction.copy(down).applyQuaternion(state.parent);
    state.rotation.setFromUnitVectors(state.axis, state.direction);
    // Fitted sleeves can retain the animated limb orientation while their contacts still clear the floor.
    const bend =
      (0.1 + settling * 0.9) * (1 - settings.stiffness * 0.75) * settings.gravity;
    state.rotation.slerp(state.wave.identity(), 1 - bend);
    bone.quaternion.copy(state.rotation).multiply(rest);
    state.wave.setFromAxisAngle(
      swayAxis,
      Math.sin(phase + offset) * settings.sway * (1 - settling),
    );
    bone.quaternion.multiply(state.wave);
    bone.updateMatrixWorld(true);
    state.pivot.setFromMatrixPosition(bone.matrixWorld);
    const clearance =
      ground + settings.radius * state.scale.setFromMatrixScale(root.matrixWorld).y;
    const matrix = bone.matrixWorld.elements;
    let minimum = Infinity;
    for (let i = 0; i < support.length; i += 3)
      minimum = Math.min(
        minimum,
        support[i]! * matrix[1]! +
          support[i + 1]! * matrix[5]! +
          support[i + 2]! * matrix[9]! +
          matrix[13]!,
      );
    if (minimum < clearance) {
      // Authored support points include fabric width; a link tip alone can leave a folded corner underground.
      state.inverse.copy(parent.matrixWorld).invert();
      state.end
        .copy(state.pivot)
        .setY(state.pivot.y + clearance - minimum)
        .applyMatrix4(state.inverse);
      bone.position.copy(state.end);
      bone.updateMatrixWorld(true);
    }
  }
  state.simulation?.sample(clip, seconds, secondary, weight);
};

/** Use the same reserved names and uniform link scale during publication and actor assembly. */
export const readCharacterClothSettings = (bone: Object3D) => {
  if (!/^cloth_[a-z0-9_]{1,48}$/.test(bone.name))
    throw new Error("Secondary cloth joints need reserved cloth names");
  if (
    !bone.position.toArray().every(Number.isFinite) ||
    !bone.quaternion.toArray().every(Number.isFinite) ||
    Math.abs(bone.quaternion.lengthSq() - 1) > 1e-4 ||
    !bone.scale.toArray().every((value) => Number.isFinite(value) && value > 0) ||
    Math.abs(bone.scale.x - bone.scale.y) > 1e-6 ||
    Math.abs(bone.scale.x - bone.scale.z) > 1e-6
  )
    throw new Error("Secondary cloth joints need a positive uniform scale");
  return characterClothValidator.parse(bone.userData.characterCloth);
};

type ClothState = {
  contacts?: ReturnType<typeof createCharacterClothContacts>;
  simulation?: ReturnType<typeof createCharacterClothSimulation>;
  joints: {
    bone: Bone;
    rest: Quaternion;
    position: Vector3;
    settings: ReturnType<typeof readCharacterClothSettings>;
    support: Float32Array;
    phase: number;
  }[];
  parent: Quaternion;
  rotation: Quaternion;
  wave: Quaternion;
  axis: Vector3;
  direction: Vector3;
  pivot: Vector3;
  end: Vector3;
  scale: Vector3;
  inverse: Matrix4;
};
