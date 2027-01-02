import {
  type AnimationClip,
  AnimationMixer,
  Bone,
  Box3,
  type BufferGeometry,
  DataTexture,
  FloatType,
  LoopOnce,
  Matrix4,
  type Object3D,
  RGBAFormat,
  type SkinnedMesh,
  Vector3,
  Vector4,
} from "three";
import {
  characterEquipmentSockets,
  characterRightHand,
  restoreCharacterEquipment,
  sampleCharacterEquipment,
} from "@/libs/rendering/world3d/characterEquipment";
import type { createCharacterModel } from "@/libs/rendering/world3d/characterModel";
import { createWorldShadowBounds } from "@/libs/rendering/world3d/shadowBounds";

/** Sample a character rig once; crowd instances read independent clip times from one immutable GPU bone table. */
export const createCharacterPoseAtlas = (
  model: Pick<ReturnType<typeof createCharacterModel>, "root" | "skeleton">,
  clips: readonly AnimationClip[],
  textures = createCharacterPoseTextures(),
  fitted?: {
    sockets: readonly Object3D[];
    drape?: {
      mesh: SkinnedMesh;
      neutral: BufferGeometry;
      hem?: { start: number; count: number };
      start: number;
      count: number;
    };
    pose: (clip: AnimationClip, time: number) => void;
  },
) => {
  const sockets = fitted?.sockets ?? characterEquipmentSockets(model.root),
    attachments = new Map(
      sockets.map((socket, index) => [socket, model.skeleton.bones.length + index]),
    ),
    jointWidth = (model.skeleton.bones.length + sockets.length) * 3,
    drape =
      fitted?.drape &&
      crowdDrape(fitted.drape.mesh, fitted.drape.start, fitted.drape.count, jointWidth),
    width = jointWidth + (drape?.indices.length ?? 0),
    definitions = new Map<
      string,
      { first: number; times: number[]; duration: number }
    >();
  let height = 0;
  for (const clip of clips) {
    if (
      !clip.name ||
      definitions.has(clip.name) ||
      !Number.isFinite(clip.duration) ||
      clip.duration <= 0
    )
      throw new Error("Crowd motions need unique names and finite durations");
    // A float32 clip ending exactly on a 60 Hz tick can round just above
    // it. Keep every authored time and only fill unoccupied grid slots.
    const ticks = Math.round(clip.duration * 60);
    const intervals =
      Math.fround(ticks / 60) === clip.duration ? ticks : Math.ceil(clip.duration * 60);
    if (intervals > 2047) throw new Error("Crowd motion table exceeds its GPU budget");
    const times = new Set([0, clip.duration]);
    for (const track of clip.tracks)
      for (const time of track.times) {
        if (!Number.isFinite(time) || time < 0 || time > clip.duration)
          throw new Error("Crowd motion has invalid key times");
        times.add(time);
        if (times.size > 2048)
          throw new Error("Crowd motion table exceeds its GPU budget");
      }
    const occupied = new Set<number>();
    for (const time of times) {
      const row = Math.round((time / clip.duration) * intervals);
      if (Math.abs((row / intervals) * clip.duration - time) < 1e-6) occupied.add(row);
    }
    for (let i = 1; i < intervals; i++)
      if (!occupied.has(i)) times.add(Math.fround((i / intervals) * clip.duration));
    const ordered = [...times].sort((a, b) => a - b);
    definitions.set(clip.name, {
      first: height,
      times: ordered,
      duration: clip.duration,
    });
    height += ordered.length;
  }
  // WebGL2 guarantees 2048-square textures; cap allocation before sampling untrusted motion durations.
  if (!width || !height || width > 2048 || height > 2048 || width * height > 524288)
    throw new Error("Crowd motion table exceeds its GPU budget");
  const data = new Float32Array(width * height * 4),
    bounds = new Box3(),
    // Unlit attachments do not cast shadows but still need conservative crowd culling bounds.
    measure = createWorldShadowBounds(true),
    mixer = new AnimationMixer(model.root);
  // Socket reference matrices and the geometry copied after baking must share the fitted hand pose.
  restoreCharacterEquipment(model.root);
  if (fitted && clips[0]) fitted.pose(clips[0], 0);
  model.root.updateMatrixWorld(true);
  const inverseRoot = model.root.matrixWorld.clone().invert(),
    matrix = new Matrix4();
  const socketInverses = sockets.map((socket) => ({
    socket,
    inverse: socket.matrixWorld.clone().premultiply(inverseRoot).invert(),
  }));
  try {
    for (const clip of clips) {
      const definition = definitions.get(clip.name);
      if (!definition) throw new Error("Crowd motion is unavailable");
      if (!fitted) {
        const action = mixer.clipAction(clip);
        action.reset().setLoop(LoopOnce, 1);
        action.clampWhenFinished = true;
        action.play();
      }
      for (const [frame, time] of definition.times.entries()) {
        if (fitted) fitted.pose(clip, time);
        else {
          mixer.setTime(time);
          sampleCharacterEquipment(model.root, mixer, clip, time);
        }
        model.root.updateMatrixWorld(true);
        model.skeleton.update();
        const matrices = model.skeleton.boneMatrices;
        if (!matrices) throw new Error("Crowd rig has no bone matrices");
        let offset = (definition.first + frame) * width * 4;
        for (let bone = 0; bone < model.skeleton.bones.length; bone++) {
          matrix.fromArray(matrices, bone * 16).premultiply(inverseRoot);
          writePose(data, offset, matrix);
          offset += 12;
        }
        for (const { socket, inverse } of socketInverses) {
          matrix.copy(socket.matrixWorld).premultiply(inverseRoot).multiply(inverse);
          writePose(data, offset, matrix);
          offset += 12;
        }
        if (drape) {
          // The robe's stride is a single weight. Store it in the first cloak point’s spare component.
          data[offset + 3] = drape.mesh.morphTargetInfluences?.[0] ?? 0;
          matrix.copy(drape.mesh.matrixWorld).premultiply(inverseRoot);
          for (const i of drape.indices) {
            drape.mesh
              .getVertexPosition(i, drape.point)
              .applyMatrix4(matrix)
              .toArray(data, offset);
            bounds.expandByPoint(drape.point);
            offset += 4;
          }
        }
        bounds.union(measure(model.root).applyMatrix4(inverseRoot));
      }
      mixer.stopAllAction();
      restoreCharacterEquipment(model.root);
    }
  } finally {
    mixer.stopAllAction();
    mixer.uncacheRoot(model.root);
    if (fitted && clips[0]) fitted.pose(clips[0], 0);
    restoreCharacterEquipment(model.root);
    model.root.updateMatrixWorld(true);
    model.skeleton.update();
  }
  if (bounds.isEmpty() || data.some((value) => !Number.isFinite(value)))
    throw new Error("Crowd motion has invalid geometry or joint transforms");
  const { texture, dispose } = textures.acquire(data, width, height);
  return {
    texture,
    attachments,
    drape: drape && { mesh: drape.mesh, columns: drape.columns },
    bounds,
    dispose,
    /** Return adjacent rows and their blend, preserving exact loop boundaries and clamped one-shots. */
    sample: (name: string, seconds: number, loop = true, target = new Vector3()) => {
      const clip = definitions.get(name);
      if (!clip) throw new Error("Crowd motion is unavailable");
      const time = Number.isFinite(seconds) ? Math.max(0, seconds) : 0,
        at = loop ? time % clip.duration : Math.min(clip.duration, time);
      if (at === clip.duration) {
        const last = clip.first + clip.times.length - 1;
        return target.set(last, last, 0);
      }
      let lower = 0,
        upper = clip.times.length - 1;
      while (upper - lower > 1) {
        const middle = Math.floor((upper + lower) / 2);
        if ((clip.times[middle] ?? 0) <= at) lower = middle;
        else upper = middle;
      }
      const start = clip.times[lower] ?? 0,
        end = clip.times[upper] ?? clip.duration;
      return target.set(
        clip.first + lower,
        clip.first + upper,
        end > start ? (at - start) / (end - start) : 0,
      );
    },
  };
};

