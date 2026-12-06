import {
  type AnimationClip,
  AnimationMixer,
  Box3,
  DataTexture,
  FloatType,
  LoopOnce,
  Matrix4,
  RGBAFormat,
  Vector3,
} from "three";
import {
  characterEquipmentSockets,
  restoreCharacterEquipment,
  sampleCharacterEquipment,
} from "@/libs/rendering/world3d/characterEquipment";
import type { createCharacterModel } from "@/libs/rendering/world3d/characterModel";
import { createWorldShadowBounds } from "@/libs/rendering/world3d/shadowBounds";

/** Sample a character rig once; crowd instances read independent clip times from one immutable GPU bone table. */
export const createCharacterPoseAtlas = (
  model: Pick<ReturnType<typeof createCharacterModel>, "root" | "skeleton">,
  clips: readonly AnimationClip[],
) => {
  const sockets = characterEquipmentSockets(model.root),
    attachments = new Map(
      sockets.map((socket, index) => [socket, model.skeleton.bones.length + index]),
    ),
    width = (model.skeleton.bones.length + sockets.length) * 4,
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
    const intervals = Math.ceil(clip.duration * 60);
    if (intervals > 2047) throw new Error("Crowd motion table exceeds its GPU budget");
    // Match authored float32 precision to avoid duplicate rows; retain turning points and the exact clip end.
    const times = new Set(
      Array.from({ length: intervals + 1 }, (_, i) =>
        i === intervals ? clip.duration : Math.fround((i / intervals) * clip.duration),
      ),
    );
    for (const track of clip.tracks)
      for (const time of track.times) {
        if (!Number.isFinite(time) || time < 0 || time > clip.duration)
          throw new Error("Crowd motion has invalid key times");
        times.add(time);
        if (times.size > 2048)
          throw new Error("Crowd motion table exceeds its GPU budget");
      }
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
  model.root.updateMatrixWorld(true);
  const inverseRoot = model.root.matrixWorld.clone().invert(),
    matrix = new Matrix4();
  const socketInverses = sockets.map((socket) =>
    socket.matrixWorld.clone().premultiply(inverseRoot).invert(),
  );
  try {
    for (const clip of clips) {
      const definition = definitions.get(clip.name);
      if (!definition) throw new Error("Crowd motion is unavailable");
      const action = mixer.clipAction(clip);
      action.reset().setLoop(LoopOnce, 1);
      action.clampWhenFinished = true;
      action.play();
      for (const [frame, time] of definition.times.entries()) {
        mixer.setTime(time);
        sampleCharacterEquipment(model.root, mixer, clip, time);
        model.root.updateMatrixWorld(true);
        model.skeleton.update();
        const matrices = model.skeleton.boneMatrices;
        if (!matrices) throw new Error("Crowd rig has no bone matrices");
        for (let bone = 0; bone < model.skeleton.bones.length; bone++)
          matrix
            .fromArray(matrices, bone * 16)
            .premultiply(inverseRoot)
            .toArray(data, (definition.first + frame) * width * 4 + bone * 16);
        for (const [index, socket] of sockets.entries())
          matrix
            .copy(socket.matrixWorld)
            .premultiply(inverseRoot)
            .multiply(socketInverses[index]!)
            .toArray(
              data,
              (definition.first + frame) * width * 4 +
                (model.skeleton.bones.length + index) * 16,
            );
        bounds.union(measure(model.root).applyMatrix4(inverseRoot));
      }
      mixer.stopAllAction();
      restoreCharacterEquipment(model.root);
    }
  } finally {
    mixer.stopAllAction();
    mixer.uncacheRoot(model.root);
    restoreCharacterEquipment(model.root);
    model.root.updateMatrixWorld(true);
    model.skeleton.update();
  }
  if (bounds.isEmpty() || data.some((value) => !Number.isFinite(value)))
    throw new Error("Crowd motion has invalid geometry or joint transforms");
  const texture = new DataTexture(data, width, height, RGBAFormat, FloatType);
  texture.needsUpdate = true;
  return {
    texture,
    attachments,
    bounds,
    dispose: () => texture.dispose(),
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
