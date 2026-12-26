import { describe, expect, it, vi } from "bun:test";
import {
  BufferAttribute,
  BufferGeometry,
  Mesh,
  MeshBasicMaterial,
  Raycaster,
  Triangle,
  Vector3,
} from "three";
import { HEX_ASPECT_RATIO } from "@/drizzle/constants";
import { createHexGrid } from "@/libs/hexgrid";
import { getVillageRoadLayout } from "@/libs/rendering/villageLandscape";
import {
  buildWorldRoadBuffers,
  buildWorldRoadLayout,
} from "@/libs/rendering/world3d/roadLayout";
import { createWorldRoads } from "@/libs/rendering/world3d/roads";
import {
  WORLD_HEX_RADIUS,
  worldGroundHeight,
  worldGroundPoint,
} from "@/libs/rendering/world3d/terrain";
import { BUILTIN_TERRAINS_BY_KEY } from "@/libs/sector-map/terrains";

const fixture = (water = false, columns = 3) => {
  const grid = createHexGrid(40, columns, 1, { x: 0, y: 0 }).map((tile) => {
    tile.spec = BUILTIN_TERRAINS_BY_KEY.get(
      water && tile.col === 1 ? "ocean" : "ground",
    );
    tile.terrace = water && tile.col === 1 ? -2 : 0;
    tile.level = 0.5;
    return tile;
  });
  return { grid, roads: new Set([...grid].map((tile) => `${tile.col},${tile.row}`)) };
};
const probe = (data: Awaited<ReturnType<typeof buildWorldRoadLayout>>) => {
  const geometry = new BufferGeometry()
      .setAttribute("position", new BufferAttribute(data.positions, 3))
      .setIndex(new BufferAttribute(data.indices, 1)),
    material = new MeshBasicMaterial(),
    mesh = new Mesh(geometry, material);
  mesh.updateMatrixWorld();
  return {
    hit: (x: number, z: number) =>
      new Raycaster(new Vector3(x, 10, z), new Vector3(0, -1, 0)).intersectObject(
        mesh,
      )[0],
    dispose: () => {
      geometry.dispose();
      material.dispose();
    },
  };
};

