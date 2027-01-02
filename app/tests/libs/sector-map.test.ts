import { describe, expect, it } from "bun:test";
import {
  mergeTerrainSpecs,
  resolveStructureTerrainSpec,
} from "@/libs/sector-map/terrains";
import type {
  NormalizedSectorMap,
  NormalizedSectorTile,
} from "@/libs/sector-map/types";
import {
  isReachableCoordinate,
  validateNormalizedSectorMap,
} from "@/libs/sector-map/validation";
import { sectorTile as makeTestTile, sectorMap } from "../setup/sectorMap";

const makeTestMap = (
  width: number,
  height: number,
  tiles: NormalizedSectorTile[],
): NormalizedSectorMap => sectorMap(width, height, undefined, { tiles });

describe("sector map normalization", () => {
  it("walks across shaded authored terrain", () => {
    const narrowMap = makeTestMap(3, 1, [
      makeTestTile(0, 0),
      makeTestTile(1, 0, { blocked: true, walkCost: 0 }),
      makeTestTile(2, 0),
    ]);

    expect(isReachableCoordinate(narrowMap, { x: 0, y: 0 }, { x: 2, y: 0 })).toBe(true);
    expect(isReachableCoordinate(narrowMap, { x: 0, y: 0 }, { x: 0, y: 0 })).toBe(true);
  });
});
describe("standard terrain palette", () => {
  it("preserves authored land beneath structures even when the globe biome differs", () => {
    const registry = mergeTerrainSpecs([]);
    expect(
      resolveStructureTerrainSpec({
        authoredTerrain: "dessert",
        authoredBattleBiome: "dessert",
        baseBiome: "ice",
        registry,
      }).key,
    ).toBe("dessert");
    expect(
      resolveStructureTerrainSpec({
        authoredTerrain: "ground",
        authoredBattleBiome: "ground",
        baseBiome: "ice",
        registry,
      }).key,
    ).toBe("ground");
  });

  it("uses a land foundation only when a structure occupies water", () => {
    const registry = mergeTerrainSpecs([]);
    expect(
      resolveStructureTerrainSpec({
        authoredTerrain: "ocean",
        authoredBattleBiome: "ocean",
        baseBiome: "ground",
        registry,
      }).key,
    ).toBe("dessert");
  });

  it("uses flat snow beneath structures authored on an ice sheet", () => {
    const registry = mergeTerrainSpecs([]);
    expect(
      resolveStructureTerrainSpec({
        authoredTerrain: "ice",
        authoredBattleBiome: "ice",
        baseBiome: "ice",
        registry,
      }).key,
    ).toBe("snow");
  });

  it("preserves visible land when only its combat override is ice", () => {
    const registry = mergeTerrainSpecs([]);
    expect(
      resolveStructureTerrainSpec({
        authoredTerrain: "dessert",
        authoredBattleBiome: "ice",
        baseBiome: "ice",
        registry,
      }).key,
    ).toBe("dessert");
  });

  it("gives standard ocean terrain the same default walk cost as ground", () => {
    const registry = mergeTerrainSpecs([]);
    expect(registry.get("ocean")?.defaultWalkCost).toBe(1);
    expect(registry.get("ground")?.defaultWalkCost).toBe(1);
  });

  it("keeps the built-in ocean texture when a database row leaves it blank", () => {
    const builtin = mergeTerrainSpecs([]).get("ocean");
    const registry = mergeTerrainSpecs([
      {
        key: "ocean",
        name: "Broken Ocean",
        colors: ["#184695", "#1c54b5", "#2767d7"],
        textureUrl: "",
        swatchColor: "#1c54b5",
        battleBiome: "ocean",
        isWater: true,
        depression: 0.5,
        defaultWalkCost: 1,
      },
    ]);
    expect(registry.get("ocean")?.textureUrl).toBe(builtin?.textureUrl);
    expect(registry.get("ocean")?.textureUrl).toBeTruthy();
  });

  it("keeps built-in ocean colors when a database row sends an invalid palette", () => {
    const builtin = mergeTerrainSpecs([]).get("ocean");
    const registry = mergeTerrainSpecs([
      {
        key: "ocean",
        name: "Broken Ocean",
        colors: ["not-a-color", "#000000", "#000000"] as never,
        textureUrl: builtin?.textureUrl ?? null,
        swatchColor: "#1c54b5",
        battleBiome: "ocean",
        isWater: true,
        depression: 0.5,
        defaultWalkCost: 1,
      },
    ]);
    expect(registry.get("ocean")?.colors).toEqual(builtin?.colors);
  });

  it("does not register a custom terrain whose palette is invalid", () => {
    const registry = mergeTerrainSpecs([
      {
        key: "lava.field",
        name: "Broken Lava",
        colors: ["not-a-color", "#000000", "#000000"] as never,
        textureUrl: null,
        swatchColor: "#ff0000",
        battleBiome: "ground",
        isWater: false,
        depression: 0,
        defaultWalkCost: 1,
      },
    ]);
    expect(registry.has("lava.field")).toBe(false);
    expect(registry.get("ground")?.colors).toEqual(
      mergeTerrainSpecs([]).get("ground")?.colors,
    );
  });
});

