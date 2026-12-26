import { AnimationClip, Bone, InterpolateDiscrete, SkinnedMesh } from "three";
import type { GLTF } from "three/addons/loaders/GLTFLoader.js";
import { z } from "zod";
import { type Drape, drapeFall } from "@/libs/rendering/world3d/characterDrape";
import type { CharacterModelAnimations } from "@/validators/characterModel";
import { characterMotionNames } from "@/validators/characterSprites";

const sourcesValidator = z.record(
  z.enum(characterMotionNames),
  z.string().regex(/^[a-f0-9]{64}$/),
);
const variantsValidator = z.partialRecord(
  z.enum(characterMotionNames),
  z
    .array(z.string().regex(/^[a-f0-9]{64}$/))
    .min(1)
    .max(16)
    .refine((hashes) => new Set(hashes).size === hashes.length),
);
const inspected = new WeakMap<GLTF, CharacterClothMotions | null>();
const composed = new WeakMap<AnimationClip, ClipCache>();

/** Inspect baked garment and rigid-prop tracks once per leased model, without fetching body clips or simulating cloth. */
export const readCharacterClothMotions = (model: GLTF) => {
  if (inspected.has(model)) return inspected.get(model) ?? undefined;
  const joints = new Set<string>();
  const visibility = new Set<string>();
  model.scene.traverse((node) => {
    if (node.userData.characterCloth?.animationOnly) joints.add(node.name);
    if (node.userData.characterCloth?.visibilityOnly) {
      if (
        !node.userData.characterCloth.animationOnly ||
        node.userData.characterCloth.collideWithBody ||
        node.userData.characterCloth.supportsEquipment ||
        node.scale
          .toArray()
          .some((value) => !Number.isFinite(value) || Math.abs(value - 1) > 1e-6)
      )
        throw new Error("Visibility controls need a unit-scale baked rigid prop.");
      node.traverse((child) => {
        if (child !== node && child instanceof Bone)
          throw new Error("Visibility controls cannot scale descendant joints.");
      });
      visibility.add(node.name);
    }
  });
  // Only rigid attachments may disappear: scaling a weighted joint would collapse the garment.
  if (visibility.size)
    model.scene.traverse((node) => {
      if (!(node instanceof SkinnedMesh)) return;
      const controlled = new Set(
        node.skeleton.bones.flatMap((bone, index) =>
          visibility.has(bone.name) ? [index] : [],
        ),
      );
      if (!controlled.size) return;
      // GLTFLoader keeps the second set under its glTF names until characterPartGeometry remaps it.
      for (const [indexName, weightName] of [
        ["skinIndex", "skinWeight"],
        ["joints_1", "weights_1"],
        ["skinIndex1", "skinWeight1"],
      ] as const) {
        const indices = node.geometry.getAttribute(indexName),
          weights = node.geometry.getAttribute(weightName);
        if (!indices || !weights) continue;
        for (let vertex = 0; vertex < indices.count; vertex++)
          for (let component = 0; component < weights.itemSize; component++)
            if (
              controlled.has(indices.getComponent(vertex, component)) &&
              weights.getComponent(vertex, component) > 0
            )
              throw new Error("Visibility controls cannot deform skinned vertices.");
      }
    });
  const raw = model.scene.userData.characterClothMotionSources;
  const rawVariants = model.scene.userData.characterClothMotionVariants;
  const clips = model.animations.filter((clip) => clip.name.startsWith("cloth:"));
  if (!joints.size && raw === undefined && rawVariants === undefined && !clips.length) {
    inspected.set(model, null);
    return undefined;
  }
  const sources = sourcesValidator.parse(raw);
  const declared = variantsValidator.parse(rawVariants ?? {});
  const entries = characterMotionNames.flatMap((name) => [
    { name, key: `cloth:${name}` },
    ...(declared[name] ?? []).map((hash) => ({
      name,
      key: `cloth:${name}:${hash}`,
      hash,
    })),
  ]);
  if (!joints.size || joints.size > 32 || clips.length !== entries.length)
    throw new Error("Baked cloth needs bounded joints and every character motion.");
  const variants = new Map<string, AnimationClip>();
  for (const entry of entries) {
    const { name, key } = entry;
    const matches = clips.filter((clip) => clip.name === key);
    const clip = matches[0];
    if (
      matches.length !== 1 ||
      !clip ||
      !Number.isFinite(clip.duration) ||
      clip.duration <= 0 ||
      clip.duration > 30 ||
      clip.tracks.length !== joints.size * 2 + visibility.size
    )
      throw new Error("Baked cloth must include one bounded clip for every motion.");
    const bindings = new Set<string>();
    for (const track of clip.tracks) {
      const match = /^(cloth_[a-z0-9_]{1,48})\.(position|quaternion|scale)$/.exec(
        track.name,
      );
      const scale = match?.[2] === "scale";
      const size = match?.[2] === "quaternion" ? 4 : 3;
      if (
        !match ||
        !joints.has(match[1]!) ||
        (scale && !visibility.has(match[1]!)) ||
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
      if (
        scale &&
        (track.getInterpolation() !== InterpolateDiscrete ||
          track.values.some(
            (value, index) =>
              (value !== 0 && value !== 1) ||
              value !== track.values[index - (index % 3)],
          ))
      )
        throw new Error("Rigid prop visibility needs binary uniform STEP scale keys.");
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
    if ("hash" in entry) {
      if (entry.hash === sources[name])
        throw new Error("Additional cloth bakes must target distinct body motions.");
      variants.set(
        `${name}:${entry.hash}`,
        new AnimationClip(`cloth:${name}`, clip.duration, clip.tracks, clip.blendMode),
      );
    }
  }
  const result = {
    clips: clips.filter((clip) =>
      characterMotionNames.some((name) => clip.name === `cloth:${name}`),
    ),
    sources,
    variants,
  };
  inspected.set(model, result);
  return result;
};

/** Select exact source-matched garment tracks for the active body or equipment motion set. */
export const validateCharacterClothMotionSources = (
  cloth: CharacterClothMotions | undefined,
  motions: CharacterModelAnimations,
) =>
  cloth
    ? characterMotionNames.map((name) => {
        const clip =
          cloth.sources[name] === motions[name].sha256
            ? cloth.clips.find((clip) => clip.name === `cloth:${name}`)
            : cloth.variants.get(`${name}:${motions[name].sha256}`);
        if (!clip)
          throw new Error("Baked cloth does not match the character's body motions.");
        return clip;
      })
    : [];

/** Share one immutable composed clip across palette variations and crowds; ordinary outfits keep their original clip. */
export const composeCharacterClothMotion = (
  body: AnimationClip,
  additions: readonly AnimationClip[],
  drapes: readonly Drape[] = [],
) => {
  const clips = [
    ...new Set(additions.filter((clip) => clip.name === `cloth:${body.name}`)),
  ].sort((a, b) => a.uuid.localeCompare(b.uuid));
  if (body.name === "die") for (const part of drapes) clips.push(drapeFall(body, part));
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
  const bindings = new Map(tracks.map((track) => [track.name, track]));
  for (const clip of clips) {
    if (Math.abs(clip.duration - body.duration) > 1e-4)
      throw new Error("Baked cloth must preserve the body motion's duration.");
    for (const track of clip.tracks) {
      const existing = bindings.get(track.name);
      if (existing) {
        // Matching baked controls use one rig joint and one track across modular pieces.
        if (
          existing.ValueTypeName !== track.ValueTypeName ||
          existing.getInterpolation() !== track.getInterpolation() ||
          existing.times.length !== track.times.length ||
          existing.values.length !== track.values.length ||
          !existing.times.every((time, index) => time === track.times[index]) ||
          !existing.values.every((value, index) => value === track.values[index])
        )
          throw new Error("Character pieces cannot animate the same joint twice.");
        continue;
      }
      bindings.set(track.name, track);
      tracks.push(track);
    }
  }
  cache.clip = new AnimationClip(body.name, body.duration, tracks, body.blendMode);
  return cache.clip;
};

type CharacterClothMotions = {
  clips: AnimationClip[];
  sources: z.infer<typeof sourcesValidator>;
  variants: ReadonlyMap<string, AnimationClip>;
};
type ClipCache = { next: WeakMap<AnimationClip, ClipCache>; clip?: AnimationClip };
