import type { TerrainHex } from "@/libs/hexgrid";

/** Read climate from authored land. Pads reclaimed from ocean can use
 * another terrain palette and must not outvote the surrounding landscape. */
export const landscapeClimate = (grid: Iterable<TerrainHex>) => {
  let winter = 0,
    dry = 0,
    sand = 0;
  for (const tile of grid) {
    if (tile.spec?.key === "ice" || tile.spec?.key === "snow") winter++;
    else if (!tile.spec?.isWater && tile.battleBiome !== "ocean") {
      dry++;
      if (tile.battleBiome === "dessert" || tile.spec?.key === "dessert") sand++;
    }
  }
  if (winter > dry) return "winter";
  if (sand * 2 > dry + winter) return "arid";
  return "temperate";
};

/** Use the grid's shared climate classification for winter scenery. */
export const isWinterLandscape = (grid: Iterable<TerrainHex>) =>
  landscapeClimate(grid) === "winter";
