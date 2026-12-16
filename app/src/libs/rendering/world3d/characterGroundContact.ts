import type { Object3D } from "three";
import {
  AnimationClip,
  Group,
  InterpolateLinear,
  LinearInterpolant,
  MathUtils,
  NumberKeyframeTrack,
  Quaternion,
  QuaternionKeyframeTrack,
  Vector3,
} from "three";
import type { GLTF } from "three/addons/loaders/GLTFLoader.js";
import { z } from "zod";
import { characterAnimationNames } from "@/validators/characterSprites";

export const characterGroundNode = "character_ground_contact";
const groundTrack = `${characterGroundNode}.position[y]`;
// A rotation vector gives the local neck axis and the turn in radians.
const turnValidator = z
  .object({
    rotation: z
      .tuple([z.number(), z.number(), z.number()])
      .refine((v) => Math.hypot(...v) <= Math.PI / 5),
    start: z.number().min(0).max(1),
    end: z.number().min(0).max(1),
  })
  .refine((turn) => turn.end - turn.start >= 0.1);
const curveValidator = z
  .object({
    source: z.string().regex(/^[a-f0-9]{64}$/),
    times: z.array(z.number().min(0).max(30)).min(2).max(1801),
    neckTurn: turnValidator.optional(),
    heights: z.array(z.number().min(0).max(0.5)).min(2).max(1801),
  })
  .refine(
    ({ times, heights }) =>
      times.length === heights.length &&
      times[0] === 0 &&
      times.at(-1)! > 0 &&
      times.every(
        (time, index) => !index || Math.fround(time) > Math.fround(times[index - 1]!),
      ) &&
      heights.some((height) => height > 0),
    "Ground contact needs ordered matching keys and a positive clearance.",
  );
const contactValidator = z
  .object({
    version: z.literal(1),
    motions: z.partialRecord(
      z.enum(characterAnimationNames.filter((name) => name !== "stand")),
      z
        .array(curveValidator)
        .min(1)
        .max(16)
        .refine(
          (curves) =>
            new Set(curves.map((curve) => curve.source)).size === curves.length,
        ),
    ),
  })
  .refine(({ motions }) => {
    for (const [name, entries] of Object.entries(motions)) {
      if (name !== "die" && entries?.some((curve) => curve.neckTurn)) return false;
    }
    const curves = Object.values(motions).flat();
    return (
      curves.length > 0 &&
      curves.length <= 32 &&
      curves.reduce((sum, curve) => sum + curve.times.length, 0) <= 8192
    );
  }, "Ground contact exceeds the model's keyframe budget.")
  .refine(
    ({ motions }) =>
      ["idle", "walk", "combat"].every((name) =>
        (motions[name as keyof typeof motions] ?? []).every(
          (curve) => Math.abs(curve.heights[0]! - curve.heights.at(-1)!) <= 0.001,
        ),
      ),
    "Looping ground contact must return to its starting height.",
  );
const inspected = new WeakMap<GLTF, CharacterGroundContact | null>();
const composed = new WeakMap<AnimationClip, ClipCache>();
const ungrounded = new WeakMap<AnimationClip, AnimationClip>();

/** Read baked outfit clearance once per media lease, without scanning animated geometry. */
export const readCharacterGroundContact = (model: GLTF) => {
  if (inspected.has(model)) return inspected.get(model) ?? undefined;
  const raw = model.scene.userData.characterGroundContact;
  const contact = raw === undefined ? undefined : contactValidator.parse(raw);
  if (contact && model.scene.getObjectByName(characterGroundNode))
    throw new Error("Character ground-contact node is reserved.");
  inspected.set(model, contact ?? null);
  return contact;
};

/** Keep map placement on the caller's root while body, garments and attachments settle together. */
export const configureCharacterGroundContact = (root: Object3D) => {
  if (root.getObjectByName(characterGroundNode))
    throw new Error("Character ground-contact node is reserved.");
  const contact = new Group();
  contact.name = characterGroundNode;
  contact.add(...root.children);
  root.add(contact);
};

