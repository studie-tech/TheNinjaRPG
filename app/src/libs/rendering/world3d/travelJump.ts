import { MathUtils } from "three";

export type AirPose = { phase: number; second: boolean };
const gravity = 68;
const jumpHeight = 6.1;

/** Vertical travel is transient. A second impulse can reach a roof, but only landing restores it. */
export const createTravelJump = () => {
  let y = 0,
    speed = 0,
    launch = 0,
    jumps = 0;
  let airborne = false,
    raised = false,
    requested = false;
  return {
    request: () => {
      requested = true;
    },
    reset: () => {
      airborne = raised = requested = false;
      jumps = speed = 0;
    },
    feet: () => (airborne || raised ? y : undefined),
    advance: (delta: number, ground: number, support?: number) => {
      // A downward ray also sees overhangs above a jump. Land only from above.
      const floor =
        support !== undefined && support <= y + 0.55
          ? Math.max(ground, support)
          : ground;
      if (!airborne) {
        if (raised && y - floor > 0.6 && floor === ground) {
          airborne = true;
          launch = Math.sqrt(2 * gravity * jumpHeight);
        } else y = floor;
      }
      if (requested && jumps < 2) {
        jumps++;
        airborne = true;
        launch = speed = Math.sqrt(2 * gravity * jumpHeight);
      }
      requested = false;
      if (airborne) {
        y += (speed - 0.5 * gravity * delta) * delta;
        speed -= gravity * delta;
        if (speed <= 0 && y <= floor) {
          airborne = false;
          speed = jumps = 0;
          y = floor;
        }
      }
      raised = y > ground + 0.01;
      const pose = airborne
        ? {
            phase: MathUtils.clamp((1 - speed / launch) / 2, 0, 1),
            second: jumps === 2,
          }
        : undefined;
      return { y, pose };
    },
  };
};

/** Sweep a whole step against a padded rectangle in obstacle-local axes.
 * A character restored inside the clearance band can always move out. */
export const crossesBox = (
  x: number,
  z: number,
  endX: number,
  endZ: number,
  halfX: number,
  halfZ: number,
) => {
  if (
    Math.min(x, endX) >= halfX ||
    Math.max(x, endX) <= -halfX ||
    Math.min(z, endZ) >= halfZ ||
    Math.max(z, endZ) <= -halfZ
  )
    return false;
  const depth = Math.min(halfX - Math.abs(x), halfZ - Math.abs(z));
  if (
    depth > 0 &&
    ((halfX - Math.abs(x) <= depth && x * (endX - x) >= 0) ||
      (halfZ - Math.abs(z) <= depth && z * (endZ - z) >= 0))
  )
    return false;
  // The segment normal is the remaining separating axis.
  return (
    Math.abs(x * endZ - z * endX) <
    halfX * Math.abs(endZ - z) + halfZ * Math.abs(endX - x)
  );
};

/** Slow the horizontal approach until the character has cleared the coping. */
export const vaultProgress = (phase: number) => MathUtils.smoothstep(phase, 0.21, 0.79);
