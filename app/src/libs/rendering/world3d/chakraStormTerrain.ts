import alea from "alea";
import { CS_ARENA_HALF, CS_STAGE_INFO, type CsStage } from "@/libs/chakraStorm/content";
import { csGroundLayout } from "@/libs/chakraStorm/sim";
import {
  arenaDressing,
  createWorldArenaTerrain,
  prepareWorldArenaTerrain,
} from "@/libs/rendering/world3d/arenaTerrain";

/** Simulation distances remain isotropic metres across movement, collisions, pickups and effects. */
export const CHAKRA_STORM_UNIT = 1.5;

/** Surround every legal player position with ground for a rotating camera. */
export const CHAKRA_STORM_MARGIN = 28;

/** Align regional scenery with the run's ponds and solid obstacle centres. */
export const prepareChakraStormTerrain = (seed: string, stage: CsStage) => {
  const ground = csGroundLayout(seed, stage);
  const plan = prepareWorldArenaTerrain({
    seed: `${seed}:${stage}`,
    half: CS_ARENA_HALF,
    margin: CHAKRA_STORM_MARGIN,
    // A pond spans several hexes while trees keep their height beside a character.
    unitsPerHex: 2,
    biome: CS_STAGE_INFO[stage].biome,
    ponds: ground.ponds,
    blocks: ground.obstacles,
    unit: CHAKRA_STORM_UNIT,
  });
  return {
    ...plan,
    dressing: arenaDressing(
      plan,
      Math.floor(alea(seed, stage)() * 0xffffffff),
      (x, y) => Math.max(Math.abs(x), Math.abs(y)) < CS_ARENA_HALF + 2,
    ),
  };
};

/** Load the stage and release its scenery if the run ends during setup. */
export const createChakraStormTerrain = (
  seed: string,
  stage: CsStage,
  signal: AbortSignal,
) =>
  createWorldArenaTerrain(
    () => prepareChakraStormTerrain(seed, stage),
    signal,
    "Chakra Storm",
  );