/** Compose a conservative shared clearance envelope, leaving the leased body clip unchanged. */
export const composeCharacterGroundMotion = (
  body: AnimationClip,
  source: string,
  contacts: readonly CharacterGroundContact[] = [],
) => {
  // Crowd detail changes may pass an already fitted clip. Refit from its original pose.
  const base = ungrounded.get(body) ?? body;
  const curves = contacts.flatMap((contact) => {
    const variants =
      contact.motions[body.name as keyof CharacterGroundContact["motions"]];
    if (!variants) return [];
    const curve = variants.find((candidate) => candidate.source === source);
    if (!curve || Math.abs(curve.times.at(-1)! - body.duration) > 1e-5)
      throw new Error("Ground contact does not match the selected body motion.");
    return [curve];
  });
  if (!curves.length) {
    if (base !== body) return base;
    if (!body.tracks.some((track) => track.name === groundTrack)) return body;
    let plain = ungrounded.get(body);
    if (!plain) {
      plain = new AnimationClip(
        body.name,
        body.duration,
        body.tracks.filter((track) => track.name !== groundTrack),
        body.blendMode,
      );
      ungrounded.set(body, plain);
    }
    return plain;
  }
  let cache = composed.get(base);
  if (!cache) {
    cache = { next: new WeakMap() };
    composed.set(base, cache);
  }
  for (const curve of new Set(curves)) {
    let child = cache.next.get(curve);
    if (!child) {
      child = { next: new WeakMap() };
      cache.next.set(curve, child);
    }
    cache = child;
  }
  if (cache.clip) return cache.clip;
  const times = [
    ...new Set(
      curves.flatMap((curve) =>
        curve.times.map((time) => Math.fround(Math.min(time, body.duration))),
      ),
    ),
  ].sort((a, b) => a - b);
  const samples = curves.map(
    (curve) =>
      new LinearInterpolant(
        new Float32Array(curve.times),
        new Float32Array(curve.heights),
        1,
      ),
  );
  // The chord between maxima bounds crossing linear curves without per-frame contact tests.
  const heights = times.map((time) =>
    Math.max(...samples.map((sample) => sample.evaluate(time)[0]!)),
  );
  const turns = curves.flatMap((c) => (c.neckTurn ? [c.neckTurn] : []));
  const turn = turns.sort(
    (a, b) => Math.hypot(...b.rotation) - Math.hypot(...a.rotation),
  )[0];
  const tracks = base.tracks.filter((track) => track.name !== groundTrack);
  if (turn) {
    const i = tracks.findIndex((track) => track.name === "neck_01.quaternion");
    const neck = tracks[i];
    if (
      !(neck instanceof QuaternionKeyframeTrack) ||
      neck.getInterpolation() !== InterpolateLinear
    )
      throw new Error("Fitted headwear needs a linear neck rotation track.");
    tracks[i] = turnNeck(neck, body.duration, turn);
  }
  cache.clip = new AnimationClip(
    body.name,
    body.duration,
    [...tracks, new NumberKeyframeTrack(groundTrack, times, heights)],
    body.blendMode,
  );
  ungrounded.set(cache.clip, base);
  return cache.clip;
};

/** Ease into a fitted resting pose while the body falls, keeping the head and all worn pieces together. */
const turnNeck = (
  source: QuaternionKeyframeTrack,
  duration: number,
  turn: z.infer<typeof turnValidator>,
) => {
  const axis = new Vector3(...turn.rotation),
    angle = axis.length();
  axis.normalize();
  const start = turn.start * duration,
    end = turn.end * duration;
  const count = Math.ceil((end - start) * 120);
  const times = [
    ...new Set([
      ...source.times,
      ...Array.from({ length: count + 1 }, (_, i) =>
        Math.fround(start + ((end - start) * i) / count),
      ),
    ]),
  ].sort((a, b) => a - b);
  const original = source.InterpolantFactoryMethodLinear(),
    rotation = new Quaternion(),
    offset = new Quaternion();
  const values = times.flatMap((t) =>
    rotation
      .fromArray(original.evaluate(t))
      .multiply(
        offset.setFromAxisAngle(axis, angle * MathUtils.smoothstep(t, start, end)),
      )
      .normalize()
      .toArray(),
  );
  return new QuaternionKeyframeTrack(source.name, times, values);
};

export type CharacterGroundContact = z.infer<typeof contactValidator>;
type ClipCache = {
  next: WeakMap<z.infer<typeof curveValidator>, ClipCache>;
  clip?: AnimationClip;
};
