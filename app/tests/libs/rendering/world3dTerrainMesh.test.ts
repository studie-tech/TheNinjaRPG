import { describe, expect, it } from "bun:test";
import { Raycaster, Vector3 } from "three";
import { createHexGrid } from "@/libs/hexgrid";
import { buildWorldTerrain, worldGroundPoint } from "@/libs/rendering/world3d/terrain";
import { createWorldTerrainMesh } from "@/libs/rendering/world3d/terrainMesh";
import { BUILTIN_TERRAINS_BY_KEY } from "@/libs/sector-map/terrains";

const grid = () =>
  createHexGrid(40, 2, 1, { x: 0, y: 0 }).map((tile) => {
    tile.spec = BUILTIN_TERRAINS_BY_KEY.get(tile.col ? "ocean" : "ground");
    tile.terrace = tile.col ? -3 : 2;
    tile.level = 0.5;
    return tile;
  });

describe("3D terrain ownership", () => {
  it("picks land and water at their visible surface after translating a sector", () => {
    const data = buildWorldTerrain(grid()),
      world = createWorldTerrainMesh(data);
    world.container.position.set(13, 1.5, -8);
    for (const tile of data.tiles) {
      const point = worldGroundPoint(tile, tile.width);
      const ray = new Raycaster(
        new Vector3(point.x + 13, 10, point.z - 8),
        new Vector3(0, -1, 0),
      );
      expect(world.pick(ray)).toBe(tile);
    }
    world.dispose();
  });

  it("picks the raised bank and the water on opposite sides of the hex edge", () => {
    const data = buildWorldTerrain(grid()),
      world = createWorldTerrainMesh(data);
    const land = data.tiles[0]!,
      water = data.tiles[1]!;
    const a = worldGroundPoint(land, land.width),
      b = worldGroundPoint(water, water.width);
    for (const t of [0.49, 0.51]) {
      const ray = new Raycaster(
        new Vector3(a.x + (b.x - a.x) * t, 10, a.z + (b.z - a.z) * t),
        new Vector3(0, -1, 0),
      );
      expect(world.pick(ray)).toBe(t < 0.5 ? land : water);
    }
    world.dispose();
  });

  it("returns no tile beyond the mesh without snapping to a boundary cell", () => {
    const world = createWorldTerrainMesh(buildWorldTerrain(grid()));
    expect(
      world.pick(new Raycaster(new Vector3(100, 10, 100), new Vector3(0, -1, 0))),
    ).toBeNull();
    world.dispose();
  });
});
