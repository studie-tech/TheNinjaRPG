import { type Camera, MathUtils, type Object3D, type Vector3 } from "three";
import creatureFootfalls from "@/libs/rendering/world3d/creatureFootfalls.json";

// Each row is [walk cycle fraction, ...bone numbers] measured at sole contact
// on the skinned walk clip. Feet landing together make one impact. Empty sets
// are floating, sliding or stationary rigs. Humanoid clips align at 0 and ½.
const creatures = new Map<string, number[][]>(Object.entries(creatureFootfalls));
const human = [[0], [0.5]];

/** Resolve the walk once per appearance, independently of mesh detail. */
export const footfallsFor = (profile?: string) => creatures.get(profile ?? "") ?? human;

/** Return only the most recent impact crossed, even across a wrap or slow frame. */
export const plantedFeet = (steps: number[][], before: number, after: number) => {
  if (after <= before) return;
  let latest = before;
  let feet: number[] | undefined;
  for (const step of steps) {
    const phase = step[0] ?? 0;
    const plant = Math.floor(after - phase) + phase;
    if (plant > latest) {
      latest = plant;
      feet = step;
    }
  }
  return feet;
};

/** Resolve only the supporting legs on a strike. A billboard uses its ground anchor. */
export const footPosition = (
  out: Vector3,
  root: Object3D | undefined,
  feet: number[] | undefined,
  fallback: Vector3,
) => {
  if (!root || !feet) return out.copy(fallback);
  // A detail swap replaces the skeleton inside the same root. Look up only
  // the striking joints in the currently attached rig, never the previous one.
  const humanStep = feet.length === 1;
  let count = 0;
  out.set(0, 0, 0);
  for (let i = 1; i <= (humanStep ? 2 : feet.length - 1); i++) {
    const name = humanStep
      ? i === 1
        ? "LeftToeBase"
        : "RightToeBase"
      : `bone_${feet[i]}`;
    const bone = root.getObjectByName(name);
    if (!bone) continue;
    bone.updateWorldMatrix(true, false);
    const m = bone.matrixWorld.elements;
    if (humanStep && count && m[13] >= out.y) continue;
    if (humanStep) out.set(m[12], m[13], m[14]);
    else {
      out.x += m[12];
      out.y += m[13];
      out.z += m[14];
    }
    count++;
  }
  if (!count) return out.copy(fallback);
  return humanStep ? out : out.divideScalar(count);
};

/** Use the camera's right axis so turning around also turns the sound field. */
export const footPan = (point: Vector3, listener: Vector3, camera?: Camera) => {
  if (!camera) return 0;
  const right = camera.matrixWorld.elements;
  // A cutscene can look across the route from the player's side. Centre
  // stereo on the shot, while keeping the audible radius around the player.
  const side =
    (point.x - camera.position.x) * right[0] + (point.z - camera.position.z) * right[2];
  return MathUtils.clamp(side / Math.max(3, point.distanceTo(listener)), -0.85, 0.85);
};