describe("physical village lanes", async () => {
  it("leaves empty sectors without road geometry or deck support", async () => {
    const { grid } = fixture(),
      world = await createWorldRoads(grid, new Set(), 0);
    expect(world.container.children).toHaveLength(0);
    expect(world.heightAt(0, 0)).toBeUndefined();
    world.dispose();
    world.dispose();
  });

  it("joins narrow dry lanes while retaining the surrounding hex terrain", async () => {
    const { grid, roads } = fixture(),
      data = await buildWorldRoadLayout(grid, roads, 0),
      view = probe(data);
    for (const tile of grid) {
      const center = worldGroundPoint(tile, tile.width);
      expect(view.hit(center.x, center.z)?.point.y).toBeCloseTo(
        worldGroundHeight(tile) + 0.008,
        5,
      );
      for (const corner of tile.corners) {
        const edge = worldGroundPoint(
          { x: tile.x * 0.05 + corner.x * 0.95, y: tile.y * 0.05 + corner.y * 0.95 },
          tile.width,
        );
        expect(view.hit(edge.x, edge.z)).toBeUndefined();
      }
      expect(data.heightAt(center.x, center.z)).toBeUndefined();
    }
    expect(data.positions.every(Number.isFinite)).toBe(true);
    expect(data.colours.length).toBe(data.positions.length);
    expect(data.paving.length * 3).toBe(data.positions.length);
    expect(data.paving.length).toBeLessThan(data.indices.length);
    expect(data.paving.every((value) => value === 1 || value === 2)).toBe(true);
    expect(data.paving).toContain(1);
    expect(data.paving).toContain(2);
    view.dispose();
  });

  it("carries the verge gradient around bends without cutting across the lane", async () => {
    const { grid, roads } = fixture();
    const { positions, indices, paving } = await buildWorldRoadLayout(grid, roads, 724);
    const triangle = new Triangle(),
      normal = new Vector3();
    for (let i = 0; i < indices.length; i += 3) {
      const [a, b, c] = indices.subarray(i, i + 3);
      if (a === undefined || b === undefined || c === undefined)
        throw new Error("Missing road vertex");
      triangle.a.fromArray(positions, a * 3);
      triangle.b.fromArray(positions, b * 3);
      triangle.c.fromArray(positions, c * 3);
      expect(triangle.getNormal(normal).y).toBePositive();
      // A tiny cap can lie entirely in the grass, a whole paving stone cannot.
      if (paving[a] === 2 && paving[b] === 2 && paving[c] === 2)
        expect(triangle.getArea()).toBeLessThan(0.05);
    }
  });

  it("blends snowy verges into the field without changing the walking deck", async () => {
    const { grid, roads } = fixture(true, 4);
    const dry = await buildWorldRoadLayout(grid, roads, 296);
    for (const tile of grid) {
      if (!tile.spec?.isWater) tile.spec = BUILTIN_TERRAINS_BY_KEY.get("snow");
    }
    const winter = await buildWorldRoadLayout(grid, roads, 296);
    expect(dry.winter).toBe(false);
    expect(winter.winter).toBe(true);
    const swatches = (weight: number) => {
      const first = winter.paving.indexOf(weight);
      expect(first).toBeGreaterThanOrEqual(0);
      return new Vector3().fromArray(winter.colours, first * 3);
    };
    const stone = swatches(1);
    const snow = swatches(2);
    expect(snow.z).toBeGreaterThan(stone.z);
    expect(snow.y).toBeGreaterThan(stone.y);
    expect(snow.z).toBeGreaterThan(snow.x);
    const deck = winter.paving.findIndex((weight) => weight !== 0) * 3;
    expect(deck).toBeGreaterThan(0);
    expect(winter.positions.slice(0, deck)).toEqual(dry.positions.slice(0, deck));
    expect(winter.colours.slice(0, deck)).toEqual(dry.colours.slice(0, deck));
  });

  it("restores bridge support on the receiving grid after a worker transfer", async () => {
    const source = fixture(true);
    const buffers = structuredClone(
      await buildWorldRoadBuffers(source.grid, source.roads, 0),
    );
    const { grid, roads } = fixture(true);
    const direct = await buildWorldRoadLayout(grid, roads, 0);
    const restored = await buildWorldRoadLayout(grid, roads, 0, { buffers });
    const tile = grid.getHex({ col: 1, row: 0 });
    if (!tile) throw Error("Missing bridge cell");
    const centre = worldGroundPoint(tile, tile.width);
    expect(restored.heightAt(centre.x, centre.z)).toBeCloseTo(-0.04, 5);
    for (const corner of tile.corners) {
      const point = worldGroundPoint(corner, tile.width);
      for (let i = 0; i < 10; i++) {
        const x = centre.x + ((point.x - centre.x) * i) / 10,
          z = centre.z + ((point.z - centre.z) * i) / 10;
        expect(restored.heightAt(x, z)).toBe(direct.heightAt(x, z));
      }
    }
  });

  it("places real thick planks above water and supports feet only on the crossing", async () => {
    const { grid, roads } = fixture(true),
      data = await buildWorldRoadLayout(grid, roads, 0),
      view = probe(data),
      tile = grid.getHex({ col: 1, row: 0 });
    if (!tile) throw Error("Missing bridge cell");
    const center = worldGroundPoint(tile, tile.width),
      height = data.heightAt(center.x, center.z);
    expect(height).toBeCloseTo(-0.04, 5);
    expect(view.hit(center.x, center.z)?.point.y).toBeCloseTo(height ?? Infinity, 5);
    expect(height).toBeGreaterThan(worldGroundHeight(tile));
    expect(data.heightAt(999, 999)).toBeUndefined();
    const corners = tile.corners.map((corner) =>
      worldGroundPoint(
        { x: tile.x * 0.1 + corner.x * 0.9, y: tile.y * 0.1 + corner.y * 0.9 },
        tile.width,
      ),
    );
    expect(
      corners.filter((point) => data.heightAt(point.x, point.z) === undefined).length,
    ).toBeGreaterThan(2);
    let verticalFaces = 0;
    for (let at = 0; at < data.indices.length; at += 3) {
      const a = new Vector3().fromArray(data.positions, 3 * data.indices[at]!),
        b = new Vector3().fromArray(data.positions, 3 * data.indices[at + 1]!),
        c = new Vector3().fromArray(data.positions, 3 * data.indices[at + 2]!),
        normal = b.sub(a).cross(c.sub(a));
      expect(normal.lengthSq()).toBeGreaterThan(1e-18);
      expect(normal.y).toBeGreaterThanOrEqual(-1e-8);
      if (Math.abs(normal.y) < 1e-8) verticalFaces++;
    }
    expect(verticalFaces).toBeGreaterThan(12);
    view.dispose();
  });

  it("carries a water crossing over successive ice tiles to the dry bank", async () => {
    const { grid, roads } = fixture(true, 5);
    for (const tile of grid) {
      if (tile.col === 2 || tile.col === 3)
        tile.spec = BUILTIN_TERRAINS_BY_KEY.get("ice");
    }
    const layout = getVillageRoadLayout(grid, roads);
    const data = await buildWorldRoadLayout(grid, roads, 0, { layout });
    const view = probe(data);
    try {
      expect(layout.segments).toHaveLength(4);
      for (const { a, b } of layout.segments) {
        const start = worldGroundPoint(a, a.tile.width);
        const end = worldGroundPoint(b, b.tile.width);
        for (const t of [0, 0.25, 0.5, 0.75, 1]) {
          const x = start.x + (end.x - start.x) * t;
          const z = start.z + (end.z - start.z) * t;
          expect(data.heightAt(x, z)).toBeDefined();
        }
      }
      const bank = grid.getHex({ col: 4, row: 0 })!;
      const { x, z } = worldGroundPoint(bank, bank.width);
      expect(view.hit(x, z)?.point.y).toBeCloseTo(worldGroundHeight(bank) + 0.008, 5);
    } finally {
      view.dispose();
    }
  });

  it("clips raised dirt lanes to each terrace instead of burying a ramp in the higher hex", async () => {
    const { grid, roads } = fixture();
    for (const tile of grid) tile.terrace = tile.col;
    const data = await buildWorldRoadLayout(grid, roads, 0),
      width = grid.toArray()[0]?.width ?? 1;
    for (let at = 0; at < data.indices.length; at += 3) {
      const points = [0, 1, 2].map((n) =>
        new Vector3().fromArray(data.positions, 3 * data.indices[at + n]!),
      );
      const { x, z } = new Vector3()
          .add(points[0]!)
          .add(points[1]!)
          .add(points[2]!)
          .divideScalar(3),
        tile = grid.pointToHex(
          {
            x: (x * width) / (2 * WORLD_HEX_RADIUS),
            y: (-z * width * HEX_ASPECT_RATIO) / (Math.sqrt(3) * WORLD_HEX_RADIUS),
          },
          { allowOutside: false },
        );
      expect(tile).toBeDefined();
      if (tile)
        for (const point of points)
          expect(point.y).toBeCloseTo(worldGroundHeight(tile) + 0.008, 5);
    }
  });

  it("joins a native stair foot to the shared lane without paving the whole building tile", async () => {
    const { grid } = fixture(),
      tile = grid.getHex({ col: 0, row: 0 }),
      end = grid.getHex({ col: 1, row: 0 });
    if (!tile || !end) throw Error("Missing entry cells");
    const entrance = worldGroundPoint(tile, tile.width),
      road = worldGroundPoint(end, end.width),
      data = await buildWorldRoadLayout(grid, new Set([`${end.col},${end.row}`]), 0, {
        entrances: [entrance],
      }),
      view = probe(data);
    expect(view.hit(entrance.x, entrance.z)).toBeDefined();
    expect(
      view.hit((entrance.x + road.x) / 2, (entrance.z + road.z) / 2),
    ).toBeDefined();
    view.dispose();
  });

  it("keeps dense authored junctions finite and drawable across a complete sector", async () => {
    const grid = createHexGrid(40, 26, 26, { x: 0, y: 0 }).map((tile) => {
      tile.spec = BUILTIN_TERRAINS_BY_KEY.get("ground");
      tile.terrace = 0;
      tile.level = 0.5;
      return tile;
    });
    const roads = new Set(
      [...grid]
        .filter((tile) => tile.col % 7 === 3 || tile.row % 7 === 3)
        .map((tile) => `${tile.col},${tile.row}`),
    );
    const data = await buildWorldRoadLayout(grid, roads, 0),
      view = probe(data);
    expect(data.positions.length).toBeGreaterThan(1000);
    expect(data.positions.every(Number.isFinite)).toBe(true);
    for (const node of getVillageRoadLayout(grid, roads).nodes) {
      const p = worldGroundPoint(node, node.tile.width);
      expect(view.hit(p.x, p.z)).toBeDefined();
    }
    view.dispose();
  });

  it("cancels road preparation before allocating a late mesh", async () => {
    const { grid, roads } = fixture(true),
      controller = new AbortController();
    const pending = createWorldRoads(grid, roads, 0, { signal: controller.signal });
    controller.abort();
    await expect(pending).rejects.toThrow();
  });

  it("owns a single merged mesh and releases its GPU resources once", async () => {
    const { grid, roads } = fixture(true),
      world = await createWorldRoads(grid, roads, 0),
      mesh = world.container.children[0] as Mesh<BufferGeometry, MeshBasicMaterial>;
    expect(world.container.children).toHaveLength(1);
    expect(mesh.material.transparent).toBeTrue();
    expect(mesh.material.depthWrite).toBeTrue();
    expect(mesh.renderOrder).toBeLessThan(0);
    const geometry = vi.spyOn(mesh.geometry, "dispose"),
      material = vi.spyOn(mesh.material, "dispose");
    world.dispose();
    world.dispose();
    expect(geometry).toHaveBeenCalledTimes(1);
    expect(material).toHaveBeenCalledTimes(1);
  });
});

it("paves the centre of three adjoining ground lanes", async () => {
  const grid = createHexGrid(40, 3, 3, { x: 0, y: 0 }).map((tile) => {
    tile.spec = BUILTIN_TERRAINS_BY_KEY.get("ground");
    tile.terrace = 0;
    return tile;
  });
  const roads = new Set(["0,1", "1,0", "1,1"]);
  const layout = getVillageRoadLayout(grid, roads);
  expect(layout.segments).toHaveLength(3);
  const centres = layout.nodes.map((node) => worldGroundPoint(node, node.tile.width));
  const view = probe(await buildWorldRoadLayout(grid, roads, 724, { layout }));
  try {
    expect(
      view.hit(
        centres.reduce((n, p) => n + p.x, 0) / 3,
        centres.reduce((n, p) => n + p.z, 0) / 3,
      ),
    ).toBeDefined();
  } finally {
    view.dispose();
  }
});
