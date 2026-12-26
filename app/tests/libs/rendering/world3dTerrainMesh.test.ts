import { describe, expect, it, vi } from "bun:test";
import {
  Frustum,
  Group,
  Matrix4,
  Mesh,
  OrthographicCamera,
  Raycaster,
  Scene,
  Vector3,
  type WebGLRenderer,
} from "three";
import { createHexGrid } from "@/libs/hexgrid";
import { WORLD_MODEL_SHADOW_LAYER } from "@/libs/rendering/world3d/modelInstances";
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
      const hit = ray.intersectObject(world.container, true)[0];
      expect(world.tileAtHit(hit)).toBe(tile);
      const neighbour = createWorldTerrainMesh(buildWorldTerrain(grid()));
      expect(neighbour.tileAtHit(hit)).toBeNull();
      neighbour.dispose();
    }
    world.dispose();
  });

  it("rejects a flat lake below the mirror plane after sector recentering", () => {
    const field = createHexGrid(40, 16, 16, { x: 0, y: 0 }).map((tile) => {
      tile.spec = BUILTIN_TERRAINS_BY_KEY.get("ocean");
      tile.terrace = -3;
      tile.level = 0.5;
      return tile;
    });
    const world = createWorldTerrainMesh(buildWorldTerrain(field));
    const water = world.container.getObjectByName("world-water");
    if (!(water instanceof Mesh)) throw Error("Missing lake");
    world.container.position.set(12, -2, 7);
    world.container.updateMatrixWorld();
    const camera = new OrthographicCamera(-100, 100, 100, 0, 0.1, 200);
    camera.position.z = 100;
    camera.updateMatrixWorld();
    const view = new Frustum().setFromProjectionMatrix(
      new Matrix4().multiplyMatrices(
        camera.projectionMatrix,
        camera.matrixWorldInverse,
      ),
    );
    expect(view.intersectsObject(water)).toBeTrue();
    expect(water.intersectsFrustum(view)).toBeFalse();
    world.container.position.y = 2;
    world.container.updateMatrixWorld();
    expect(water.intersectsFrustum(view)).toBeTrue();
    world.dispose();
  });

  it("trims terrain separately for view and sunlight without changing off-screen hits", () => {
    const field = createHexGrid(40, 16, 16, { x: 0, y: 0 }).map((tile) => {
      tile.spec = BUILTIN_TERRAINS_BY_KEY.get("ground");
      tile.level = 0.5;
      tile.terrace = tile.col < 8 ? 0 : 1;
      return tile;
    });
    const data = buildWorldTerrain(field),
      world = createWorldTerrainMesh(data);
    const mesh = world.container.getObjectByName("world-terrain");
    if (!(mesh instanceof Mesh)) throw new Error("Missing terrain");
    const renderer = {} as WebGLRenderer,
      scene = new Scene(),
      group = new Group();
    scene.add(world.container);
    world.container.position.set(123, 0, 76);
    scene.updateMatrixWorld();
    const { geometry, material } = mesh;
    const overhead = (index: number) => {
      const tile = data.tiles.at(index)!;
      const at = worldGroundPoint(tile, tile.width);
      const camera = new OrthographicCamera(-1, 1, 1, -1, 0.1, 100);
      camera.position.copy(world.container.position).add(new Vector3(at.x, 20, at.z));
      camera.up.set(0, 0, -1);
      camera.lookAt(camera.position.x, 0, camera.position.z);
      camera.updateMatrixWorld();
      return camera;
    };
    const view = overhead(0),
      light = overhead(-1);
    const count = geometry.getAttribute("position").count;
    const colour = [renderer, scene, view, geometry, material, group] as const;
    const caster = mesh.getObjectByName("world-terrain-shadow");
    if (!(caster instanceof Mesh)) throw new Error("Missing terrain shadow");
    expect(mesh.castShadow).toBeFalse();
    expect(caster.castShadow).toBeTrue();
    expect(caster.layers.isEnabled(WORLD_MODEL_SHADOW_LAYER)).toBeTrue();
    expect(caster.layers.test(view.layers)).toBeFalse();
    const shadow = caster.geometry;
    const vertices = geometry.getAttribute("position");
    expect(shadow.getAttribute("position")).toBe(vertices);
    const expected: number[] = [];
    for (let i = 0; i < count; i += 3) {
      const y = vertices.getY(i);
      if (vertices.getY(i + 1) !== y || vertices.getY(i + 2) !== y)
        expected.push(i, i + 1, i + 2);
    }
    expect(expected.length).toBeLessThan(count / 2);
    expect(Array.from(shadow.index.array)).toEqual(expected);
    const dispose = vi.spyOn(shadow, "dispose");
    const depth = [renderer, scene, view, light, shadow, material, group] as const;
    caster.onBeforeShadow(...depth);
    expect(shadow.drawRange.start).toBeGreaterThan(0);
    expect(shadow.drawRange.start + shadow.drawRange.count).toBe(expected.length);
    caster.onAfterShadow(...depth);
    expect(shadow.drawRange).toEqual({ start: 0, count: Infinity });
    expect(geometry.drawRange).toEqual({ start: 0, count: Infinity });
    mesh.onBeforeRender(...colour);
    expect(geometry.drawRange.start).toBe(0);
    expect(geometry.drawRange.count).toBeGreaterThan(0);
    expect(geometry.drawRange.count).toBeLessThan(count);
    const ray = new Raycaster(light.position, new Vector3(0, -1, 0));
    const visible = { ...geometry.drawRange };
    expect(world.pick(ray)).toBeNull();
    expect(geometry.drawRange).toEqual(visible);
    mesh.onAfterRender(...colour);
    // A diagonal lane crosses many rows. Nonadjacent runs share one draw
    // and still resolve to their original tile in and out of the pass.
    const lane = overhead(Math.floor(data.tiles.length / 2));
    lane.top = 42;
    lane.bottom = -42;
    lane.updateProjectionMatrix();
    lane.rotateZ(0.65);
    lane.updateMatrixWorld();
    const narrow = [renderer, scene, lane, geometry, material, group] as const;
    mesh.onBeforeRender(...narrow);
    const index = geometry.getIndex();
    if (!index) throw new Error("Missing terrain indices");
    const version = index.version;
    const submitted = Array.from(index.array.slice(0, geometry.drawRange.count));
    expect(new Set(submitted).size).toBeLessThan(submitted.length);
    // A fan reuses its base and adjacent corner, so look for a forward gap.
    expect(
      submitted.some(
        (v, i) => i > 0 && i % 3 === 0 && Number(v) > Number(submitted[i - 1]) + 1,
      ),
    ).toBe(true);
    const point = new Raycaster(lane.position, new Vector3(0, -1, 0));
    expect(world.pick(point)).toBe(data.tiles.at(Math.floor(data.tiles.length / 2))!);
    mesh.onAfterRender(...narrow);

    const reflected = light.clone();
    reflected.userData.worldReflection = true;
    const mirror = [renderer, scene, reflected, geometry, material, group] as const;
    mesh.onBeforeRender(...mirror);
    expect(geometry.index).toBeNull();
    expect(world.pick(ray)).toBe(data.tiles.at(-1)!);
    mesh.onAfterRender(...mirror);
    mesh.onBeforeRender(...narrow);
    expect(geometry.index).toBe(index);
    expect(index.version).toBe(version);
    expect(Array.from(index.array.slice(0, geometry.drawRange.count))).toEqual(
      submitted,
    );
    mesh.onAfterRender(...narrow);
    // A full pass preserves the source corner values, including ledge masks.
    const all = overhead(0);
    all.left = all.bottom = -100;
    all.top = all.right = 100;
    all.updateProjectionMatrix();
    mesh.onBeforeRender(renderer, scene, all, geometry, material, group);
    expect(geometry.drawRange.count).toBe(count);
    const order = Array.from(index.array, Number);
    expect(new Set(order).size).toBeLessThan(count * 0.75);
    for (const name of Object.keys(geometry.attributes)) {
      const { array, itemSize } = geometry.getAttribute(name);
      expect(
        order.every((vertex, i) => {
          for (let c = 0; c < itemSize; c++)
            if (array[vertex * itemSize + c] !== array[i * itemSize + c]) return false;
          return true;
        }),
      ).toBeTrue();
    }
    mesh.onAfterRender(renderer, scene, all, geometry, material, group);
    const positions = vi.spyOn(mesh, "getVertexPosition");
    expect(world.pick(ray)).toBe(data.tiles.at(-1)!);
    expect(positions.mock.calls.length).toBeLessThan(count);
    positions.mockRestore();
    expect(geometry.drawRange).toEqual({ start: 0, count: Infinity });
    world.dispose();
    expect(dispose).toHaveBeenCalledTimes(1);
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

it.each([1, -1])(
  "extends polar terrain through the fog without adding travel targets (%i)",
  (direction) => {
    const field = grid();
    const data = buildWorldTerrain(field, undefined, undefined, {
      sector: direction > 0 ? 16 : 1930,
      direction,
      width: 2,
      height: 1,
    });
    const world = createWorldTerrainMesh(data);
    expect(data.tiles).toEqual(field.toArray());
    for (const tile of data.tiles) {
      const p = worldGroundPoint(tile, tile.width);
      for (const distance of [0, 3.5, 12, 60, 175]) {
        const ray = new Raycaster(
          new Vector3(p.x, 10, p.z - direction * distance),
          new Vector3(0, -1, 0),
        );
        expect(ray.intersectObject(world.container, true).length).toBeGreaterThan(0);
        expect(world.pick(ray)).toBe(distance ? null : tile);
      }
    }
    world.dispose();
  },
);
