import type {
  AnimationClip,
  AnimationMixer,
  Bone,
  BufferGeometry,
  Object3D,
  Skeleton,
  SkinnedMesh,
} from "three";
import {
  Box3,
  BufferAttribute,
  Group,
  Matrix3,
  Matrix4,
  Mesh,
  Quaternion,
  Vector3,
} from "three";
import {
  configureCharacterCloth,
  restoreCharacterCloth,
  sampleCharacterCloth,
} from "@/libs/rendering/world3d/characterCloth";

const equipment = new WeakMap<Object3D, EquipmentState>();
const up = new Vector3(0, 1, 0);

/** Retain fitted sockets and solid geometry for deterministic, actor-owned equipment drops. */
export const configureCharacterEquipment = (
  root: Object3D,
  sockets: readonly Object3D[],
  cloth: readonly Bone[] = [],
  body: readonly { geometry: BufferGeometry; skeleton: Skeleton }[] = [],
  fabric: readonly SkinnedMesh[] = [],
  clothRoots?: ReadonlyMap<Object3D, readonly Bone[]>,
) => {
  const releaseCloth = configureCharacterCloth(root, cloth, body, fabric);
  if (!sockets.length) return releaseCloth;
  root.updateMatrixWorld(true);
  const states: HeldEquipment[] = [];
  for (const socket of sockets) {
    const parent = socket.parent;
    if (!parent) throw new Error("Dropped equipment needs an attachment joint");
    const inverse = socket.matrixWorld.clone().invert(),
      values: number[] = [],
      transform = new Matrix4(),
      normalMatrix = new Matrix3(),
      point = new Vector3(),
      normal = new Vector3(1, 0, 0);
    let largest = 0;
    socket.traverseVisible((mesh) => {
      if (!(mesh instanceof Mesh)) return;
      const materials = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
      // Rising energy is not a solid collider and must not choose a torch's landing plane.
      if (materials.some((material) => material.userData.characterFlame)) return;
      const positions = mesh.geometry.getAttribute("position");
      transform.multiplyMatrices(inverse, mesh.matrixWorld);
      for (let i = 0; i < positions.count; i++) {
        point.fromBufferAttribute(positions, i).applyMatrix4(transform);
        values.push(point.x, point.y, point.z);
      }
      if (!mesh.geometry.boundingBox) mesh.geometry.computeBoundingBox();
      const size = mesh.geometry.boundingBox?.getSize(point);
      if (!size) return;
      const scale = new Vector3().setFromMatrixScale(transform),
        extents = [size.x * scale.x, size.y * scale.y, size.z * scale.z],
        thin = extents.indexOf(Math.min(...extents)),
        area = extents.reduce(
          (value, extent, axis) => (axis === thin ? value : value * extent),
          1,
        );
      if (area > largest) {
        largest = area;
        normal
          .set(thin === 0 ? 1 : 0, thin === 1 ? 1 : 0, thin === 2 ? 1 : 0)
          .applyNormalMatrix(normalMatrix.getNormalMatrix(transform));
      }
    });
    const followers = clothRoots?.get(socket);
    if (followers?.length && !values.length)
      throw new Error("Equipment cloth needs solid attachment geometry");
    let followerFrame: Group | undefined;
    if (followers?.length) {
      if (followers.some((bone) => bone.parent !== parent))
        throw new Error("Equipment cloth must share its attachment joint");
      // Animation tracks keep their local values; one identity frame follows the released socket.
      followerFrame = new Group();
      followerFrame.matrixAutoUpdate = false;
      parent.add(followerFrame);
      followerFrame.add(...followers);
    }
    if (values.length)
      states.push({
        socket,
        parent,
        local: socket.matrix.clone(),
        points: new Float32Array(values),
        normal,
        ...(followerFrame
          ? { followerFrame, inverseLocal: socket.matrix.clone().invert() }
          : {}),
      });
  }
  if (states.length)
    equipment.set(root, {
      states,
      frames: new WeakMap(),
      matrix: new Matrix4(),
      quaternion: new Quaternion(),
      position: new Vector3(),
    });
  return () => {
    restoreCharacterEquipment(root);
    for (const state of states) {
      if (!state.followerFrame) continue;
      state.parent.add(...state.followerFrame.children);
      state.followerFrame.removeFromParent();
    }
    equipment.delete(root);
    releaseCloth();
  };
};

