import { AnimationClip } from "three";
import type { GLTF } from "three/addons/loaders/GLTFLoader.js";
import { z } from "zod";
import type { CharacterModelAnimations } from "@/validators/characterModel";
import { characterAnimationNames } from "@/validators/characterSprites";

const names = characterAnimationNames.filter((name) => name !== "stand");
const sourcesValidator = z.record(z.enum(names), z.string().regex(/^[a-f0-9]{64}$/));
const inspected = new WeakMap<GLTF, CharacterClothMotions | null>();
const composed = new WeakMap<AnimationClip, ClipCache>();

/** Inspect embedded garment tracks once per leased model, without fetching body clips or simulating cloth. */
export const readCharacterClothMotions = (model: GLTF) => {
  if (inspected.has(model)) return inspected.get(model) ?? undefined;
  const joints = new Set<string>();
  model.scene.traverse((node) => {
    if (node.userData.characterCloth?.animationOnly) joints.add(node.name);
  });
  const raw = model.scene.userData.characterClothMotionSources;
  const clips = model.animations.filter((clip) => clip.name.startsWith("cloth:"));
  if (!joints.size && raw === undefined && !clips.length) {
    inspected.set(model, null);
    return undefined;
  }
  if (!joints.size || joints.size > 32 || clips.length !== names.length)
    throw new Error("Baked cloth needs bounded joints and every character motion.");
  const sources = sourcesValidator.parse(raw);
  for (const name of names) {
    const matches = clips.filter((clip) => clip.name === `cloth:${name}`);
    const clip = matches[0];
    if (
      matches.length !== 1 ||
      !clip ||
      !Number.isFinite(clip.duration) ||
      clip.duration <= 0 ||
      clip.duration > 30 ||
      clip.tracks.length !== joints.size * 2
    )
      throw new Error("Baked cloth must include one bounded clip for every motion.");
    const bindings = new Set<string>();
    for (const track of clip.tracks) {
      const match = /^(cloth_[a-z0-9_]{1,48})\.(position|quaternion)$/.exec(track.name);
      const size = match?.[2] === "position" ? 3 : 4;
      if (
        !match ||
        !joints.has(match[1]!) ||
        bindings.has(track.name) ||
        track.ValueTypeName !== (size === 3 ? "vector" : "quaternion") ||
        track.getValueSize() !== size ||
        track.times.length < 2 ||
        track.times.length > 1801 ||
        Math.abs(track.times[0]!) > 1e-5 ||
        Math.abs(track.times.at(-1)! - clip.duration) > 1e-5 ||
        track.times.some(
          (time, index) =>
            !Number.isFinite(time) ||
            time < 0 ||
            time > clip.duration + 1e-5 ||
            (index > 0 && time <= track.times[index - 1]!),
        ) ||
        track.values.some((value) => !Number.isFinite(value) || Math.abs(value) > 4)
      )
        throw new Error(
          "Baked cloth tracks must target their own joints with finite ordered keys.",
        );
      if (size === 4)
        for (let index = 0; index < track.values.length; index += 4) {
          let length = 0;
          for (let component = 0; component < 4; component++)
            length += track.values[index + component]! ** 2;
          if (Math.abs(length - 1) > 1e-3)
            throw new Error("Baked cloth rotations must be normalized.");
        }
      if (["idle", "walk", "combat"].includes(name)) {
        const last = track.values.length - size;
        if (size === 3) {
          let gap = 0;
          for (let component = 0; component < 3; component++)
            gap += (track.values[component]! - track.values[last + component]!) ** 2;
          if (gap > 0.003 ** 2)
            throw new Error("Baked cloth loops must close within three millimetres.");
        } else {
          let dot = 0,
            firstLength = 0,
            lastLength = 0;
          for (let component = 0; component < 4; component++) {
            dot += track.values[component]! * track.values[last + component]!;
            firstLength += track.values[component]! ** 2;
            lastLength += track.values[last + component]! ** 2;
          }
          if (Math.abs(dot) / Math.sqrt(firstLength * lastLength) < Math.cos(0.005 / 2))
            throw new Error("Baked cloth loop rotations must close.");
        }
      }
      bindings.add(track.name);
    }
  }
  const result = { clips, sources };
  inspected.set(model, result);
  return result;
};

/** Bind offline trajectories to the exact body motions used by this appearance, including custom bodies. */
export const validateCharacterClothMotionSources = (
  cloth: CharacterClothMotions | undefined,
  motions: CharacterModelAnimations,
) => {
  if (cloth && names.some((name) => cloth.sources[name] !== motions[name].sha256))
    throw new Error("Baked cloth does not match the character's body motions.");
};

/** Share one immutable composed clip across palette variations and crowds; ordinary outfits keep their original clip. */
export const composeCharacterClothMotion = (
  body: AnimationClip,
  additions: readonly AnimationClip[],
) => {
  const clips = [
    ...new Set(additions.filter((clip) => clip.name === `cloth:${body.name}`)),
  ].sort((a, b) => a.uuid.localeCompare(b.uuid));
  if (!clips.length) return body;
  let cache = composed.get(body);
  if (!cache) {
    cache = { next: new WeakMap() };
    composed.set(body, cache);
  }
  for (const clip of clips) {
    let child = cache.next.get(clip);
    if (!child) {
      child = { next: new WeakMap() };
      cache.next.set(clip, child);
    }
    cache = child;
  }
  if (cache.clip) return cache.clip;
  const tracks = [...body.tracks];
  const bindings = new Set(tracks.map((track) => track.name));
  for (const clip of clips) {
    if (Math.abs(clip.duration - body.duration) > 1e-4)
      throw new Error("Baked cloth must preserve the body motion's duration.");
    for (const track of clip.tracks) {
      if (bindings.has(track.name))
        throw new Error("Character pieces cannot animate the same joint twice.");
      bindings.add(track.name);
      tracks.push(track);
    }
  }
  cache.clip = new AnimationClip(body.name, body.duration, tracks, body.blendMode);
  return cache.clip;
};

type CharacterClothMotions = {
  clips: AnimationClip[];
  sources: z.infer<typeof sourcesValidator>;
};
type ClipCache = { next: WeakMap<AnimationClip, ClipCache>; clip?: AnimationClip };
