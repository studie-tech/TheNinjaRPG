import { MathUtils } from "three";
import type { JumpSample } from "@/libs/sector-map/footing";

/** An accepted local impulse, anchored before integrating the first airborne frame. */
export type JumpImpulse = { y: number; midair: boolean };
export type AirPose = { phase: number; second: boolean };
export type TravelFlight = { y: number; pose?: AirPose; impulse?: JumpImpulse };
/** Maximum rise from one footing to the next, including sloping roof tiles. */
export const stepRise = 0.55;
const gravity = 68;
const launch = Math.sqrt(2 * gravity * 6.1);

const airPose = (speed: number, second: boolean): AirPose => ({
  phase: MathUtils.clamp((1 - speed / launch) / 2, 0, 1),
  second,
});

/** Continue a sparse movement sample on the receiver’s frame clock. Even a lost landing
 * packet ends the arc at the ground, without another network update. */
export const projectTravelJump = (
  jump: JumpSample,
  elapsed: number,
  ground: number,
) => {
  if (jump.speed === undefined) return { y: Math.max(ground, jump.y) };
  const t = Math.max(0, elapsed);
  const speed = jump.speed - gravity * t;
  const y = jump.y + (jump.speed - 0.5 * gravity * t) * t;
  if (speed <= 0 && y <= ground) return { y: ground };
  return { y: Math.max(ground, y), pose: airPose(speed, !!jump.second) };
};

/** Only landing restores both jumps. A fresh press against a facade can push off it. */
export const createTravelJump = () => {
  let y = 0,
    takeoff = 0,
    speed = 0,
    jumps = 0;
  let pending = false,
    airborne = false,
    raised = false,
    requested = false;
  return {
    pending: () => pending,
    /** A tile crossing carries the same sample as a standalone footing event. */
    takeSample: (): JumpSample | undefined => {
      pending = false;
      if (airborne) return { y, speed, second: jumps === 2 };
      if (raised) return { y };
    },
    request: () => {
      requested = true;
    },
    pushOffWall: () => {
      if (requested && airborne && jumps === 2) jumps = 1;
    },
    reset: () => {
      airborne = raised = requested = pending = false;
      jumps = speed = 0;
    },
    grounded: () => !requested && !airborne && !raised,
    feet: () => (airborne || raised ? y : undefined),
    supportHeight: () => (airborne ? Math.min(y, takeoff) : raised ? y : undefined),
    // Camera damping applies to the jump arc, never to the height of its roof.
    lift: () => (airborne ? Math.max(0, y - takeoff) : undefined),
    advance: (delta: number, ground: number, support?: number): TravelFlight => {
      // A downward ray also sees overhangs above a jump. Land only from above.
      const floor =
        support !== undefined && support <= y + stepRise
          ? Math.max(ground, support)
          : ground;
      if (!airborne) {
        if (raised && y - floor > 0.6) {
          airborne = true;
          pending = true;
        } else y = floor;
        takeoff = y;
      }
      let impulse: JumpImpulse | undefined;
      if (requested && jumps < 2) {
        impulse = { y, midair: airborne };
        jumps++;
        airborne = true;
        pending = true;
        speed = launch;
      }
      requested = false;
      if (airborne) {
        y += (speed - 0.5 * gravity * delta) * delta;
        speed -= gravity * delta;
        if (speed <= 0 && y <= floor) {
          airborne = false;
          pending = true;
          speed = jumps = 0;
          y = floor;
        }
      }
      raised = y > ground + 0.01;
      const pose = airborne ? airPose(speed, jumps === 2) : undefined;
      return { y, pose, impulse };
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