/** Expose socket identities so crowds can store one rigid pose matrix per dropped object, without changing the body rig. */
export const characterEquipmentSockets = (root: Object3D) =>
  equipment.get(root)?.states.map((state) => state.socket) ?? [];

/** Return equipment to its fitted joint before a different motion or a backwards seek. */
export const restoreCharacterEquipment = (root: Object3D) => {
  restoreCharacterCloth(root);
  for (const state of equipment.get(root)?.states ?? []) {
    if (state.followerFrame) {
      state.followerFrame.matrix.identity();
      state.followerFrame.matrixWorldNeedsUpdate = true;
    }
    if (state.socket.parent === state.parent) continue;
    state.parent.add(state.socket);
    state.socket.matrix
      .copy(state.local)
      .decompose(state.socket.position, state.socket.quaternion, state.socket.scale);
    state.socket.matrixWorldNeedsUpdate = true;
  }
};

/** Sample held equipment and cloth from one explicit clock, shared by portraits, actors and crowd baking. */
export const sampleCharacterEquipment = (
  root: Object3D,
  mixer: AnimationMixer,
  clip: AnimationClip,
  seconds: number,
) => {
  sampleHeldEquipment(root, mixer, clip, seconds);
  sampleCharacterCloth(root, clip, seconds);
};

