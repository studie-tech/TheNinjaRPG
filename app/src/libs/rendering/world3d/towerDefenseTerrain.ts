import { Group, Vector3 } from "three";
import { HEX_ASPECT_RATIO } from "@/drizzle/constants";
import { prepareTowerDefenseField } from "@/libs/rendering/scenes/towerDefenseTerrain";
import { terrainFrost } from "@/libs/rendering/terrainData";
import {
  applyTerrainField,
  createTerrainField,
} from "@/libs/rendering/terrainElevation";
import { createArenaScenery } from "@/libs/rendering/world3d/arenaScenery";
import {
  buildWorldTerrain,
  WORLD_HEX_RADIUS,
  worldGroundHeight,
  worldGroundPoint,
} from "@/libs/rendering/world3d/terrain";
import { createWorldTerrainMesh } from "@/libs/rendering/world3d/terrainMesh";
import { TD_SPAWN_RADIUS } from "@/libs/towerDefense/balance";

/** Metres per continuous simulation unit, shared by every range, movement and targeting pass. */
export const TOWER_DEFENSE_UNIT = 1.5;

/** Prepare equilateral hexes with a level fighting field and a raised, unplayable surrounding landscape. */
export const prepareWorldTowerDefenseTerrain = (seed: string) => {
  const field = prepareTowerDefenseField(seed, 39, { tiles: 18 }, "ground", {
    half: 16,
    ponds: [],
    obstacles: [],
  });
  const middle = field.grid.getHex({ col: 19, row: 19 });
  if (!middle) throw new Error("Tower defense has no arena ground");
  const nativeCentre = worldGroundPoint(middle, middle.width),
    scale = TOWER_DEFENSE_UNIT / (2 * WORLD_HEX_RADIUS),
    yUnit = (middle.width * HEX_ASPECT_RATIO * 2) / Math.sqrt(3),
    cells = new Map(
      [...field.grid].map((tile) => {
        const look = field.looks.get(`${tile.col},${tile.row}`);
        if (!look) throw new Error("Tower defense ground material is unavailable");
        tile.spec = look.spec;
        return [
          tile,
          {
            isWater: look.spec.isWater,
            frost: terrainFrost(look.spec.key),
            relief: tile.level * 2 - 1,
            flat:
              Math.abs(tile.x - middle.x) / middle.width < TD_SPAWN_RADIUS + 1.5 &&
              Math.abs(tile.y - middle.y) / yUnit < TD_SPAWN_RADIUS + 1.5,
          },
        ] as const;
      }),
    );
  applyTerrainField(
    field.grid,
    createTerrainField(field.grid, cells),
    (tile) => !!tile.spec?.isWater,
  );
  return {
    ...field,
    data: buildWorldTerrain(field.grid),
    scale,
    offset: new Vector3(-nativeCentre.x * scale, 0, -nativeCentre.z * scale),
    /** Actor centres and ray-plane picks use isotropic simulation coordinates, independent of painted pixel Y. */
    point: (x: number, y: number, above = 0, target = new Vector3()) => {
      const tile = field.grid.pointToHex(
        { x: middle.x + x * middle.width, y: middle.y + y * yUnit },
        { allowOutside: false },
      );
      return target.set(
        x * TOWER_DEFENSE_UNIT,
        (tile ? worldGroundHeight(tile) * scale : 0) + above,
        -y * TOWER_DEFENSE_UNIT,
      );
    },
  };
};

/** Own the arena's shared ground and scenery batches; cancellation releases late model reads. */
export const createWorldTowerDefenseTerrain = async (
  seed: string,
  signal: AbortSignal,
) => {
  signal.throwIfAborted();
  const plan = prepareWorldTowerDefenseTerrain(seed),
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
    if (scenery.missingAssets) throw new Error("Tower defense scenery is unavailable");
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
