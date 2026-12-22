import alea from "alea";
import { createNoise2D } from "simplex-noise";
import type { CombatBiome } from "@/drizzle/constants";
import { createHexGrid, nameArenaTile, stackedHexWidths } from "@/libs/hexgrid";
import {
  getProceduralTerrain,
  proceduralDecoration,
} from "@/libs/rendering/proceduralBiomes";
import type { WorldSpriteDescription } from "@/libs/rendering/sectorSprites";

/** What a simulation fixes on its battlefield, in arena units. */
export interface ArenaField {
  /** Half the side of the battlefield the simulation plays on. */
  half: number;
  ponds: readonly { x: number; y: number; radius: number }[];
}

/**
 * A tile's level on a simulated battlefield: ponds sink to the biome's water hexes,
 * deepest at their middle, and the rest of the battlefield rises clear of any water the
 * noise made.
 */
export const arenaFieldLevel = (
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

/** Width of a hex in world pixels. */
const TD_HEX_SIZE = 100;
/**
 * Share of rolled ground details (grass, flowers, pebbles) the arena keeps. Procedural
 * ground rolls one on about half its tiles; published sector maps hold about one per
 * five tiles, and this keeps the arena to the same density.
 */
const TD_GROUND_DETAIL_SHARE = 0.4;

/**
 * Seed a biome arena with only small ground details within the hero's square zone.
 * The zone extends `openZoneTiles` columns and rows on either side of the centre.
 * A simulation field fixes the ponds and keeps the rest of the battlefield dry.
 */
export const prepareTowerDefenseField = (
  seed: string,
  size: number,
  openZoneTiles = 9,
  biome: CombatBiome = "ground",
  field?: ArenaField,
) => {
  const center = { col: Math.floor(size / 2), row: Math.floor(size / 2) };
  const grid = createHexGrid(TD_HEX_SIZE, size, size, {
    x: -TD_HEX_SIZE / 2,
    y: -TD_HEX_SIZE / 2,
  });
  // The simulation spans the stacked columns plus half a hex on each side.
  const unitPx = (TD_HEX_SIZE * (stackedHexWidths(size) + 1)) / (size + 1);
  const middle = grid.getHex(center);
  const centerPx = { x: middle?.x ?? 0, y: middle?.y ?? 0 };
  const prng = alea(seed),
    noise = createNoise2D(prng),
    assets = createNoise2D(prng);
  const scenery: WorldSpriteDescription[] = [];
  for (const tile of grid) {
    nameArenaTile(tile);
    tile.level = noise(tile.col / size - 0.5, tile.row / size - 0.5) / 2 + 0.5;
    tile.assetStrength = assets(tile.col / size - 0.5, tile.row / size - 0.5) / 2 + 0.5;
    if (field)
      tile.level = arenaFieldLevel(field, biome, tile.level, {
        x: (tile.x - centerPx.x) / unitPx,
        y: (tile.y - centerPx.y) / unitPx,
      });
    tile.spec = getProceduralTerrain(tile, biome).spec;
    tile.asset = tile.spec.key;
    const open =
      Math.max(Math.abs(tile.col - center.col), Math.abs(tile.row - center.row)) <=
      openZoneTiles;
    const { description } = proceduralDecoration(prng, tile.asset, tile, open);
    if (description && (!description.small || prng() < TD_GROUND_DETAIL_SHARE))
      scenery.push(description);
  }
  return {
    grid,
    scenery: scenery.sort((a, b) => b.groundY - a.groundY),
    unitPx,
    /** The arena's centre in world pixels. */
    center: centerPx,
  };
};
