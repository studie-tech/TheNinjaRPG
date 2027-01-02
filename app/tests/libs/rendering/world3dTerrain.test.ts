import { describe, expect, it } from "bun:test";
import { createHexGrid } from "@/libs/hexgrid";
import {
  buildWorldTerrain,
  WORLD_HEX_RADIUS,
  worldGroundHeight,
  worldGroundPoint,
  worldTerrainBorder,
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

  it("pairs all six sides across staggered columns and translated origins", () => {
    const width = 6,
      height = 5;
    const grid = createHexGrid(40, width, height, { x: 65, y: 55 }).map((tile) => {
      tile.spec = BUILTIN_TERRAINS_BY_KEY.get("ground")!;
      tile.terrace = tile.row === 2 && tile.col === 3 ? 1 : 0;
      tile.level = 0.5;
      return tile;
    });
    const data = buildWorldTerrain(grid);
    const peak = data.tiles.findIndex((tile) => tile.terrace === 1);
    // Four top triangles per tile and two per exposed edge, including the perimeter.
    const perimeter = 4 * (width + height) - 2;
    expect(data.solid.tileIndices.length).toBe(
      4 * width * height + 2 * (perimeter + 6),
    );
    expect(data.solid.tileIndices.filter((owner) => owner === peak).length).toBe(
      4 + 2 * 6,
    );
  });

  it("selects custom altitude swatches afresh for each terrain build", () => {
    const grid = terrain(1);
    const tile = grid.toArray()[0]!;
    tile.spec = { ...tile.spec!, colors: ["#ff0000", "#00ff00", "#0000ff"] };
    const firstColour = (level: number) => {
      tile.level = level;
      return Array.from(buildWorldTerrain(grid).solid.colours.subarray(0, 3));
    };
    expect(firstColour(0)).toEqual([1, 0, 0]);
    expect(firstColour(0.45)).toEqual([0, 1, 0]);
    expect(firstColour(0.8)).toEqual([0, 0, 1]);
    tile.spec.colors[2] = "#ffffff";
    expect(firstColour(0.8)).toEqual([1, 1, 1]);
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

  it("marks the exposed dry top across its four triangles without edging the perimeter", () => {
    const grid = terrain(3, 3);
    const summit = grid.getHex({ col: 1, row: 1 })!;
    const center = worldGroundPoint(summit, summit.width);
    const index = grid.toArray().indexOf(summit);
    summit.terrace = 1;
    const { solid } = buildWorldTerrain(grid);
    const span = (WORLD_HEX_RADIUS * Math.sqrt(3)) / 2;
    let marked = 0;
    for (let i = 0; i < solid.shore.length; i++) {
      const [x, z, mask, blend] = solid.transition.subarray(i * 4, i * 4 + 4);
      if (!mask || mask === 255 || blend) continue;
      expect(mask).toBe(63);
      expect(((x! - 128) / 126) * WORLD_HEX_RADIUS).toBeCloseTo(
        solid.positions[i * 3]! - center.x,
        5,
      );
      expect(((z! - 128) / 126) * span).toBeCloseTo(
        solid.positions[i * 3 + 2]! - center.z,
        5,
      );
      marked++;
    }
    expect(marked).toBe(12);
    const north = grid.getHex({ col: 1, row: 2 })!;
    north.terrace = 1;
    const plain = buildWorldTerrain(grid).solid;
    expect(plain.transition[plain.tileIndices.indexOf(index) * 12 + 2]).toBe(61);
    for (const spec of ["dessert", "ocean"]) {
      north.spec = BUILTIN_TERRAINS_BY_KEY.get(spec)!;
      const mixed = buildWorldTerrain(grid).solid;
      for (let j = 0; j < mixed.tileIndices.length; j++) {
        if (mixed.tileIndices[j] !== index) continue;
        for (let k = j * 12; k < j * 12 + 12; k += 4)
          if (!mixed.transition[k + 3])
            expect([0, 255]).toContain(mixed.transition[k + 2]!);
      }
    }
  });

  it.each(["ground", "dessert"])(
    "separates lower banks and the upper lip on %s steps",
    (key) => {
      const grid = terrain(3, 3);
      for (const tile of grid) tile.spec = BUILTIN_TERRAINS_BY_KEY.get(key)!;
      const mid = grid.getHex({ col: 1, row: 1 })!;
      const peak = grid.getHex({ col: 1, row: 2 })!;
      mid.terrace = 1;
      peak.terrace = 2;
      const { solid, tiles } = buildWorldTerrain(grid);
      const top = (tile: typeof mid) => {
        const first = solid.tileIndices.indexOf(tiles.indexOf(tile)) * 12;
        return [...solid.transition.subarray(first + 2, first + 4)];
      };
      expect(top(mid)).toEqual([64 | 61, 2]);
      expect(top(grid.getHex({ col: 1, row: 0 })!)).toEqual([64, 2]);
      expect(top(peak)[1]).toBe(0);
      expect(solid.transition.length).toBe(solid.shore.length * 4);
    },
  );

  it("keeps the ledge lip and foot aligned at both ends of a multi-step wall", () => {
    const grid = terrain();
    const high = grid.toArray()[0]!;
    high.spec = BUILTIN_TERRAINS_BY_KEY.get("dessert")!;
    high.terrace = 3;
    const { solid } = buildWorldTerrain(grid);
    const height = Math.round(worldGroundHeight(high) * 100);
    const cap = Array.from(solid.colours.subarray(0, 3));
    const depths: number[] = [];
    for (let i = 0; i < solid.shore.length; i++) {
      const [below, above, ledge, blend] = solid.transition.subarray(i * 4, i * 4 + 4);
      if (ledge !== 255 || blend) continue;
      expect(solid.tileIndices[Math.floor(i / 3)]).toBe(0);
      expect(Array.from(solid.colours.subarray(i * 3, i * 3 + 3))).toEqual(cap);
      const y = Math.round(solid.positions[i * 3 + 1]! * 100);
      expect(above).toBe(y);
      expect(below).toBe(height - y);
      depths.push(y);
    }
    expect(depths.sort((a, b) => a - b)).toEqual([0, 0, 0, height, height, height]);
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

  it("matches unsplit ground colours across sectors with different altitude swatches", () => {
    const sector = () => ({
      grid: terrain(4, 4),
      roads: new Set<string>(),
      winter: false,
    });
    const west = sector(),
      east = sector();
    const full = terrain(8, 4);
    const revisions = new Set<string>();
    for (const level of [0.4, 0.8]) {
      for (const tile of west.grid) tile.level = level;
      for (const tile of full) if (tile.col < 4) tile.level = level;
      const whole = buildWorldTerrain(full);
      const sectors = [west, east];
      for (const [index, local] of sectors.entries()) {
        const { border, revision } = worldTerrainBorder(local, 4, 4, (dx, dy) =>
          dy === 0 ? sectors[index + dx] : undefined,
        );
        if (local === east) revisions.add(revision);
        const joined = buildWorldTerrain(local.grid, local.roads, border);
        const expected = whole.solid.colours.filter((_, i) => {
          const owner = whole.solid.tileIndices[Math.floor(i / 9)]!;
          return Math.floor(whole.tiles[owner]!.col / 4) === index;
        });
        expect(joined.solid.colours).toEqual(expected);
      }
    }
    expect(revisions.size).toBe(2);
    for (const tile of west.grid) tile.level = 0.45;
    expect(worldTerrainBorder(east, 4, 4, () => west).border.size).toBe(0);
  });

  it("matches an unsplit ice bank across staggered rows and a diagonal sector corner", () => {
    const ground = (width: number) => ({
      grid: terrain(width, width),
      winter: false,
      roads: new Set<string>(),
    });
    const full = ground(6);
    const local = ground(2);
    const grass = ground(2);
    for (const tile of full.grid) {
      if (tile.col >= 2 && tile.col < 4 && tile.row >= 2 && tile.row < 4)
        tile.spec = BUILTIN_TERRAINS_BY_KEY.get("ice")!;
    }
    for (const tile of local.grid) tile.spec = BUILTIN_TERRAINS_BY_KEY.get("ice")!;
    const { border } = worldTerrainBorder(local, 2, 2, () => grass);
    const joined = buildWorldTerrain(local.grid, local.roads, border);
    const whole = buildWorldTerrain(full.grid);
    expect(joined.tiles).toEqual(local.grid.toArray());
    expect(joined.ice.map((cell) => cell.banks)).toEqual(
      whole.ice.map((cell) => cell.banks),
    );
    // Compare the transition samples of the same four tiles in both meshes.
    const expected = [...whole.solid.transition].filter((_, i) => {
      const owner = whole.solid.tileIndices[Math.floor(i / 12)]!;
      return whole.tiles[owner]?.spec?.key === "ice";
    });
    expect(expected.some(Boolean)).toBe(true);
    expect([...joined.solid.transition]).toEqual(expected);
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

it.each(["ground", "dessert"])(
  "shares level %s tints across hex corners with four top triangles per tile",
  (key) => {
    const grid = terrain();
    const [first, second] = grid.toArray();
    if (!first || !second) throw new Error("Missing terrain");
    first.spec = second.spec = BUILTIN_TERRAINS_BY_KEY.get(key);
    first.level = 0.2;
    second.level = 0.9;
    const data = buildWorldTerrain(grid).solid;
    const shared = first.corners.filter((a) =>
      second.corners.some((b) => Math.hypot(a.x - b.x, a.y - b.y) < 1e-5),
    );
    expect(shared.length).toBe(2);
    const level = new Set<number>();
    for (const corner of shared) {
      const point = worldGroundPoint(corner, first.width);
      const tones = new Set<string>(),
        owners = new Set<number>();
      for (const [triangle, id] of data.tileIndices.entries()) {
        const start = triangle * 9;
        if ([1, 4, 7].some((i) => data.positions[start + i] !== 0)) continue;
        level.add(triangle);
        for (const v of [start, start + 3, start + 6]) {
          if (
            Math.hypot(data.positions[v]! - point.x, data.positions[v + 2]! - point.z) >
            1e-5
          )
            continue;
          tones.add(data.colours.slice(v, v + 3).join(","));
          owners.add(id);
        }
      }
      expect(owners.size).toBe(2);
      expect(tones.size).toBe(1);
    }
    expect(level.size).toBe(8);
  },
);
