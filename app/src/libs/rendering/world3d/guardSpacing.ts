import { MathUtils } from "three";

export type GuardSpacing = {
  mm: readonly number[];
  lateralMm?: number;
  turn?: number;
  // Degrees the defender turns to lead with the shoulder clear of carried equipment.
  guardTurn?: number;
  approachPower?: number;
  recoveryPower?: number;
  // Radians of pitch and ground pivot in metres at full extension.
  lean?: number;
  toeReach?: number;
  // Follow the measured return beyond the tile midpoint beside a raised guard.
  closeStep?: boolean;
};

/** Convert evenly spaced millimetre samples around a guard cycle into model metres. */
export const sampleGuardSpacing = (distances: readonly number[], cycle: number) => {
  const phase = cycle * distances.length;
  const i = Math.floor(phase);
  const from = distances[i];
  const to = distances[(i + 1) % distances.length];
  if (!from || !to) throw new Error("Missing guard spacing");
  return MathUtils.lerp(from, to, phase - i) / 1000;
};
