import alea from "alea";
import { createNoise2D } from "simplex-noise";
import { Group, Vector3 } from "three";
import type { CombatBiome } from "@/drizzle/constants";
import { HEX_ASPECT_RATIO } from "@/drizzle/constants";
import { createHexGrid, type TerrainHex } from "@/libs/hexgrid";
import {
  fieldObstacleDescription,
  getProceduralTerrain,
  proceduralDecoration,
} from "@/libs/rendering/proceduralBiomes";
import { generateFieldTerrain } from "@/libs/rendering/sectorGenerationClient";
import type { WorldSpriteDescription } from "@/libs/rendering/sectorSprites";
import { terrainFrost } from "@/libs/rendering/terrainData";
import {
  applyTerrainField,
  createTerrainField,
  type TerrainCell,
} from "@/libs/rendering/terrainElevation";
import { getVillageRoadLayout } from "@/libs/rendering/villageLandscape";
import { createArenaScenery } from "@/libs/rendering/world3d/arenaScenery";
import type { SectorDressing } from "@/libs/rendering/world3d/sectorDressing";
import {
  WORLD_HEX_RADIUS,
  worldGroundHeight,
  worldGroundPoint,
} from "@/libs/rendering/world3d/terrain";
import { createWorldTerrainMesh } from "@/libs/rendering/world3d/terrainMesh";

/** What a simulation fixes on its battlefield, in arena units. */
interface ArenaField {
  /** Half the side of the battlefield the simulation plays on. */
  half: number;
  ponds: readonly { x: number; y: number; radius: number }[];
}

/**
 * A tile's level on a simulated battlefield: ponds sink to the biome's water hexes,
 * deepest at their middle, and the rest of the battlefield rises clear of any water the
 * noise made.
 */
const arenaFieldLevel = (
  field: ArenaField,
  biome: CombatBiome,
  level: number,
  at: { x: number; y: number },
) => {
  for (const pond of field.ponds) {
    const dx = at.x - pond.x,
      dy = at.y - pond.y;
    const share = Math.sqrt(dx * dx + dy * dy) / pond.radius;
    if (share >= 1) continue;
    // The biome's own bands: deep water to a shallow rim in the lowlands, an oasis with
    // a damp shore in the desert, and lakes under ice in the snow.
    if (biome === "dessert") return share < 0.65 ? 0.02 : 0.07;
    if (biome === "snow" || biome === "ice") return share < 0.5 ? 0.07 : 0.15;
    return share < 0.4 ? 0.02 : share < 0.75 ? 0.07 : 0.12;
  }
  const inside = Math.max(Math.abs(at.x), Math.abs(at.y)) <= field.half + 0.5;
  if (!inside) return level;
  const dry =
    biome === "dessert" ? 0.12 : biome === "snow" || biome === "ice" ? 0.3 : 0.22;
  return Math.max(dry, level);
};

/** Lay out a regular physical field from simulation ponds and solid obstacles, retaining a raised landscape apron. */
export const prepareWorldArenaTerrain = (
  options: ArenaField & {
    biome: CombatBiome;
    seed: string;
    /** Space terrain and scenery at sector scale independently of the simulation's movement units. */
    unitsPerHex?: number;
    blocks: readonly { x: number; y: number; kind: string }[];
    margin?: number;
    depthMargin?: number;
    unit?: number;
  },
) => {
  const biome = options.biome,
    unitsPerHex = options.unitsPerHex ?? 1,
    margin = options.margin ?? 8,
    reach = (options.half + margin) / unitsPerHex,
    depth = (options.half + (options.depthMargin ?? margin)) / unitsPerHex;
  const columns = Math.ceil((2 * reach) / 0.75),
    rows = Math.ceil((2 * depth) / (Math.sqrt(3) / 2));
  const grid = createHexGrid(100, columns, rows, { x: 0, y: 0 });
  const middle = grid.getHex({
    col: Math.floor(columns / 2),
    row: Math.floor(rows / 2),
  });
  if (!middle) throw new Error("The arena has no ground");
  const width = middle.width / unitsPerHex,
    yUnit = (width * HEX_ASPECT_RATIO * 2) / Math.sqrt(3);
  const nativeCentre = worldGroundPoint(middle, middle.width),
    scale = ((options.unit ?? 1.5) * unitsPerHex) / (2 * WORLD_HEX_RADIUS);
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
  const cells = new Map<TerrainHex, TerrainCell>();
  for (const tile of grid) {
    const at = simulationPoint(tile);
    tile.level = arenaFieldLevel(
      options,
      biome,
      noise(at.x * 0.04, at.y * 0.04) / 2 + 0.5,
      at,
    );
    tile.assetStrength = detail(at.x * 0.04, at.y * 0.04) / 2 + 0.5;
    tile.spec = getProceduralTerrain(tile, biome).spec;
    const inside = Math.max(Math.abs(at.x), Math.abs(at.y)) < options.half + 1;
    const prop = proceduralDecoration(random, tile.spec.key, tile, inside).description;
    if (prop && (!prop.small || random() < 0.4)) scenery.push(prop);
    cells.set(tile, {
      isWater: tile.spec.isWater,
      frost: terrainFrost(tile.spec.key),
      flat: inside,
      relief: tile.level * 2 - 1,
    });
  }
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

/** Apply the sector's woodland, ground cover and contact shading outside the playable clearing. */
export const arenaDressing = (
  field: ReturnType<typeof prepareWorldArenaTerrain>,
  sector: number,
  clear: (x: number, y: number) => boolean,
): SectorDressing => {
  const anchors = [];
  for (const tile of field.grid) {
    const { x, y } = field.simulationPoint(tile);
    if (clear(x, y)) anchors.push({ x: tile.col, y: tile.row });
  }
  return {
    sector,
    sites: [],
    roads: getVillageRoadLayout(field.grid, new Set()),
    walls: new Set(),
    anchors,
  };
};

/** Own the arena ground and scenery together so a failed load cannot leave invisible cover. */
export const createWorldArenaTerrain = async (
  prepare: () => Pick<
    ReturnType<typeof prepareWorldArenaTerrain>,
    "grid" | "scenery" | "scale" | "offset" | "point"
  > & { dressing?: SectorDressing },
  signal: AbortSignal,
  label: string,
) => {
  signal.throwIfAborted();
  const plan = prepare();
  const data = await generateFieldTerrain(plan.grid, signal);
  signal.throwIfAborted();
  const container = new Group(),
    ground = new Group(),
    terrain = createWorldTerrainMesh(data, [], plan.dressing ? plan.offset : undefined);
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
    scenery = await createArenaScenery(
      plan,
      signal,
      plan.dressing && { ...plan.dressing, shade: terrain.shade },
    );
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
