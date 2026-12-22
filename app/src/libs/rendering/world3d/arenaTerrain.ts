import alea from "alea";
import { createNoise2D } from "simplex-noise";
import { Group, Vector3 } from "three";
import type { CombatBiome } from "@/drizzle/constants";
import { HEX_ASPECT_RATIO } from "@/drizzle/constants";
import { createHexGrid } from "@/libs/hexgrid";
import {
  fieldObstacleDescription,
  getProceduralTerrain,
  proceduralDecoration,
} from "@/libs/rendering/proceduralBiomes";
import { arenaFieldLevel } from "@/libs/rendering/scenes/towerDefenseTerrain";
import type { WorldSpriteDescription } from "@/libs/rendering/sectorSprites";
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

/** Lay out a regular physical field from simulation ponds and solid obstacles, retaining a raised landscape apron. */
export const prepareWorldArenaTerrain = (options: {
  biome: CombatBiome;
  half: number;
  seed: string;
  ponds: readonly { x: number; y: number; radius: number }[];
  blocks: readonly { x: number; y: number; kind: string }[];
  margin?: number;
  unit?: number;
}) => {
  const biome = options.biome,
    reach = options.half + (options.margin ?? 8);
  const columns = Math.ceil((2 * reach) / 0.75),
    rows = Math.ceil((2 * reach) / (Math.sqrt(3) / 2));
  const grid = createHexGrid(100, columns, rows, { x: 0, y: 0 });
  const middle = grid.getHex({
    col: Math.floor(columns / 2),
    row: Math.floor(rows / 2),
  });
  if (!middle) throw new Error("The arena has no ground");
  const width = middle.width,
    yUnit = (width * HEX_ASPECT_RATIO * 2) / Math.sqrt(3);
  const nativeCentre = worldGroundPoint(middle, width),
    scale = (options.unit ?? 1.5) / (2 * WORLD_HEX_RADIUS);
  const terrainPoint = (x: number, y: number) => ({
    x: middle.x + x * width,
    y: middle.y + y * yUnit,
  });
  const simulationPoint = (p: { x: number; y: number }) => ({
    x: (p.x - middle.x) / width,
    y: (p.y - middle.y) / yUnit,
  });
  const random = alea(options.seed),
    noise = createNoise2D(random),
    detail = createNoise2D(random);
  const scenery: WorldSpriteDescription[] = [];
  const field = { half: options.half, ponds: [...options.ponds], obstacles: [] };
  for (const tile of grid) {
    const at = simulationPoint(tile);
    tile.level = arenaFieldLevel(
      field,
      biome,
      noise(at.x * 0.04, at.y * 0.04) / 2 + 0.5,
      at,
    );
    tile.assetStrength = detail(at.x * 0.04, at.y * 0.04) / 2 + 0.5;
    tile.spec = getProceduralTerrain(tile, biome).spec;
    const inside = Math.max(Math.abs(at.x), Math.abs(at.y)) < options.half + 1;
    const prop = proceduralDecoration(random, tile.spec.key, tile, inside).description;
    if (prop && (!prop.small || random() < 0.4)) scenery.push(prop);
  }
  const cells = new Map(
    [...grid].map((tile) => {
      const at = simulationPoint(tile),
        spec = tile.spec;
      if (!spec) throw new Error("The arena has no terrain material");
      return [
        tile,
        {
          isWater: spec.isWater,
          frost: terrainFrost(spec.key),
          flat: Math.max(Math.abs(at.x), Math.abs(at.y)) < options.half + 1,
          relief: tile.level * 2 - 1,
        },
      ] as const;
    }),
  );
  applyTerrainField(
    grid,
    createTerrainField(grid, cells),
    (tile) => !!tile.spec?.isWater,
  );
  for (const [i, block] of options.blocks.entries()) {
    if (block.kind !== "tree" && block.kind !== "rock") continue;
    const p = terrainPoint(block.x, block.y);
    scenery.push(
      fieldObstacleDescription(
        block.kind,
        biome,
        random(),
        p.x,
        p.y,
        middle.height,
        `block:${i}`,
      ),
    );
  }
  const height = (x: number, y: number) => {
    const tile = grid.pointToHex(terrainPoint(x, y), { allowOutside: false });
    return tile ? worldGroundHeight(tile) * scale : 0;
  };
  return {
    grid,
    scenery,
    data: buildWorldTerrain(grid),
    scale,
    offset: new Vector3(-nativeCentre.x * scale, 0, -nativeCentre.z * scale),
    terrainPoint,
    simulationPoint,
    height,
    point: (x: number, y: number, above = 0, target = new Vector3()) =>
      target.set(
        x * (options.unit ?? 1.5),
        height(x, y) + above,
        -y * (options.unit ?? 1.5),
      ),
  };
};

/** Own the arena ground and scenery together so a failed load cannot leave invisible cover. */
export const createWorldArenaTerrain = async (
  prepare: () => Pick<
    ReturnType<typeof prepareWorldArenaTerrain>,
    "grid" | "scenery" | "data" | "scale" | "offset" | "point"
  >,
  signal: AbortSignal,
  label: string,
) => {
  signal.throwIfAborted();
  const plan = prepare(),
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
    if (disposed) scenery.dispose();
    signal.throwIfAborted();
    if (scenery.missingAssets) throw new Error(`${label} scenery is unavailable`);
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
