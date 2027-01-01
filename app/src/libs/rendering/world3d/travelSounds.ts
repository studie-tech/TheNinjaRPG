import { MathUtils } from "three";
import type { TerrainHex } from "@/libs/hexgrid";
import type { TrackSurface } from "@/libs/rendering/world3d/travelTracks";

// The sprite stores a pair per surface followed by two takeoffs. Leave 40 ms
// of silence between slices to keep codec padding out of the next contact.
const firstSlot = { ground: 0, dessert: 2, snow: 4, stone: 6, ocean: 8, ice: 10 };
const cue = (slot: number, rate: number, volume: number) => ({
  offset: slot * 0.4,
  duration: 0.36,
  rate,
  volume,
});

export type TravelSound = ReturnType<typeof cue>;

/** A short cloth snap on push-off and a brighter air burst on the second jump. */
export const jumpSound = (midair: boolean) =>
  midair ? cue(13, 1, 0.34) : cue(12, 1, 0.36);

/** Use the ground under a foot for both its track and its sound. Hard surfaces use stone. */
export const footfallSurface = (
  tile: TerrainHex,
  winter = false,
): ReturnType<TrackSurface> => {
  if (tile.spec?.isWater) return tile.frozen ? "ice" : "ocean";
  if (winter && tile.battleBiome === "ocean") return "snow";
  const key = tile.spec?.key;
  if (key === "ground" || key === "snow" || key === "dessert" || key === "ice")
    return key;
};

/** Harden the contact on roofs and paths, and accent the first plant after a jump. */
export const footfallSound = (
  surface: ReturnType<TrackSurface>,
  step: number,
  speed: number,
  landing: boolean,
) => {
  const slot = firstSlot[surface ?? "stone"] + (step % 2);
  if (landing) return cue(slot, 0.82, 0.42);
  const run = MathUtils.smoothstep(speed, 3, 7);
  return cue(slot, 0.96 + 0.16 * run, 0.2 + 0.08 * run);
};

/** Alternate the two stone or foliage contacts on successive strokes. */
export const gatheringSound = (mine: boolean, strike: number) =>
  cue(
    (mine ? firstSlot.stone : firstSlot.ground) + (strike % 2),
    mine ? 1.38 : 0.83,
    mine ? 0.46 : 0.32,
  );

/** A single scuff as the quarry breaks cover, lower than a running footstep. */
export const quarrySound = (surface: ReturnType<TrackSurface>) =>
  cue(firstSlot[surface ?? "ground"] + 1, 0.79, 0.34);
