import { AnimationClip, type KeyframeTrack } from "three";
import { humanPelvisHeight } from "@/libs/rendering/world3d/humanRig";
import type { CharacterBody } from "@/validators/characterSprites";

export type HumanMovement = {
  body: CharacterBody;
  clips: readonly AnimationClip[];
  left: boolean;
  right: boolean;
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
  const key = [movement.body, name, Number(movement.left), Number(movement.right)].join(
    "/",
  );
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
      const held = keep(t) && authored.get(t.name);
      return held || t.clone().scale(source.duration / primary.duration);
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
