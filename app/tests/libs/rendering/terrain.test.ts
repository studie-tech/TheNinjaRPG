import { describe, expect, it } from "bun:test";
import alea from "alea";
import { PathCalculator } from "@/libs/hexgrid";
import { buildWindowNav } from "@/libs/sector-map/navigation";
import { prepareSectorGrid } from "@/libs/sector-map/sector-grid";
import { mergeTerrainSpecs } from "@/libs/sector-map/terrains";
import type { NormalizedSectorMap } from "@/libs/sector-map/types";
import {
  isReachableCoordinate,
  isWalkableCoordinate,
} from "@/libs/sector-map/validation";
import { sectorMap } from "../../setup/sectorMap";

const mapOf = (width: number, height: number): NormalizedSectorMap =>
  sectorMap(
    width,
    height,
    (x, y) => {
      const terrain =
        ["ground", "ocean", "dessert", "ice", "snow"][(x + y) % 5] ?? "ground";
      return {
        terrain,
        battleBiome:
          terrain === "dessert"
            ? "dessert"
            : terrain === "ice"
              ? "ice"
              : terrain === "snow"
                ? "snow"
                : terrain === "ocean"
                  ? "ocean"
                  : "ground",
      };
    },
    { sector: 724, name: "Terrain map", anchors: [] },
  );
const prepare = (map: NormalizedSectorMap) =>
  prepareSectorGrid(
    1024,
    alea(map.sector + 1),
    1,
    [],
    map,
    mergeTerrainSpecs([]),
    null,
  );
describe("sector navigation", () => {
  it("preserves positive fractional terrain costs in both navigation grids", () => {
    const map = mapOf(1, 1);
    map.tiles[0]!.walkCost = 0.5;
    expect(prepare(map).grid.getHex({ col: 0, row: 0 })?.cost).toBe(1.5);
    expect(
      buildWindowNav([{ sector: map.sector, dx: 0, dy: 0, map }], 10)?.toUnified(
        0,
        0,
        0,
        0,
      )?.cost,
    ).toBe(1.5);
  });

  it.each(["ground", "dessert", "snow", "ice", "ocean"] as const)(
    "keeps shaded %s walkable in rendering, window navigation and server validation",
    (terrain) => {
      const map = mapOf(3, 1);
      map.tiles = map.tiles.map((tile) => ({
        ...tile,
        terrain,
        battleBiome: terrain,
        blocked: tile.x === 1,
        walkCost: tile.x === 1 ? 0 : 1,
      }));
      const before = structuredClone(map);
      const { grid } = prepare(map);
      const tile = grid.getHex({ col: 1, row: 0 })!;
      expect(tile.blocked).toBe(false);
      expect(tile.cost).toBe(2);
      expect(
        new PathCalculator(grid).getShortestPath(
          grid.getHex({ col: 0, row: 0 })!,
          tile,
        ),
      ).toBeDefined();
      const nav = buildWindowNav([{ sector: map.sector, dx: 0, dy: 0, map }], 10)!;
      expect(nav.toUnified(0, 0, 1, 0)?.blocked).toBe(false);
      expect(isWalkableCoordinate(map, { x: 1, y: 0 })).toBe(true);
      expect(isReachableCoordinate(map, { x: 0, y: 0 }, { x: 2, y: 0 })).toBe(true);
      expect(isWalkableCoordinate(map, { x: -1, y: 0 })).toBe(false);
      // Movement does not rewrite the authored palette or its shaded appearance.
      expect(map).toEqual(before);
    },
  );
});
