import type {
  AnimationClip,
  AnimationMixer,
  Bone,
  BufferGeometry,
  Object3D,
  Skeleton,
} from "three";
import {
  Box3,
  BufferAttribute,
  Group,
  Matrix3,
  Matrix4,
  Mesh,
  Quaternion,
  SkinnedMesh,
  Vector3,
} from "three";
import {
  configureCharacterCloth,
  readCharacterClothSettings,
  restoreCharacterCloth,
  sampleCharacterCloth,
} from "@/libs/rendering/world3d/characterCloth";
import { applyCharacterBoneTransform } from "@/libs/rendering/world3d/characterSkinning";

const equipment = new WeakMap<Object3D, EquipmentState>();
const up = new Vector3(0, 1, 0);
const fittedRightHand = "hand-1";
/** Map equipment socket names to the corresponding wrists on the fitted skeleton. */
export const fittedHandBones: ReadonlyMap<string, string> = new Map([
  ["hand_r", fittedRightHand],
  ["hand_l", "hand1"],
]);

const handJoints = new Set([...fittedHandBones.keys(), ...fittedHandBones.values()]);
/** Recognize either naming convention when binding equipment to a wrist. */
export const isCharacterHandJoint = (bone: string) => handJoints.has(bone);

/** Locate the throwing wrist on the currently displayed character layout. */
export const characterRightHand = (root: Object3D) =>
  root.getObjectByName("hand_r") ??
  root.getObjectByName(fittedRightHand) ??
  root.getObjectByName("RightHand");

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
  try {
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
        const materials = Array.isArray(mesh.material)
          ? mesh.material
          : [mesh.material];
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
      const followers = clothRoots?.get(socket),
        solidRoots = followers?.filter((bone) => {
          if (!bone.userData.characterCloth?.supportsEquipment) return false;
          return readCharacterClothSettings(bone).supportsEquipment;
        }),
        solidFollowers = solidRoots?.length
          ? solidFollowerGeometry(root, solidRoots)
          : [];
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
          normalArea: largest,
          followers: solidFollowers,
          ...(solidFollowers.length
            ? {
                followerPoints: new Float32Array(
                  values.length +
                    solidFollowers.reduce(
                      (count, follower) => count + follower.vertices.length * 3,
                      0,
                    ),
                ),
              }
            : {}),
          ...(followerFrame
            ? { followerFrame, inverseLocal: socket.matrix.clone().invert() }
            : {}),
        });
    }
  } catch (cause) {
    for (const state of states) restoreEquipmentFollowers(state);
    releaseCloth();
    throw cause;
  }
  if (states.length)
    equipment.set(root, {
      states,
      hasSolidFollowers: states.some((state) => state.followers.length),
      frames: new WeakMap(),
      matrix: new Matrix4(),
      quaternion: new Quaternion(),
      position: new Vector3(),
    });
  return () => {
    restoreCharacterEquipment(root);
    for (const state of states) restoreEquipmentFollowers(state);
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
  secondary?: AnimationClip,
  weight = 0,
) => {
  sampleHeldEquipment(root, mixer, clip, seconds);
  sampleCharacterCloth(root, clip, seconds, secondary, weight);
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
    // Solid followers must be probed in their authored frame, including a different fall after a late seek.
    const hasSolidFollowers = held.hasSolidFollowers;
    if (hasSolidFollowers) restoreCharacterEquipment(root);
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
    if (held.states.some(({ parent }) => !isCharacterHandJoint(parent.name))) {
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
    try {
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
        const support = releasedFollowerSupport(state),
          points = support?.points ?? state.points,
          normal = (support?.normal ?? state.normal).clone().applyQuaternion(rotation);
        if (normal.y < 0) normal.negate();
        const resting = new Quaternion()
          .setFromUnitVectors(normal, up)
          .multiply(rotation);
        held.matrix.makeRotationFromQuaternion(resting).scale(scale);
        const floor = 0.01 - minimumEquipmentProjection(points, held.matrix, 1),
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
        if (isCharacterHandJoint(state.parent.name)) {
          const bounds = new Box3()
            .setFromBufferAttribute(new BufferAttribute(points, 3))
            .applyMatrix4(held.matrix);

          // Keep the near edge of a released weapon outside the fallen shoulders.
          // Bound the lateral impulse for long blades and short drops.
          const side = position.x < 0 ? -1 : 1;
          const edge = side < 0 ? -bounds.max.x : bounds.min.x;
          // Fitted elbows spread on impact. Leave room for the armored cuff
          // and allow the tip of a long weapon to clear it during a short fall.
          const fitted = !fittedHandBones.has(state.parent.name);
          const clearance = fitted ? 0.56 : 0.5;
          const outward = (clearance - edge - side * position.x) / duration;
          velocity.x =
            side * Math.max(side * velocity.x, Math.min(fitted ? 2.8 : 2, outward));
        } else {
          // Custom rigs can release from either side. Clear the landing joint
          // with the nearest edge even when the grip is off centre.
          const joint = landingJoints?.[index]?.x ?? position.x;
          const side = joint < 0 ? -1 : 1;
          // Empty corners of a rotated grip box can push a long prop into the next tile.
          const edge = minimumEquipmentProjection(points, held.matrix, 0, side);
          const outward =
            (Math.abs(joint) + 0.25 - edge - side * position.x) / duration;
          velocity.x = side * Math.max(side * velocity.x, outward);
        }
        return {
          position,
          rotation,
          resting,
          scale,
          duration,
          floor,
          velocity,
          gravity,
        };
      });
    } finally {
      action.enabled = true;
      action.paused = false;
      mixer.setTime(at);
      if (hasSolidFollowers) root.updateMatrixWorld(true);
    }
    held.frames.set(clip, frames);
  }
  let followerSupport: ReturnType<typeof releasedFollowerSupport>[] | undefined;
  if (held.hasSolidFollowers) {
    // Sample continuing baked motion before applying this frame's released transforms.
    for (const state of held.states)
      if (state.followers.length && state.followerFrame) {
        state.followerFrame.matrix.identity();
        state.followerFrame.matrixWorldNeedsUpdate = true;
      }
    root.updateMatrixWorld(true);
    followerSupport = held.states.map((state) => releasedFollowerSupport(state, false));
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
    const support = followerSupport?.[index],
      floor =
        progress === 1 && !support
          ? frame.floor
          : 0.01 -
            minimumEquipmentProjection(support?.points ?? state.points, held.matrix, 1);
    held.position.y =
      progress === 1 && support
        ? floor
        : Math.max(
            held.position.y - 0.5 * frame.gravity * elapsed * elapsed,
            progress === 1 ? frame.floor : floor,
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
const minimumEquipmentProjection = (
  points: Float32Array,
  matrix: Matrix4,
  axis: 0 | 1,
  sign = 1,
) => {
  const m = matrix.elements;
  const x = sign * m[axis],
    y = sign * (axis === 0 ? m[4] : m[5]),
    z = sign * (axis === 0 ? m[8] : m[9]);
  let min = Infinity;
  for (let i = 0; i < points.length; i += 3)
    min = Math.min(min, points[i]! * x + points[i + 1]! * y + points[i + 2]! * z);
  return min;
};

/** Restore source ownership on disposal or a failed setup without leaving detached baked roots. */
const restoreEquipmentFollowers = (state: HeldEquipment) => {
  if (!state.followerFrame) return;
  if (state.followerFrame.children.length)
    state.parent.add(...state.followerFrame.children);
  state.followerFrame.removeFromParent();
};

/** Index only visible solid triangles moved by this socket's baked roots. */
const solidFollowerGeometry = (
  root: Object3D,
  roots: readonly Bone[],
): SolidFollower[] => {
  const meshes: SkinnedMesh[] = [];
  root.traverseVisible((node) => {
    if (node instanceof SkinnedMesh) meshes.push(node);
  });
  return meshes.flatMap((mesh) => {
    const materials = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
    if (materials.some((material) => material.userData.characterFlame)) return [];
    const joints = new Set(
      mesh.skeleton.bones.flatMap((bone, index) => {
        for (let parent: Object3D | null = bone; parent; parent = parent.parent)
          if (roots.includes(parent as Bone)) return [index];
        return [];
      }),
    );
    if (!joints.size) return [];
    const geometry = mesh.geometry,
      influenced = new Set<number>(),
      vertices = new Set<number>(),
      triangles: [number, number, number][] = [];
    for (const suffix of ["", "1"]) {
      const indices = geometry.getAttribute(`skinIndex${suffix}`),
        weights = geometry.getAttribute(`skinWeight${suffix}`);
      if (!indices || !weights) continue;
      for (let vertex = 0; vertex < indices.count; vertex++)
        for (let component = 0; component < weights.itemSize; component++)
          if (
            weights.getComponent(vertex, component) > 0 &&
            joints.has(indices.getComponent(vertex, component))
          )
            influenced.add(vertex);
    }
    const index = geometry.index,
      count = index?.count ?? geometry.getAttribute("position").count;
    for (let offset = 0; offset + 2 < count; offset += 3) {
      const ids: [number, number, number] = [
        index ? index.getX(offset) : offset,
        index ? index.getX(offset + 1) : offset + 1,
        index ? index.getX(offset + 2) : offset + 2,
      ];
      if (!ids.some((vertex) => influenced.has(vertex))) continue;
      triangles.push(ids);
      for (const vertex of ids) vertices.add(vertex);
    }
    return vertices.size ? [{ mesh, vertices: [...vertices], triangles }] : [];
  });
};

/** Choose the landing plane once; moving owned followers retain their current solid support. */
const releasedFollowerSupport = (state: HeldEquipment, choosePlane = true) => {
  if (!state.followers.length) return undefined;
  const inverse = state.parent.matrixWorld.clone().multiply(state.local).invert(),
    values = choosePlane
      ? new Float32Array(state.followerPoints?.length ?? 0)
      : state.followerPoints,
    planes: { normal: Vector3; area: number }[] = [],
    edge = new Vector3(),
    otherEdge = new Vector3(),
    normal = new Vector3(),
    point = new Vector3();
  if (!values) throw new Error("Solid follower support needs retained vertices");
  values.set(state.points);
  let offset = state.points.length;
  for (const { mesh, vertices, triangles } of state.followers) {
    const points = choosePlane ? new Map<number, Vector3>() : undefined;
    for (const vertex of vertices) {
      point.fromBufferAttribute(mesh.geometry.getAttribute("position"), vertex);
      applyCharacterBoneTransform.call(mesh, vertex, point, false);
      point.applyMatrix4(mesh.matrixWorld).applyMatrix4(inverse);
      points?.set(vertex, point.clone());
      values[offset++] = point.x;
      values[offset++] = point.y;
      values[offset++] = point.z;
    }
    if (!points) continue;
    for (const [first, second, third] of triangles) {
      const a = points.get(first),
        b = points.get(second),
        c = points.get(third);
      if (!a || !b || !c)
        throw new Error("Solid follower support needs complete triangles");
      normal.crossVectors(edge.subVectors(b, a), otherEdge.subVectors(c, a));
      const area = normal.length() / 2;
      if (area < 1e-12) continue;
      normal.normalize();
      const plane = planes.find((plane) => Math.abs(plane.normal.dot(normal)) > 0.999);
      if (plane) plane.area += area;
      else planes.push({ normal: normal.clone(), area });
    }
  }
  const largest = planes.reduce(
    (best, plane) => (plane.area > best.area ? plane : best),
    { normal: state.normal, area: state.normalArea },
  );
  return { points: values, normal: largest.normal };
};

type HeldEquipment = {
  socket: Object3D;
  parent: Object3D;
  local: Matrix4;
  points: Float32Array;
  normal: Vector3;
  normalArea: number;
  followers: SolidFollower[];
  followerPoints?: Float32Array;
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
type SolidFollower = {
  mesh: SkinnedMesh;
  vertices: number[];
  triangles: [number, number, number][];
};
type EquipmentState = {
  states: HeldEquipment[];
  hasSolidFollowers: boolean;
  frames: WeakMap<AnimationClip, DropFrame[]>;
  matrix: Matrix4;
  quaternion: Quaternion;
  position: Vector3;
};
