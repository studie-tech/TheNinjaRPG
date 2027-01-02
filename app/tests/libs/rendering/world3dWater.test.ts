import { expect, it, vi } from "bun:test";
import {
  Group,
  type Material,
  type Mesh,
  OrthographicCamera,
  Raycaster,
  Scene,
  Vector3,
  type Vector4,
  type WebGLRenderer,
} from "three";
import { createHexGrid } from "@/libs/hexgrid";
import { buildWorldTerrain, worldGroundPoint } from "@/libs/rendering/world3d/terrain";
import { createWorldTerrainMesh } from "@/libs/rendering/world3d/terrainMesh";
import { createWorldWater3d } from "@/libs/rendering/world3d/water";
import { createWorldWeather3d } from "@/libs/rendering/world3d/weather";
import { BUILTIN_TERRAINS_BY_KEY } from "@/libs/sector-map/terrains";

const fixture = (frozen = false) => {
  const grid = createHexGrid(40, 2, 1, { x: 0, y: 0 }).map((tile) => {
    tile.spec = BUILTIN_TERRAINS_BY_KEY.get("ocean");
    tile.terrace = -3;
    tile.frozen = frozen || tile.col === 1;
    tile.level = 0.5;
    return tile;
  });
  const data = buildWorldTerrain(grid),
    terrain = createWorldTerrainMesh(data),
    scene = new Scene(),
    owner = new AbortController(),
    invalidate = vi.fn(),
    camera = new OrthographicCamera();
  scene.add(terrain.container);
  const water = createWorldWater3d({ scene, signal: owner.signal, invalidate });
  const mesh = terrain.container.getObjectByName("world-water") as Mesh;
  const material = mesh.material as Material;
  const shader = {
    vertexShader: "void main() { #include <worldpos_vertex> }",
    fragmentShader: `void main() {
      #include <color_fragment>
      #include <normal_fragment_maps>
      #include <lights_fragment_begin>
    }`,
    uniforms: {} as Record<string, { value: unknown }>,
  };
  material.onBeforeCompile(
    shader as Parameters<Material["onBeforeCompile"]>[0],
    {} as WebGLRenderer,
  );
  const draw = (target = scene) =>
    material.onBeforeRender(
      {} as WebGLRenderer,
      target,
      camera,
      mesh.geometry,
      mesh,
      new Group(),
    );
  return {
    data,
    terrain,
    scene,
    owner,
    camera,
    water,
    mesh,
    material,
    shader,
    draw,
    invalidate,
    value: () => (shader.uniforms.worldWaterMotion!.value as Vector4).toArray(),
    update: (now = 2000, enabled = true, reducedMotion = false, rain = 0, storm = 0) =>
      water.update({ now, delta: 0.016, reducedMotion }, enabled, rain, storm),
    dispose: () => {
      owner.abort();
      terrain.dispose();
    },
  };
};

it("keeps water and ice in one pass with a one-byte motion mask and unchanged picking", () => {
  const f = fixture();
  const mask = f.mesh.geometry.getAttribute("waterLive"),
    vertices = f.mesh.geometry.getAttribute("position"),
    original = vertices.array.slice();
  expect(mask.normalized).toBe(true);
  expect(mask.array).toBeInstanceOf(Uint8Array);
  expect(mask.array.byteLength).toBe(vertices.count);
  const shore = f.mesh.geometry.getAttribute("waterShore");
  expect(shore.normalized).toBe(true);
  expect(shore.array).toBeInstanceOf(Uint8Array);
  expect(shore.array.byteLength).toBe(vertices.count);
  // Open oceans, including unloaded sector boundaries, must not invent a foam rim.
  let iceRim = 0;
  for (const [i, owner] of f.data.water.tileIndices.entries())
    for (let vertex = i * 3; vertex < i * 3 + 3; vertex++) {
      const frozen = f.data.tiles[owner]!.frozen;
      expect(mask.getX(vertex)).toBe(frozen ? 0 : 1);
      if (!frozen) expect(shore.getX(vertex)).toBe(1);
      else if (shore.getX(vertex) === 0) iceRim++;
    }
  expect(iceRim).toBeGreaterThan(0);
  // Directional shadows follow ripples under the thaw, stopping on solid ice.
  expect(f.shader.fragmentShader).toContain(
    "vDirectionalShadowCoord[ i ] + vec4(current.yx",
  );
  expect(f.shader.fragmentShader).toContain(
    "waterShadowFlow = liquid * (vWaterLive > 0.5 ? vWaterShore : 1.0)",
  );
  for (const now of [0, 1000, 64000, 64001]) {
    f.update(now, true, false, 1, 1);
    f.draw();
    for (const tile of f.data.tiles) {
      const p = worldGroundPoint(tile, tile.width);
      expect(
        f.terrain.pick(new Raycaster(new Vector3(p.x, 10, p.z), new Vector3(0, -1, 0))),
      ).toBe(tile);
    }
  }
  expect(vertices.array).toEqual(original);
  expect(f.terrain.container.children).toHaveLength(2);
  f.dispose();
});