// Seams duplicate positions, but sharing a texel is safe only when the stride
// offset and the joint influences also agree. Zero leaves a vertex on its rig.
const crowdDrape = (mesh: SkinnedMesh, start: number, count: number, first: number) => {
  const geometry = mesh.geometry,
    position = geometry.getAttribute("position");
  const stride = geometry.morphAttributes.position?.[0];
  if (
    !stride ||
    geometry.morphAttributes.position?.length !== 1 ||
    !Number.isInteger(start) ||
    !Number.isInteger(count) ||
    start < 0 ||
    count <= 0 ||
    start + count > position.count
  )
    throw new Error("Missing moving garment");
  const streams = [
    position,
    stride,
    geometry.getAttribute("skinIndex"),
    geometry.getAttribute("skinWeight"),
  ];
  if (geometry.hasAttribute("skinIndex1"))
    streams.push(
      geometry.getAttribute("skinIndex1"),
      geometry.getAttribute("skinWeight1"),
    );
  const byVertex = new Map<string, number>(),
    indices: number[] = [],
    columns = new Uint16Array(position.count);
  for (let i = start; i < start + count; i++) {
    let key = "";
    for (const a of streams)
      for (let k = 0; k < a.itemSize; k++) key += `,${a.getComponent(i, k)}`;
    let column = byVertex.get(key);
    if (column === undefined) {
      column = first + indices.length;
      indices.push(i);
      byVertex.set(key, column);
    }
    columns[i] = column;
  }
  return { mesh, indices, columns, point: new Vector3() };
};

/** Record one live pose per instance. A moving throw has independent stride,
 * release and recovery times, so a table of every combination would grow
 * with the product of those sample counts. The scratch rig is local to the batch. */
