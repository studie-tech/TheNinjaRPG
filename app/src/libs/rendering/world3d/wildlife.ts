import { MathUtils } from "three";
import { type WanderLeg, WILDLIFE_TURN_MS } from "@/libs/overworldWander";
import { WORLD_HEX_RADIUS } from "@/libs/sector-map/footing";

// Metres travelled by a planted foot over one walk cycle, measured on the
// unscaled rigs. The size multiplier preserves the placement's authored scale.
const species = new Map([
  ["dune-camel", { size: 0.84, stride: 0.48, cadence: 1.35 }],
  ["ice-bear", { size: 0.9, stride: 0.48, cadence: 1.25 }],
  ["red-deer", { size: 0.82, stride: 0.475, cadence: 1.45 }],
  ["tundra-reindeer", { size: 0.84, stride: 0.48, cadence: 1.4 }],
  ["bristleback-boar", { size: 0.8, stride: 0.505, cadence: 1.55 }],
  ["red-fox", { size: 0.75, stride: 0.37, cadence: 1.85 }],
  ["meadow-rabbit", { size: 0.72, stride: 0.35, cadence: 2.1 }],
]);

/** Time a herd's shared route at a comfortable cadence for its displayed size. */
export const wildlifeWalk = (profile: string, placementScale: number) => {
  const animal = species.get(profile);
  if (!animal) return;
  const scale = placementScale * animal.size;
  const stride = scale * animal.stride;
  const spacing = WORLD_HEX_RADIUS * Math.sqrt(3);
  return {
    scale,
    stride,
    stepMs: Math.round((1000 * spacing) / (stride * animal.cadence)),
  };
};

/** Stop at a detour's corner and face the outgoing stretch before moving again. */
export const wildlifeSegment = (leg: WanderLeg, into: number, split: number) => {
  const elapsed = into - leg.departAt;
  const duration = leg.walkMs - (split < 1 ? WILDLIFE_TURN_MS : 0);
  const first = duration * split;
  const second = split < 1 && elapsed >= first;
  return {
    second,
    progress: second
      ? wildlifeProgress(elapsed - first - WILDLIFE_TURN_MS, duration - first)
      : wildlifeProgress(elapsed, first),
    facing: elapsed >= -WILDLIFE_TURN_MS && leg.walkMs > 0,
  };
};

/** Ease into and out of a straight stretch, keeping a steady pace between foot plants. */
const wildlifeProgress = (elapsed: number, duration: number) => {
  if (duration <= 0) return 1;
  const ramp = Math.min(420, duration / 2);
  const t = MathUtils.clamp(elapsed, 0, duration);
  const edge = Math.min(t, duration - t);
  const distance = edge < ramp ? (edge * edge) / (2 * ramp) : edge - ramp / 2;
  const progress = distance / (duration - ramp);
  return t < duration / 2 ? progress : 1 - progress;
};
