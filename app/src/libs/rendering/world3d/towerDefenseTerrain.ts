import alea from "alea";
import { fieldObstacleDescription } from "@/libs/rendering/proceduralBiomes";
import { getVillageRoadLayout } from "@/libs/rendering/villageLandscape";
import {
  createWorldArenaTerrain,
  prepareWorldArenaTerrain,
} from "@/libs/rendering/world3d/arenaTerrain";
import { WORLD_HEX_RADIUS } from "@/libs/rendering/world3d/terrain";
import { TD_SPAWN_RADIUS } from "@/libs/towerDefense/balance";

/** Metres per continuous simulation unit, shared by every range, movement and targeting pass. */
export const TOWER_DEFENSE_UNIT = 1.5;

/** Clear the full approach circle and frame it with a seeded woodland edge. */
export const prepareWorldTowerDefenseTerrain = (seed: string) => {
  const field = prepareWorldArenaTerrain({
    biome: "ground",
    half: TD_SPAWN_RADIUS + 5,
    margin: 22,
    unitsPerHex: (2 * WORLD_HEX_RADIUS) / TOWER_DEFENSE_UNIT,
    unit: TOWER_DEFENSE_UNIT,
    seed,
    ponds: [],
    blocks: [],
  });
  // Dry patches roll boulders as small desert props. Only keep low meadow
  // cover in the clearing so enemies never pass through those rocks.
  const scenery = field.scenery.filter((entry) => {
    const point = { x: entry.x, y: entry.groundY };
    const { x, y } = field.simulationPoint(point);
    return (
      Math.hypot(x, y) > TD_SPAWN_RADIUS + 1 ||
      field.grid.pointToHex(point, { allowOutside: false })?.spec?.key === "ground"
    );
  });
  const random = alea(seed);
  // Leave more room on the near side where crowns project over approaching raiders.
  const count = 58;
  for (let i = 0; i < count; i++) {
    const angle = ((i + random() * 0.8) * 2 * Math.PI) / count;
    const y = Math.sin(angle);
    const rock = random() < 0.24;
    const radius =
      TD_SPAWN_RADIUS + (rock ? 1 : 1.65 + Math.max(0, -y) * 3.8) + random() * 3.4;
    const p = field.terrainPoint(Math.cos(angle) * radius, y * radius);
    const tile = field.grid.pointToHex(p, { allowOutside: false });
    if (!tile || tile.spec?.isWater) continue;
    scenery.push(
      fieldObstacleDescription(
        rock ? "rock" : "tree",
        "ground",
        random(),
        p.x,
        p.y,
        tile.height,
        `grove:${i}`,
      ),
    );
  }
  const anchors = [];
  for (const tile of field.grid) {
    const { x, y } = field.simulationPoint(tile);
    if (Math.hypot(x, y) < TD_SPAWN_RADIUS + (y < 0 ? 6 : 3))
      anchors.push({ x: tile.col, y: tile.row });
  }
  return {
    ...field,
    scenery,
    dressing: {
      sector: Math.floor(random() * 0xffffffff),
      sites: [],
      roads: getVillageRoadLayout(field.grid, new Set()),
      walls: new Set<string>(),
      anchors,
    },
  };
};

/** Load the seeded defense field under the active run's cancellation signal. */
export const createWorldTowerDefenseTerrain = (seed: string, signal: AbortSignal) =>
  createWorldArenaTerrain(
    () => prepareWorldTowerDefenseTerrain(seed),
    signal,
    "Tower defense",
  );
