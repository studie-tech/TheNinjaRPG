import { createNoise2D } from "simplex-noise";
import {
  COMBAT_BORDER_BOTTOM,
  COMBAT_BORDER_LEFT,
  COMBAT_BORDER_RIGHT,
  COMBAT_BORDER_TOP,
} from "@/libs/combat/constants";
import type { ReturnedBattle } from "@/libs/combat/types";
import { getBattleGrid } from "@/libs/combat/util";
import { stackedHexWidths, type TerrainHex } from "@/libs/hexgrid";
import {
  getProceduralTerrain,
  proceduralDecoration,
} from "@/libs/rendering/proceduralBiomes";
import type { WorldSpriteDescription } from "@/libs/rendering/sectorSprites";
/** Seed navigation costs and scenery once, independently of the field's rendering projection. */
export const prepareCombatField = (
  width: number,
  battle: ReturnedBattle,
  prng: () => number,
  lightLayout: boolean,
) => {
  const hexSize = width / stackedHexWidths(battle.width);
  const noise = createNoise2D(prng),
    assets = createNoise2D(prng);
  const grid = getBattleGrid(hexSize, battle, {
    x: -hexSize * 0.5,
    y: -hexSize * 0.5,
  });
  const sample = (tile: TerrainHex) => {
    const x = tile.col / battle.width - 0.5,
      y = tile.row / battle.height - 0.5;
    tile.level = noise(x, y) / 2 + 0.5;
    tile.assetStrength = assets(x, y) / 2 + 0.5;

    tile.spec = getProceduralTerrain(tile, battle.background).spec;
    tile.asset = tile.spec.key;
    return tile.spec.key;
  };
  const scenery: WorldSpriteDescription[] = [];
  for (const tile of grid) {
    const key = sample(tile);
    const { cost, description } = proceduralDecoration(prng, key, tile);
    tile.cost = cost;
    if (
      !lightLayout &&
      description &&
      (!isCombatTile(tile, battle) || description.small)
    ) {
      // Anchor upright props on the far side of their hex, leaving the foreground
      // for fighters. The sprite baseline depends on image height, not root position.
      if (!description.small)
        description.groundPoint = {
          x: tile.x + (description.x - tile.x) * 0.7,
          y: tile.y + tile.height * 0.28,
        };
      scenery.push(description);
    }
  }
  return { grid, sample, scenery: scenery.sort((a, b) => b.groundY - a.groundY) };
};

export const isCombatTile = (
  tile: { col: number; row: number },
  battle: Pick<ReturnedBattle, "width" | "height">,
) =>
  tile.col >= COMBAT_BORDER_LEFT &&
  tile.col < battle.width - COMBAT_BORDER_RIGHT &&
  tile.row >= COMBAT_BORDER_BOTTOM &&
  tile.row < battle.height - COMBAT_BORDER_TOP;
