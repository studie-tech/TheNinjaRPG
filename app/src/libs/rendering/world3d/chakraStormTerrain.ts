import { Group } from "three";
import { CS_ARENA_HALF, CS_STAGE_INFO, type CsStage } from "@/libs/chakraStorm/content";
import { csGroundLayout } from "@/libs/chakraStorm/sim";
import { createArenaScenery } from "@/libs/rendering/world3d/arenaScenery";
import { prepareWorldArenaTerrain } from "@/libs/rendering/world3d/arenaTerrain";
import { createWorldTerrainMesh } from "@/libs/rendering/world3d/terrainMesh";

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

/** Own native ground and spatially culled scenery batches; failed cover loads never leave invisible blockers. */
export const createChakraStormTerrain = async (
  seed: string,
  stage: CsStage,
  signal: AbortSignal,
) => {
  signal.throwIfAborted();
  const plan = prepareChakraStormTerrain(seed, stage),
    container = new Group(),
    ground = new Group(),
    terrain = createWorldTerrainMesh(plan.data);
  ground.scale.setScalar(plan.scale);
  ground.position.copy(plan.offset);
  ground.add(terrain.container);
  container.add(ground);
  let scenery: Awaited<ReturnType<typeof createArenaScenery>> | undefined,
    disposed = false;
  const dispose = () => {
    if (disposed) return;
    disposed = true;
    terrain.dispose();
    scenery?.dispose();
    container.removeFromParent();
    signal.removeEventListener("abort", dispose);
  };
  signal.addEventListener("abort", dispose, { once: true });
  try {
    scenery = await createArenaScenery(plan, signal);
    signal.throwIfAborted();
    if (scenery.missingAssets) throw new Error("Chakra Storm scenery is unavailable");
    ground.add(scenery.container);
    return {
      container,
      point: plan.point,
      dispose,
      updateCulling: scenery.updateCulling,
    };
  } catch (error) {
    dispose();
    throw error;
  }
};
