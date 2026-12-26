import { createHexGrid, PathCalculator, type TerrainHex } from "@/libs/hexgrid";
import type { NormalizedSectorMap } from "@/libs/sector-map/types";

export interface WindowNavEntry {
  sector: number;
  dx: number;
  dy: number;
  map: NormalizedSectorMap;
}

/**
 * A single logical hex grid spanning the whole 3x3 sector window, so paths,
 * hover highlights and continuous walks cross sector borders as if the world
 * were one map. Walkability/cost are composed from the 9 authored maps; the
 * center sector sits at unified offset (W, H). This grid is used for
 * PATHFINDING and adjacency only - rendering still uses the per-sector grids,
 * so the returned tiles are mapped back to (dx, dy, local col/row).
 */
export interface WindowNav {
  height: number;
  pathFinder: PathCalculator;
  toUnified: (
    dx: number,
    dy: number,
    col: number,
    row: number,
  ) => TerrainHex | undefined;
  fromUnified: (tile: TerrainHex) => {
    dx: number;
    dy: number;
    col: number;
    row: number;
  };
  /**
   * Offsets and sectors of the window this grid was built from. The window recenters as the
   * character crosses borders, so a path resolves its offsets here rather than in a newer window.
   */
  offsetOf: (sector: number) => { dx: number; dy: number } | undefined;
  sectorAt: (dx: number, dy: number) => number | undefined;
}

/**
 * Composes up to 9 authored sector maps into one unified 3W x 3H hex grid for
 * cross-border pathfinding (rendering stays per-sector); the center sector
 * occupies unified offset (W, H). Rotated cube-edge-seam neighbors and missing
 * (polar) neighbors are marked impassable (blocked, cost 9999) so paths stop
 * cleanly at those borders. All existing terrain is traversable; zero-cost
 * palette entries use the standard walking cost. Returns null without a map.
 */
export const buildWindowNav = (
  entries: WindowNavEntry[],
  hexsize: number,
): WindowNav | null => {
  const first = entries[0]?.map;
  if (!first) return null;
  const W = first.width;
  const H = first.height;
  const columns = 3 * W,
    rows = 3 * H;
  const grid = createHexGrid(hexsize, 0, 0, {
    x: -hexsize * 0.5,
    y: -hexsize * 0.5,
  });
  // Steering only samples adjacent cells. Materialise the full 3x3 grid
  // on the first path or terrain query, reusing any cells already sampled.
  const costs = new Float64Array(columns * rows);
  const byCell = new Array<TerrainHex | undefined>(costs.length);
  const tileAt = (index: number) => {
    const cached = byCell[index];
    if (cached) return cached;
    const tile = grid.createHex({
      col: index % columns,
      row: Math.floor(index / columns),
    });
    tile.blocked = !costs[index];
    tile.cost = costs[index] || 9999;
    byCell[index] = tile;
    return tile;
  };
  let pathFinder: PathCalculator | undefined;
  for (const { dx, dy, map } of entries) {
    if (Math.abs(dx) > 1 || Math.abs(dy) > 1) continue;
    const origin = (dy + 1) * H * columns + (dx + 1) * W;
    for (const { x, y, walkCost } of map.tiles) {
      if (x < 0 || x >= W || y < 0 || y >= H) continue;
      costs[origin + y * columns + x] = (walkCost || 1) + 1;
    }
  }
  return {
    height: H,
    get pathFinder() {
      if (!pathFinder) {
        grid.setHexes(Array.from({ length: costs.length }, (_, i) => tileAt(i)));
        pathFinder = new PathCalculator(grid);
      }
      return pathFinder;
    },
    toUnified: (dx, dy, col, row) => {
      const unifiedCol = (dx + 1) * W + col,
        unifiedRow = (dy + 1) * H + row;
      if (
        unifiedCol < 0 ||
        unifiedCol >= columns ||
        unifiedRow < 0 ||
        unifiedRow >= rows
      )
        return undefined;
      return tileAt(unifiedRow * columns + unifiedCol);
    },
    fromUnified: (tile) => {
      const dx = Math.floor(tile.col / W) - 1;
      const dy = Math.floor(tile.row / H) - 1;
      return { dx, dy, col: tile.col - (dx + 1) * W, row: tile.row - (dy + 1) * H };
    },
    offsetOf: (sector) => {
      const entry = entries.find((candidate) => candidate.sector === sector);
      return entry ? { dx: entry.dx, dy: entry.dy } : undefined;
    },
    sectorAt: (dx, dy) =>
      entries.find((candidate) => candidate.dx === dx && candidate.dy === dy)?.sector,
  };
};