export const createLiveCharacterPoses = (
  model: Pick<ReturnType<typeof createCharacterModel>, "root" | "skeleton">,
  capacity: number,
  bounds: Box3,
  sockets: readonly Object3D[] = [],
) => {
  const width = (model.skeleton.bones.length + sockets.length) * 3;
  if (!width || width > 2048 || width * capacity > 524288)
    throw new Error("Live crowd exceeds its GPU budget");
  const data = new Float32Array(width * capacity * 4);
  const texture = new DataTexture(data, width, capacity, RGBAFormat, FloatType);
  const matrix = new Matrix4();
  // Moving mounts are baked into the same actor space as the static meshes.
  if (sockets.length) model.root.updateMatrixWorld(true);
  const mounts = sockets.map((socket) => ({
    socket,
    inverse: socket.matrixWorld.clone().invert(),
  }));
  return {
    texture,
    drape: undefined,
    bounds,
    attachments: new Map(
      sockets.map((socket, index) => [socket, model.skeleton.bones.length + index]),
    ),
    dispose: () => texture.dispose(),
    sample: (
      _clip: string,
      _time: number,
      _loop: boolean,
      row: Vector3,
      index: number,
    ) => {
      model.root.updateMatrixWorld(true);
      model.skeleton.update();
      const poses = model.skeleton.boneMatrices;
      if (!poses) throw new Error("Crowd rig has no bone matrices");
      let offset = index * width * 4;
      for (let bone = 0; bone < model.skeleton.bones.length; bone++) {
        writePose(data, offset, matrix.fromArray(poses, bone * 16));
        offset += 12;
      }
      for (const { socket, inverse } of mounts) {
        writePose(data, offset, matrix.copy(socket.matrixWorld).multiply(inverse));
        offset += 12;
      }
      if (!index) texture.needsUpdate = true;
      return row.set(index, index, 0);
    },
  };
};

/** Project the bind-space wrist or mounted grip through the two poses blended by the instance shader. */
export const bindCrowdHand = (
  model: Pick<ReturnType<typeof createCharacterModel>, "root" | "skeleton">,
  texture: DataTexture,
  grip?: ReturnType<typeof createCharacterModel>["bowGrip"],
) => {
  const hand = grip?.hand ?? characterRightHand(model.root);
  if (!(hand instanceof Bone)) return;
  const joint = model.skeleton.bones.indexOf(hand);
  const inverse = model.skeleton.boneInverses[joint];
  if (!inverse) return;
  const pivot = grip?.pivot;
  const rest = new Vector4(pivot?.x, pivot?.y, pivot?.z, 1).applyMatrix4(
    inverse.clone().invert(),
  );
  const { data, width } = texture.image;
  if (!data) return;
  const row = new Vector4();
  const next = new Vector3();
  const project = (frame: number, position: Vector3) => {
    const offset = frame * width * 4 + joint * 12;
    return position.set(
      row.fromArray(data, offset).dot(rest),
      row.fromArray(data, offset + 4).dot(rest),
      row.fromArray(data, offset + 8).dot(rest),
    );
  };
  return (pose: Vector3, position: Vector3) =>
    project(pose.x, position).lerp(project(pose.y, next), pose.z);
};

// Joint transforms are affine. Each RGBA texel holds one row including translation,
// so crowdBoneFrame can restore the constant fourth row without another fetch.
const writePose = (data: Float32Array, offset: number, matrix: Matrix4) => {
  const e = matrix.elements;
  if (e[3] !== 0 || e[7] !== 0 || e[11] !== 0 || Math.fround(e[15]) !== 1)
    throw new Error("Crowd motion requires affine transforms");
  data[offset] = e[0];
  data[offset + 1] = e[4];
  data[offset + 2] = e[8];
  data[offset + 3] = e[12];
  data[offset + 4] = e[1];
  data[offset + 5] = e[5];
  data[offset + 6] = e[9];
  data[offset + 7] = e[13];
  data[offset + 8] = e[2];
  data[offset + 9] = e[6];
  data[offset + 10] = e[10];
  data[offset + 11] = e[14];
};

/** Share immutable pose pixels within a crowd scene. Different clothes can use the
 * same transforms while retaining their own bounds, socket bindings and clip times. */
export const createCharacterPoseTextures = () => {
  const active = new Set<PoseTexture>();
  const lease = (entry: PoseTexture) => {
    entry.users++;
    let released = false;
    return {
      texture: entry.texture,
      dispose: () => {
        if (released) return;
        released = true;
        if (--entry.users === 0) {
          active.delete(entry);
          entry.texture.dispose();
        }
      },
    };
  };
  return {
    acquire: (data: Float32Array, width: number, height: number) => {
      const words = new Uint32Array(data.buffer, data.byteOffset, data.length);
      for (const entry of active) {
        const image = entry.texture.image;
        if (
          image.width === width &&
          image.height === height &&
          samePixels(entry.words, words)
        )
          return lease(entry);
      }
      const texture = new DataTexture(data, width, height, RGBAFormat, FloatType);
      texture.needsUpdate = true;
      const entry = { texture, words, users: 0 };
      active.add(entry);
      return lease(entry);
    },
  };
};

const samePixels = (a: Uint32Array, b: Uint32Array) => {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false;
  return true;
};

type PoseTexture = { texture: DataTexture; words: Uint32Array; users: number };
