import type { Grid } from "honeycomb-grid";
import type { TerrainHex } from "@/libs/hexgrid";
import {
  createTerrainField,
  isFlatZone,
  objectFootprints,
  sectorRelief,
  type TerrainCell,
} from "@/libs/rendering/terrainElevation";
import { hasWorldWaterDepth } from "@/libs/rendering/worldArt";
import type { NormalizedSectorMap } from "@/libs/sector-map/types";
/** Outside a shared field, stock water gets local depth and ice over flat land. */
export const createLocalWaterField = (grid: Grid<TerrainHex>) => {
  if (!grid.toArray().some((tile) => hasWorldWaterDepth(tile.spec))) return null;
  const cells = new Map<TerrainHex, TerrainCell>();
  for (const tile of grid)
    cells.set(tile, {
      isWater: tile.spec?.isWater,
      frost: terrainFrost(tile.spec?.key ?? ""),
      flat: true,
    });
  return createTerrainField(grid, cells);
};

/**
 * A sector tile as the terrain field sees it. Only the stock ocean has a seabed; any other
 * water is drawn as a flat surface, so the field holds it level instead of sinking it.
 */
export const sectorFieldCell = (
  tile: TerrainHex,
  options: {
    settled: boolean;
    footprints: ReadonlySet<TerrainHex>;
    relief: (col: number, row: number) => number;
  },
): TerrainCell => {
  const seabed = hasWorldWaterDepth(tile.spec);
  return {
    isWater: seabed,
    frost: terrainFrost(tile.spec?.key ?? ""),
    flat:
      options.settled ||
      !!tile.hasStructure ||
      isFlatZone(tile.zone) ||
      options.footprints.has(tile) ||
      (!seabed && !!tile.spec?.isWater),
    relief: options.relief(tile.col, tile.row),
  };
};

/** Standalone sector previews use the same relief and foundations as the travel window. */
export const createSectorTerrainField = (
  grid: Grid<TerrainHex>,
  {
    sector,
    map,
    villageType,
  }: {
    sector: number;
    map: NormalizedSectorMap;
    villageType?: string | null;
  },
) => {
  const options = {
    settled: !!villageType,
    footprints: objectFootprints(grid, map.objects),
    relief: sectorRelief(sector, map.width, map.height),
  };
  const cells = new Map<TerrainHex, TerrainCell>();
  for (const tile of grid) cells.set(tile, sectorFieldCell(tile, options));
  return createTerrainField(grid, cells);
};

/** Frost class of a stock terrain key; snow and ice coasts freeze their stock water. */
export const terrainFrost = (key: string): TerrainCell["frost"] =>
  key === "ice" ? "ice" : key === "snow" ? "snow" : undefined;