/** Retain authored joint momentum and a solid landing without advancing the caller's clip clock. */
const sampleHeldEquipment = (
  root: Object3D,
  mixer: AnimationMixer,
  clip: AnimationClip,
  seconds: number,
) => {
  const held = equipment.get(root);
  if (!held) return;
  const release = clip.duration * 0.22,
    time = Number.isFinite(seconds) ? Math.max(0, seconds) : 0;
  if (clip.name !== "die" || time < release) {
    restoreCharacterEquipment(root);
    return;
  }
  let frames = held.frames.get(clip);
  if (!frames) {
    // Probe the authored hand at release once. Restoring explicit time also supports a first draw at the final pose.
    const action = mixer.clipAction(clip),
      at = mixer.time,
      interval = Math.min(0.025, clip.duration * 0.02);
    action.enabled = true;
    action.paused = false;
    mixer.setTime(release - interval);
    root.updateMatrixWorld(true);
    const beforeInverse = root.matrixWorld.clone().invert();
    const before = held.states.map((state) =>
      new Vector3().setFromMatrixPosition(
        new Matrix4()
          .multiplyMatrices(beforeInverse, state.parent.matrixWorld)
          .multiply(state.local),
      ),
    );
    let landingJoints: Vector3[] | undefined;
    if (
      held.states.some(
        ({ parent }) => parent.name !== "hand_r" && parent.name !== "hand_l",
      )
    ) {
      mixer.setTime(clip.duration);
      root.updateMatrixWorld(true);
      const inverse = root.matrixWorld.clone().invert();
      landingJoints = held.states.map(({ parent }) =>
        new Vector3().setFromMatrixPosition(parent.matrixWorld).applyMatrix4(inverse),
      );
      action.enabled = true;
      action.paused = false;
    }
    mixer.setTime(release);
    root.updateMatrixWorld(true);
    const inverse = root.matrixWorld.clone().invert();
    frames = held.states.map((state, index) => {
      const start = new Matrix4()
          .multiplyMatrices(inverse, state.parent.matrixWorld)
          .multiply(state.local),
        position = new Vector3(),
        rotation = new Quaternion(),
        scale = new Vector3();
      start.decompose(position, rotation, scale);
      // Retain authored hand momentum, bounded so a short release never sends equipment across the arena.
      const velocity = position
        .clone()
        .sub(before[index]!)
        .divideScalar(interval)
        .clampLength(0, 2);
      const normal = state.normal.clone().applyQuaternion(rotation);
      if (normal.y < 0) normal.negate();
      const resting = new Quaternion()
        .setFromUnitVectors(normal, up)
        .multiply(rotation);
      held.matrix.makeRotationFromQuaternion(resting).scale(scale);
      const floor = 0.01 - minimumEquipmentY(state.points, held.matrix),
        fallTime =
          (velocity.y +
            Math.sqrt(
              velocity.y * velocity.y + 2 * 9.81 * Math.max(0.01, position.y - floor),
            )) /
          9.81,
        duration = Math.max(
          0.001,
          Math.min(0.8, clip.duration - release, Math.max(0.18, fallTime)),
        ),
        // The fall settles within the death cue, including a high release or a short clip.
        gravity = Math.max(
          0.001,
          (2 * (position.y + velocity.y * duration - floor)) / (duration * duration),
        );
      // Land beside the joint's final pose so the falling figure cannot land on a loose accessory.
      if (state.parent.name !== "hand_r" && state.parent.name !== "hand_l") {
        const width = new Box3()
          .setFromBufferAttribute(new BufferAttribute(state.points, 3))
          .applyMatrix4(held.matrix)
          .getSize(new Vector3()).x;
        const target = (landingJoints?.[index]?.x ?? position.x) + width / 2 + 0.25;
        velocity.x = Math.max(velocity.x, (target - position.x) / duration);
      }
      return { position, rotation, resting, scale, duration, floor, velocity, gravity };
    });
    held.frames.set(clip, frames);
    action.enabled = true;
    action.paused = false;
    mixer.setTime(at);
  }
  for (const [index, state] of held.states.entries()) {
    const frame = frames[index];
    if (!frame) continue;
    const elapsed = Math.min(time - release, frame.duration),
      progress = elapsed / frame.duration;
    held.quaternion.slerpQuaternions(
      frame.rotation,
      frame.resting,
      progress * progress * (3 - 2 * progress),
    );
    held.matrix.makeRotationFromQuaternion(held.quaternion).scale(frame.scale);
    held.position.copy(frame.position).addScaledVector(frame.velocity, elapsed);
    held.position.y = Math.max(
      held.position.y - 0.5 * frame.gravity * elapsed * elapsed,
      progress === 1
        ? frame.floor
        : 0.01 - minimumEquipmentY(state.points, held.matrix),
    );
    if (state.socket.parent !== root) root.add(state.socket);
    state.socket.position.copy(held.position);
    state.socket.quaternion.copy(held.quaternion);
    state.socket.scale.copy(frame.scale);
    state.socket.updateMatrix();
    if (state.followerFrame && state.inverseLocal) {
      // Release probing restores the mixer clock before the caller refreshes this branch.
      state.parent.updateWorldMatrix(true, false);
      state.socket.updateWorldMatrix(true, false);
      held.matrix
        .copy(state.parent.matrixWorld)
        .invert()
        .multiply(state.socket.matrixWorld)
        .multiply(state.inverseLocal);
      state.followerFrame.matrix.copy(held.matrix);
      state.followerFrame.matrixWorldNeedsUpdate = true;
    }
  }
};

/** The support height uses actual solid vertices; oversized or diagonal gear must not float above a loose box. */
const minimumEquipmentY = (points: Float32Array, matrix: Matrix4) => {
  const m = matrix.elements;
  let min = Infinity;
  for (let i = 0; i < points.length; i += 3)
    min = Math.min(
      min,
      points[i]! * m[1]! + points[i + 1]! * m[5]! + points[i + 2]! * m[9]!,
    );
  return min;
};

type HeldEquipment = {
  socket: Object3D;
  parent: Object3D;
  local: Matrix4;
  points: Float32Array;
  normal: Vector3;
  followerFrame?: Group;
  inverseLocal?: Matrix4;
};
type DropFrame = {
  position: Vector3;
  rotation: Quaternion;
  resting: Quaternion;
  scale: Vector3;
  duration: number;
  floor: number;
  velocity: Vector3;
  gravity: number;
};
type EquipmentState = {
  states: HeldEquipment[];
  frames: WeakMap<AnimationClip, DropFrame[]>;
  matrix: Matrix4;
  quaternion: Quaternion;
  position: Vector3;
};
