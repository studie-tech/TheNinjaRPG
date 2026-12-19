import { describe, expect, it } from "bun:test";
import { createHexGrid } from "@/libs/hexgrid";
import {
  buildWorldTerrain,
  WORLD_HEX_RADIUS,
  worldGroundHeight,
  worldGroundPoint,
} from "@/libs/rendering/world3d/terrain";
import { BUILTIN_TERRAINS_BY_KEY } from "@/libs/sector-map/terrains";

const terrain = (width = 2, height = 1) =>
  createHexGrid(40, width, height, { x: 0, y: 0 }).map((tile) => {
    tile.spec = BUILTIN_TERRAINS_BY_KEY.get("ground")!;
    tile.terrace = 0;
    tile.level = 0.5;
    return tile;
  });

describe("physical hex terrain", () => {
  it("keeps east and north consistent with the compass and six-direction movement", () => {
    const grid = terrain(3, 3);
    const center = grid.getHex({ col: 1, row: 1 });
    const east = grid.getHex({ col: 2, row: 1 });
    const north = grid.getHex({ col: 1, row: 2 });
    if (!center || !east || !north) throw new Error("Missing test hex");
    const at = worldGroundPoint(center, center.width);
    expect(worldGroundPoint(east, east.width).x).toBeGreaterThan(at.x);
    expect(worldGroundPoint(north, north.width).z).toBeLessThan(at.z);
  });
  it("keeps every triangle inside its owning hex across translated rows and columns", () => {
    const grid = terrain(7, 5);
    const data = buildWorldTerrain(grid);
    for (const [triangle, owner] of data.solid.tileIndices.entries()) {
      const tile = data.tiles[owner];
      if (!tile) throw new Error("Missing triangle owner");
      const center = worldGroundPoint(tile, tile.width);
      for (let vertex = 0; vertex < 3; vertex++) {
        const offset = triangle * 9 + vertex * 3;
        const x = data.solid.positions[offset],
          z = data.solid.positions[offset + 2];
        if (x === undefined || z === undefined)
          throw new Error("Missing triangle vertex");
        expect(Math.hypot(x - center.x, z - center.z)).toBeLessThan(
          WORLD_HEX_RADIUS + 0.00001,
        );
      }
    }
  });
  it("recovers regular hexes from the compressed map projection", () => {
    const tile = terrain(1).toArray()[0]!;
    const corners = tile.corners.map((point) => worldGroundPoint(point, tile.width));
    for (let index = 0; index < 6; index++) {
      const a = corners[index]!,
        b = corners[(index + 1) % 6]!;
      expect(Math.hypot(a.x - b.x, a.z - b.z)).toBeCloseTo(WORLD_HEX_RADIUS, 6);
    }
  });

  it("omits hidden faces between neighbours and keeps triangle owners for picking", () => {
    const data = buildWorldTerrain(terrain());
    expect(data.solid.tileIndices.length).toBe(2 * 4 + 10 * 2);
    expect(data.solid.positions.length).toBe(data.solid.tileIndices.length * 9);
    expect(data.solid.colours.length).toBe(data.solid.positions.length);
    expect(new Set(data.solid.tileIndices)).toEqual(new Set([0, 1]));
    expect(data.water.positions.length).toBe(0);
  });

  it("builds upward top normals and exposes a cliff only on the higher tile", () => {
    const grid = terrain();
    const first = grid.toArray()[0]!;
    first.terrace = 2;
    const data = buildWorldTerrain(grid);
    const p = data.solid.positions;
    const normalY =
      (p[5]! - p[2]!) * (p[6]! - p[0]!) - (p[3]! - p[0]!) * (p[8]! - p[2]!);
    expect(normalY).toBeGreaterThan(0);
    expect(p[1]).toBeCloseTo(worldGroundHeight(first), 6);
    expect(data.solid.tileIndices.length).toBe(2 * 4 + 10 * 2 + 2);
  });

  it("keeps water above a separately coloured seabed and anchors actors at its surface", () => {
    const grid = terrain(1);
    const tile = grid.toArray()[0]!;
    tile.spec = BUILTIN_TERRAINS_BY_KEY.get("ocean")!;
    tile.terrace = -3;
    const data = buildWorldTerrain(grid);
    expect(data.water.tileIndices.length).toBe(4);
    expect(data.water.positions[1]).toBeCloseTo(worldGroundHeight(tile), 6);
    expect(data.solid.positions[1]).toBeLessThan(data.water.positions[1]!);
    expect(data.solid.positions.every(Number.isFinite)).toBe(true);
  });

  it("handles an empty grid without invalid bounds or allocation assumptions", () => {
    const data = buildWorldTerrain(createHexGrid(0, 0, 0));
    expect(data.solid.positions.length).toBe(0);
    expect(data.water.positions.length).toBe(0);
    expect(data.water.shore.length).toBe(0);
    expect(data.tiles.length).toBe(0);
  });

  it("insets the bank within the shore hex while keeping a flat, dry centre", () => {
    const grid = terrain(3, 3);
    const island = grid.getHex({ col: 1, row: 1 })!;
    for (const tile of grid.toArray()) {
      if (tile === island) continue;
      tile.spec = BUILTIN_TERRAINS_BY_KEY.get("ocean")!;
      tile.terrace = -2;
    }
    const { tiles, solid, water } = buildWorldTerrain(grid);
    expect(solid.shore.length * 3).toBe(solid.positions.length);
    const center = worldGroundPoint(island, island.width);
    const waterHeight = water.positions[1]!;
    const corners = new Set<string>(),
      lips = new Set<string>();
    for (const [vertex, shore] of solid.shore.entries()) {
      const owner = tiles[solid.tileIndices[Math.floor(vertex / 3)]!];
      if (owner !== island) {
        expect(shore).toBe(255);
        continue;
      }
      const x = solid.positions[vertex * 3]!,
        y = solid.positions[vertex * 3 + 1]!,
        z = solid.positions[vertex * 3 + 2]!;
      const radius = Math.hypot(x - center.x, z - center.z);
      if (y < waterHeight) continue;
      if (shore === 0) {
        expect(radius).toBeCloseTo(WORLD_HEX_RADIUS, 5);
        expect(y).toBeLessThan(0);
        expect(y).toBeGreaterThan(waterHeight);
        corners.add(`${x},${z}`);
      } else {
        expect(y).toBe(0);
        expect(radius).toBeLessThan(WORLD_HEX_RADIUS);
        if (shore === 255) expect(radius).toBeCloseTo(0, 5);
        else lips.add(`${x},${z}`);
      }
    }
    expect(corners.size).toBe(6);
    expect(lips.size).toBe(6);
  });

  it("agrees on the tint at a three-way join and keeps inland edges dry", () => {
    const grid = terrain(3, 3);
    grid.getHex({ col: 1, row: 1 })!.spec = BUILTIN_TERRAINS_BY_KEY.get("snow")!;
    const { solid } = buildWorldTerrain(grid);
    expect(solid.shore.every((value) => value === 255)).toBe(true);
    expect(solid.transition.length).toBe(solid.shore.length * 4);
    const corners = new Map<string, number[]>();
    for (const [vertex] of solid.shore.entries()) {
      if (!solid.transition[4 * vertex + 3]) continue;
      const key = [...solid.positions.slice(vertex * 3, vertex * 3 + 3)]
        .map((v) => v.toFixed(4))
        .join(",");
      const tint = [...solid.transition.slice(vertex * 4, vertex * 4 + 3)];
      if (corners.has(key)) expect(tint).toEqual(corners.get(key)!);
      corners.set(key, tint);
    }
    expect(corners.size).toBe(6);
  });

  it("keeps shoreline samples continuous across water tiles and leaves the open ocean unchanged", () => {
    const grid = terrain(6, 4).map((tile) => {
      if (tile.col > 0) {
        tile.spec = BUILTIN_TERRAINS_BY_KEY.get("ocean")!;
        tile.terrace = -3;
      }
      return tile;
    });
    const data = buildWorldTerrain(grid),
      samples = new Map<string, number>();
    expect(data.water.shore.length * 3).toBe(data.water.positions.length);
    let coastal = 0;
    for (const [vertex, shore] of data.water.shore.entries()) {
      const x = data.water.positions[vertex * 3]!,
        z = data.water.positions[vertex * 3 + 2]!;
      const key = `${x.toFixed(5)},${z.toFixed(5)}`;
      if (samples.has(key)) expect(shore).toBe(samples.get(key)!);
      samples.set(key, shore);
      if (shore === 0) coastal++;
      const tile = data.tiles[data.water.tileIndices[Math.floor(vertex / 3)]!]!;
      expect(data.water.positions[vertex * 3 + 1]).toBeCloseTo(
        worldGroundHeight(tile),
        6,
      );
      if (tile.col > 2) expect(shore).toBe(255);
    }
    expect(coastal).toBeGreaterThan(0);
  });

  it("does not fill an open channel with foam when land touches both ends of a shared edge", () => {
    const grid = terrain(4, 4),
      first = grid.getHex({ col: 1, row: 1 })!,
      second = grid.getHex({ col: 2, row: 1 })!;
    for (const tile of [first, second]) {
      tile.spec = BUILTIN_TERRAINS_BY_KEY.get("ocean")!;
      tile.terrace = -2;
    }
    const shared = first.corners.filter((a) =>
      second.corners.some((b) => Math.hypot(a.x - b.x, a.y - b.y) < 1e-5),
    );
    expect(shared).toHaveLength(2);
    const midpoint = worldGroundPoint(
      { x: (shared[0]!.x + shared[1]!.x) / 2, y: (shared[0]!.y + shared[1]!.y) / 2 },
      first.width,
    );
    const data = buildWorldTerrain(grid);
    const middle = [...data.water.shore].filter(
      (_, vertex) =>
        Math.hypot(
          data.water.positions[vertex * 3]! - midpoint.x,
          data.water.positions[vertex * 3 + 2]! - midpoint.z,
        ) < 1e-5,
    );
    expect(middle.length).toBeGreaterThan(1);
    expect(middle.every((sample) => sample > 150)).toBe(true);
    first.frozen = second.frozen = true;
    const ice = buildWorldTerrain(grid);
    expect(ice.water.shore.every((sample) => sample === 255)).toBe(true);
    expect(ice.water.tileIndices.length).toBe(8);
  });
});
