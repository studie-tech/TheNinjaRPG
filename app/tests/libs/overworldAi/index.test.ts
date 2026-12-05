import { describe, expect, it } from "bun:test";
import {
  MAP_TOTAL_SECTORS,
  MAP_WAKE_ISLAND_SECTOR,
  SECTOR_HEIGHT,
  SECTOR_WIDTH,
} from "@/drizzle/constants";
import {
  isPlaceableSector,
  resolveOverworldPosition,
  snapOverworldPositionToWalkable,
} from "@/libs/overworldAi";
import type { NormalizedSectorMap } from "@/libs/sector-map/types";

describe("isPlaceableSector", () => {
  it("rejects reserved sectors", () => {
    expect(isPlaceableSector(MAP_WAKE_ISLAND_SECTOR)).toBe(false);
  });
  it("accepts a normal sector", () => {
    expect(isPlaceableSector(10)).toBe(true);
  });
});

describe("resolveOverworldPosition", () => {
  const cfg = {
    sectorType: "specific" as const,
    locationType: "specific" as const,
    sector: 10,
    longitude: 3,
    latitude: 4,
    sectorList: [] as number[],
  };

  it("returns fixed coordinates unchanged for specific/specific", () => {
    expect(resolveOverworldPosition(cfg)).toEqual({
      sector: 10,
      longitude: 3,
      latitude: 4,
    });
  });

  it("re-randomizes the tile within bounds for locationType random", () => {
    const pos = resolveOverworldPosition(
      { ...cfg, locationType: "random" },
      () => 0.99,
    );
    expect(pos.sector).toBe(10);
    expect(pos.longitude).toBeLessThan(SECTOR_WIDTH);
    expect(pos.latitude).toBeLessThan(SECTOR_HEIGHT);
  });

  it("picks a sector from the list for from_list", () => {
    const pos = resolveOverworldPosition(
      {
        ...cfg,
        sectorType: "from_list",
        locationType: "random",
        sectorList: [11, 12, 13],
      },
      () => 0,
    );
    expect(pos.sector).toBe(11);
  });

  it("never resolves to a reserved sector in random mode", () => {
    // Land on the reserved sector first, then verify the bounded scan advances past it.
    /** Produces an RNG sample that initially selects the reserved Wake Island sector. */
    const reservedRoll = () => (MAP_WAKE_ISLAND_SECTOR + 0.25) / MAP_TOTAL_SECTORS;
    const pos = resolveOverworldPosition(
      { ...cfg, sectorType: "random", locationType: "random" },
      reservedRoll,
    );
    expect(isPlaceableSector(pos.sector)).toBe(true);
    expect(pos.sector).toBe((MAP_WAKE_ISLAND_SECTOR + 1) % MAP_TOTAL_SECTORS);
  });

  it("honours a reserved sector staff list explicitly in from_list", () => {
    const pos = resolveOverworldPosition(
      {
        ...cfg,
        sectorType: "from_list",
        sectorList: [MAP_WAKE_ISLAND_SECTOR],
      },
      () => 0,
    );
    expect(pos.sector).toBe(MAP_WAKE_ISLAND_SECTOR);
  });

  it("falls back to a placeable sector when from_list and the sector are off the map", () => {
    const pos = resolveOverworldPosition(
      {
        ...cfg,
        sectorType: "from_list",
        sector: MAP_TOTAL_SECTORS,
        sectorList: [MAP_TOTAL_SECTORS + 1],
      },
      () => 0,
    );
    expect(isPlaceableSector(pos.sector)).toBe(true);
  });

  it("pins a specific NPC to Wake Island on its fixed tile, on every roll", () => {
    // Regression: a fixed Wake Island placement used to be rerolled into a random sector on
    // every save, scattering the NPC across the map.
    const fixed = {
      ...cfg,
      sectorType: "specific" as const,
      sector: MAP_WAKE_ISLAND_SECTOR,
    };
    for (const roll of [0, 0.37, 0.99]) {
      expect(resolveOverworldPosition(fixed, () => roll)).toEqual({
        sector: MAP_WAKE_ISLAND_SECTOR,
        longitude: 3,
        latitude: 4,
      });
    }
  });

  it("rerolls a specific sector that is off the map", () => {
    const pos = resolveOverworldPosition(
      { ...cfg, sectorType: "specific", sector: MAP_TOTAL_SECTORS },
      () => 0,
    );
    expect(isPlaceableSector(pos.sector)).toBe(true);
  });
});

describe("snapOverworldPositionToWalkable", () => {
  const map = {
    width: 2,
    height: 1,
    anchors: [],
    tiles: [
      { x: 0, y: 0, blocked: true, walkCost: 0 },
      { x: 1, y: 0, blocked: false, walkCost: 1 },
    ],
  } as unknown as NormalizedSectorMap;

  it("keeps a roll on shaded terrain", () => {
    expect(
      snapOverworldPositionToWalkable({ sector: 10, longitude: 0, latitude: 0 }, map),
    ).toEqual({ sector: 10, longitude: 0, latitude: 0 });
  });

  it("returns null when a sector map has no tiles", () => {
    const empty = {
      ...map,
      tiles: [],
      width: 1,
    } as unknown as NormalizedSectorMap;
    expect(
      snapOverworldPositionToWalkable({ sector: 10, longitude: 0, latitude: 0 }, empty),
    ).toBeNull();
  });
});
