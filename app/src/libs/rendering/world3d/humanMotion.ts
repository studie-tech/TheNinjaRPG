import {
  AnimationClip,
  type KeyframeTrack,
  MathUtils,
  Quaternion,
  Vector3,
} from "three";
import { humanPelvisHeight } from "@/libs/rendering/world3d/humanRig";
import type { CharacterBody } from "@/validators/characterSprites";

export type HumanMovement = {
  body: CharacterBody;
  clips: readonly AnimationClip[];
  left: boolean;
  right: boolean;
  clearance?: "pouch" | "apron" | "kimono";
};
export type TravelGait = "walk" | "jog" | "sprint";

const fitted = new WeakMap<AnimationClip, Map<string, AnimationClip>>();

/** Keep the equipment clock for baked cloth, contact and release cues.
 * Hands carrying a prop retain the matching authored grip and forearm chain.
 */
export const retargetHumanMotion = (
  source: AnimationClip,
  movement: HumanMovement,
  gait?: TravelGait,
) => {
  const name = gait ?? source.name;
  const primary = movement.clips.find((clip) => clip.name === name);
  const key = [
    movement.body,
    name,
    Number(movement.left),
    Number(movement.right),
    movement.clearance,
  ].join("/");
  let choices = fitted.get(source);
  if (!choices) {
    choices = new Map();
    fitted.set(source, choices);
  }
  const previous = choices.get(key);
  if (previous) return previous;
  let tracks: KeyframeTrack[];
  if (primary) {
    const keep = (track: KeyframeTrack) => {
      const arm = /^(?:arm|elbow|hand|digit|thumb|tip)(-?1)/.exec(track.name);
      return arm && (arm[1] === "1" ? movement.left : movement.right);
    };
    const authored = new Map(source.tracks.map((t) => [t.name, t]));
    tracks = primary.tracks.map((t) => {
      const occupied = keep(t);
      const held = occupied && authored.get(t.name);
      if (held) return held;
      const copy = t.clone().scale(source.duration / primary.duration);
      if (!occupied && movement.clearance)
        clearHem(copy, name, movement.clearance, movement.body);
      return copy;
    });
    const names = new Set(tracks.map((track) => track.name));
    for (const track of source.tracks) if (!names.has(track.name)) tracks.push(track);
  } else {
    // Keep the feet under the pelvis through attacks and scale the correction
    // away as the character falls, so the final resting height stays grounded.
    tracks = source.tracks.map((track) => {
      if (track.name !== "base.position") return track;
      const copy = track.clone();
      const scale = humanPelvisHeight(movement.body) / 0.89;
      for (let i = 1; i < copy.values.length; i += 3)
        copy.values[i] = (copy.values[i] ?? 0) * scale;
      return copy;
    });
  }
  const result = new AnimationClip(
    source.name,
    source.duration,
    tracks,
    source.blendMode,
  );
  choices.set(key, result);
  return result;
};

// Degrees of outward swing for free hands. A flared hem needs more room
// near rest than when the hands rise above the waist on a run.
const swing = {
  male: { idle: 5, walk: 4, jog: 6.2, sprint: 4, combat: 0 },
  female: { idle: 5.6, walk: 7.6, jog: 8, sprint: 5, combat: 0 },
  apron: { idle: 13.8, walk: 16, jog: 14, sprint: 12, combat: 10 },
  kimono: { idle: 18.5, walk: 18.5, jog: 15, sprint: 15, combat: 14.5 },
};

const clearHem = (
  track: KeyframeTrack,
  name: string,
  clearance: NonNullable<HumanMovement["clearance"]>,
  body: CharacterBody,
) => {
  if (
    name !== "idle" &&
    name !== "walk" &&
    name !== "jog" &&
    name !== "sprint" &&
    name !== "combat"
  )
    return;
  const match = /^(arm|elbow|hand)(-?1)\.quaternion$/.exec(track.name);
  if (!match) return;
  const side = Number(match[2]);
  // Only the left thigh carries a pouch. At walking speed both wrists
  // pass close to the belt, but the free arm clears it on a run.
  const running = name === "jog" || name === "sprint";
  if (clearance === "pouch" && side < 0 && running) return;
  const degrees = swing[clearance === "pouch" ? body : clearance][name];
  if (!degrees) return;
  const upper = match[1] === "arm",
    elbow = match[1] === "elbow";
  // Share the adjustment across the arm and return the wrist toward the
  // thigh. During a sprint the bent forearm passes in front of the hip.
  const roll = degrees * (upper ? 0.94 : elbow ? 0.26 : -0.68);
  const yaw =
    upper && running
      ? roll * 0.75
      : elbow && name === "sprint" && clearance !== "pouch"
        ? 11
        : 0;
  const axis = new Vector3(0, yaw, roll);
  const angle = MathUtils.degToRad(side * axis.length());
  const turn = new Quaternion().setFromAxisAngle(axis.normalize(), angle);
  const rotation = new Quaternion();
  for (let i = 0; i < track.values.length; i += 4)
    rotation
      .fromArray(track.values, i)
      .premultiply(turn)
      .normalize()
      .toArray(track.values, i);
};
