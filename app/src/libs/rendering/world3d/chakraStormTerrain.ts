import { CS_ARENA_HALF, CS_STAGE_INFO, type CsStage } from "@/libs/chakraStorm/content";
import { csGroundLayout } from "@/libs/chakraStorm/sim";
import {
  createWorldArenaTerrain,
  prepareWorldArenaTerrain,
} from "@/libs/rendering/world3d/arenaTerrain";

/** Simulation distances remain isotropic metres across movement, collisions, pickups and effects. */
export const CHAKRA_STORM_UNIT = 1.5;

/** Use the run's actual ponds and solid obstacle centres rather than an unrelated decorative field. */
export const prepareChakraStormTerrain = (seed: string, stage: CsStage) => {
  const ground = csGroundLayout(seed, stage);
  const plan = prepareWorldArenaTerrain({
    seed: `${seed}:${stage}`,
    half: CS_ARENA_HALF,
    biome: CS_STAGE_INFO[stage].biome,
    ponds: ground.ponds,
    blocks: ground.obstacles,
    unit: CHAKRA_STORM_UNIT,
  });
  // Human-scale cover keeps trunks and boulders readable beside the fighting characters.
  for (const description of plan.scenery) {
    if (!description.id.startsWith("block:")) continue;
    const obstacle = ground.obstacles[Number(description.id.slice(6))];
    if (obstacle) description.size *= obstacle.kind === "tree" ? 2.4 : 1.3;
  }
  return plan;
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