describe("validateNormalizedSectorMap rejections", () => {
  const registry = mergeTerrainSpecs([]);
  const fullTiles = (w: number, h: number) => {
    const tiles: NormalizedSectorTile[] = [];
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) tiles.push(makeTestTile(x, y));
    }
    return tiles;
  };
  const validMap = () => makeTestMap(2, 2, fullTiles(2, 2));
  const rejectsWith = (map: NormalizedSectorMap, needle: string) => {
    const result = validateNormalizedSectorMap(map, registry);
    expect(result.success).toBe(false);
    expect(result.errors.some((error) => error.includes(needle))).toBe(true);
  };

  it("accepts a well-formed map", () => {
    expect(validateNormalizedSectorMap(validMap(), registry).success).toBe(true);
  });
  it("rejects an unsupported format version", () => {
    rejectsWith({ ...validMap(), formatVersion: 999 }, "Unsupported sector map format");
  });
  it("rejects a tile-count mismatch", () => {
    rejectsWith(makeTestMap(2, 2, fullTiles(2, 2).slice(0, 3)), "Expected 4 tiles");
  });
  it("rejects a tile outside sector bounds", () => {
    const tiles = fullTiles(2, 2);
    tiles[3] = makeTestTile(5, 5);
    rejectsWith(makeTestMap(2, 2, tiles), "outside sector bounds");
  });
  it("rejects an unsupported terrain", () => {
    const tiles = fullTiles(2, 2);
    tiles[0] = makeTestTile(0, 0, { terrain: "lava" });
    rejectsWith(makeTestMap(2, 2, tiles), "unsupported terrain");
  });
  it("rejects an invalid walk cost", () => {
    const tiles = fullTiles(2, 2);
    tiles[0] = makeTestTile(0, 0, { walkCost: -1 });
    rejectsWith(makeTestMap(2, 2, tiles), "invalid walk cost");
  });
  it("accepts a map made entirely of shaded terrain", () => {
    const tiles = fullTiles(2, 2).map((tile) => ({
      ...tile,
      blocked: true,
      walkCost: 0,
    }));
    expect(
      validateNormalizedSectorMap(makeTestMap(2, 2, tiles), registry).success,
    ).toBe(true);
  });
  it("rejects a missing spawn.default anchor", () => {
    rejectsWith(
      { ...validMap(), anchors: [{ key: "spawn.other", x: 0, y: 0 }] },
      "spawn.default",
    );
  });
  it("rejects an exit referencing a missing anchor", () => {
    rejectsWith(
      {
        ...validMap(),
        exits: [
          { fromAnchor: "spawn.ghost", targetSector: 2, targetAnchor: "spawn.default" },
        ],
      },
      "missing anchor",
    );
  });
});