it("uses the scene clock and stops for reduced motion, disabled weather, hidden terrain and disposal", async () => {
  const f = fixture();
  f.update();
  expect(f.water.isMoving()).toBe(false);
  f.draw();
  expect(f.value()).toEqual([2, 0.6, 0, 1]);
  expect(f.water.isMoving()).toBe(true);
  await Promise.resolve();
  expect(f.invalidate).toHaveBeenCalledTimes(1);
  f.update(65000, true, false, 0.7, 0.5);
  f.draw();
  expect(f.value()).toEqual([1, 0.8, 0.7, 1]);
  for (const [enabled, reduced] of [
    [false, false],
    [true, true],
  ]) {
    f.update(3000, enabled, reduced);
    f.draw();
    expect(f.value()[3]).toBe(0);
    expect(f.water.isMoving()).toBe(false);
  }
  f.update();
  f.terrain.container.visible = false;
  expect(f.water.isMoving()).toBe(false);
  f.terrain.container.visible = true;
  expect(f.water.isMoving()).toBe(true);
  f.terrain.dispose();
  expect(f.water.isMoving()).toBe(false);
  f.owner.abort();
  f.draw();
  expect(f.value()).toEqual([0, 0, 0, 0]);
  f.dispose();
});

it("keeps all-frozen terrain rigid without registering motion or scheduling a wake", async () => {
  const f = fixture(true);
  f.update(1000, true, false, 1, 1);
  f.draw();
  await Promise.resolve();
  expect(f.mesh.geometry.hasAttribute("waterLive")).toBe(false);
  expect(f.mesh.geometry.hasAttribute("waterShore")).toBe(false);
  expect(f.shader.uniforms.worldWaterMotion).toBeUndefined();
  expect(f.water.isMoving()).toBe(false);
  expect(f.invalidate).not.toHaveBeenCalled();
  f.dispose();
});

it("does not keep an otherwise idle scene running for water outside the camera", () => {
  const f = fixture();
  f.scene.updateMatrixWorld(true);
  f.draw();
  f.camera.position.set(0, 10, 5);
  f.camera.lookAt(0, 0, 0);
  f.camera.updateMatrixWorld(true);
  f.water.update(
    { now: 1000, delta: 0.016, reducedMotion: false },
    true,
    0,
    0,
    f.camera,
  );
  expect(f.water.isMoving()).toBe(true);
  f.camera.position.x += 1000;
  f.camera.updateMatrixWorld(true);
  expect(f.water.isMoving()).toBe(false);
  f.dispose();
});

it("does not leak water into another scene or wake a released owner", async () => {
  const f = fixture(),
    other = new Scene();
  f.update();
  f.draw();
  other.add(f.terrain.container);
  f.draw(other);
  expect(f.value()).toEqual([0, 0, 0, 0]);
  expect(f.water.isMoving()).toBe(false);
  await Promise.resolve();
  expect(f.invalidate).not.toHaveBeenCalled();
  f.scene.add(f.terrain.container);
  f.draw();
  f.owner.abort();
  await Promise.resolve();
  expect(f.invalidate).not.toHaveBeenCalled();
  f.dispose();
});

it("drives waves and rain rings through the weather owner while leaving snow and ice without rings", () => {
  const f = fixture();
  f.water.dispose();
  const weather = createWorldWeather3d({ scene: f.scene, signal: f.owner.signal });
  for (const [kind, rain] of [
    ["clear", 0],
    ["rain", 0.75],
    ["snow", 0],
  ] as const) {
    weather.update({
      frame: { now: 3000, delta: 0.016, reducedMotion: false },
      weather: { kind, intensity: 0.75 },
      enabled: true,
      camera: f.camera,
      target: new Vector3(),
      pixelsPerMetre: 20,
    });
    f.draw();
    expect(f.value()[2]).toBe(rain);
    expect(weather.isMoving()).toBe(true);
  }
  weather.dispose();
  f.draw();
  expect(f.value()).toEqual([0, 0, 0, 0]);
  f.dispose();
});
