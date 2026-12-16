import type { BufferGeometry } from "three";
import { AnimationClip, Bone, MathUtils, NumberKeyframeTrack } from "three";

const joint = "flowing_hair_ends";
const falls = new WeakMap<AnimationClip, AnimationClip>();

/** Share a late settling motion across detail levels, including clips loaded after dressing. */
export const flowingHairFall = (body: AnimationClip) => {
  const prior = falls.get(body);
  if (prior) return prior;
  // The chest rolls face down at impact. Local Z then points towards the ground.
  const phases = [0, 0.76, 0.8, 0.85, 0.9, 0.95, 0.975, 1];
  const track = new NumberKeyframeTrack(
    `${joint}.position[z]`,
    phases.map((t) => t * body.duration),
    phases.map((t) => MathUtils.smoothstep(t, 0.76, 0.975)),
  );
  const motion = new AnimationClip("cloth:die", body.duration, [track]);
  falls.set(body, motion);
  return motion;
};

/** Keep the wind control independent because it can also drive the cloak. */
export const addHairJoint = (bones: Bone[]) => {
  const chest = bones.findIndex((b) => b.name === "chest");
  const parent = bones[chest];
  if (!parent) throw new Error("Flowing hair needs the fitted chest joint");
  const ends = new Bone();
  ends.name = joint;
  parent.add(ends);
  ends.updateMatrixWorld(true);
  return { chest, ends: bones.push(ends) - 1 };
};

/** Split the chest influence without moving the roots or changing wind weights. */
export const weightHairEnds = (
  geometry: BufferGeometry,
  rig: ReturnType<typeof addHairJoint>,
  { distance: drop, braided }: HairDrop,
) => {
  const position = geometry.getAttribute("position"),
    indices = geometry.getAttribute("skinIndex"),
    weights = geometry.getAttribute("skinWeight");
  for (let i = 0; i < position.count; i++) {
    // Settle the longer tips and the outward bend above the shoulders independently.
    const length = MathUtils.smoothstep(1.49 - position.getY(i), 0, 0.57);
    const depth = Math.max(0, -position.getZ(i) - 0.19);
    const distance = braided
      ? drop * MathUtils.smoothstep(1.46 - position.getY(i), 0, 0.26)
      : Math.max(drop * length, Math.min(drop, depth * 0.8));
    if (!distance) continue;
    let chest = -1,
      empty = -1;
    for (let j = 0; j < 4; j++) {
      if (weights.getComponent(i, j) === 0) empty = j;
      else if (indices.getComponent(i, j) === rig.chest) chest = j;
    }
    if (chest < 0 || empty < 0) continue;
    const weight = weights.getComponent(i, chest),
      transfer = Math.min(weight, distance);
    indices.setComponent(i, empty, rig.ends);
    weights.setComponent(i, chest, weight - transfer);
    weights.setComponent(i, empty, transfer);
  }
};

export type HairDrop = { distance: number; braided: boolean };
