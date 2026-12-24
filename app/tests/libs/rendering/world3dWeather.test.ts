import { afterEach, expect, it, vi } from "bun:test";
import {
  BoxGeometry,
  Color,
  FogExp2,
  Group,
  type InstancedBufferAttribute,
  type InstancedBufferGeometry,
  Matrix4,
  type Mesh,
  MeshStandardMaterial,
  OrthographicCamera,
  PerspectiveCamera,
  Scene,
  type ShaderMaterial,
  Texture,
  Mesh as ThreeMesh,
  Vector3,
} from "three";
import { instanceWorldModel } from "@/libs/rendering/world3d/modelInstances";
import * as textures from "@/libs/rendering/world3d/modelTextures";
import { createWorldWeather3d } from "@/libs/rendering/world3d/weather";
import type { WorldWeather } from "@/libs/rendering/worldWeatherState";

const cleanups: (() => void)[] = [];
afterEach(() => {
  for (const cleanup of cleanups.splice(0)) cleanup();
  vi.restoreAllMocks();
});
const fixture = (lightLayout = false) => {
  const mask = new Texture<HTMLImageElement>();
  vi.spyOn(textures, "acquireModelTexture").mockReturnValue({
    resource: Promise.resolve(mask),
    release: vi.fn(),
  });
  cleanups.push(() => mask.dispose());
  const scene = new Scene(),
    owner = new AbortController();
  scene.background = new Color("#d0d5c4");
  scene.fog = new FogExp2("#d0d5c4", 0.004);
  const originalFog = scene.fog,
    camera = new OrthographicCamera(-20, 20, 15, -15, 0.1, 400);
  camera.position.set(0, 40, 35);
  camera.lookAt(0, 0, 0);
  camera.updateMatrixWorld(true);
  const weather = createWorldWeather3d({ scene, signal: owner.signal, lightLayout });
  cleanups.push(() => owner.abort());
  const update = (
    kind: WorldWeather["kind"],
    intensity = 1,
    enabled = true,
    reducedMotion = false,
    now = 1000,
  ) =>
    weather.update({
      frame: { now, delta: 0.016, reducedMotion },
      weather: { kind, intensity },
      enabled,
      camera,
      target: new Vector3(3, 2, 4),
      brightness: 1,
      pixelsPerMetre: 20,
    });
  const mesh = () =>
    weather.container.children[0] as Mesh<InstancedBufferGeometry, ShaderMaterial>;
  return { scene, owner, originalFog, camera, weather, update, mesh };
};

it("keeps clear skies allocation-free and restores the original atmosphere when weather is disabled", () => {
  const f = fixture();
  f.update("clear");
  expect(f.weather.container.children).toHaveLength(0);
  expect(f.weather.isFalling()).toBe(false);
  f.update("clouds", 0.7);
  expect(f.weather.container.children).toHaveLength(0);
  expect(f.scene.fog).not.toBe(f.originalFog);
  expect(f.weather.light.sun).toBeLessThan(1);
  f.update("rain", 1, false);
  expect(f.scene.fog).toBe(f.originalFog);
  expect(f.weather.light).toEqual({ sun: 1, ambient: 1 });
  f.update("snow", 1, true, true);
  expect(f.weather.isFalling()).toBe(false);
  expect(f.weather.container.children).toHaveLength(0);
  f.update("rain", Number.NaN);
  expect(f.weather.isFalling()).toBe(false);
});

it("separates tree rows without accumulating haze or fogging the overview", () => {
  const f = fixture();
  const camera = new PerspectiveCamera();
  camera.position.set(0, 2, 5);
  const measure = (
    quality: "low" | "balanced" | "high",
    mistClimate?: "temperate" | "arid",
    day = 1,
  ) => {
    f.weather.update({
      frame: { now: 1000, delta: 0.016, reducedMotion: false },
      weather: { kind: "clear", intensity: 0 },
      camera,
      target: new Vector3(),
      enabled: true,
      pixelsPerMetre: 20,
      quality,
      mistClimate,
      sun: { x: 0, y: 0, z: 1, day },
    });
    const fog = f.scene.fog;
    if (!(fog instanceof FogExp2)) throw new Error("Missing atmosphere");
    return fog.density;
  };
  const clear = measure("low");
  const dust = measure("high", "arid");
  expect(dust).toBeGreaterThan(clear);
  // Over a 60 m clearing, dry haze adds at most three points of opacity.
  const transmission = (density: number) => Math.exp(-((60 * density) ** 2));
  expect(transmission(clear) - transmission(dust)).toBeLessThan(0.03);
  expect(measure("high", "temperate")).toBeGreaterThan(dust);
  expect(measure("high", "arid")).toBe(dust);
  expect(measure("high")).toBe(clear);
  for (const climate of ["temperate", "arid"] as const) {
    expect(measure("high", climate, 0)).toBeGreaterThan(measure("high", climate));
    expect(measure("low", climate, 0)).toBe(clear);
    expect(measure("low", climate)).toBe(clear);
    expect(measure("balanced", climate)).toBe(clear);
  }
  camera.position.set(0, 60, 25);
  expect(measure("high", "temperate", 0)).toBe(measure("low", "temperate", 0));
  expect(measure("high", "temperate")).toBe(measure("low"));
  expect(measure("high", "arid")).toBe(measure("low"));
  expect(f.weather.container.children).toHaveLength(0);
});

it("keeps a clear-sky foliage breeze on the scene clock and stops it with weather or reduced motion", () => {
  const f = fixture(),
    source = new Group(),
    geometry = new BoxGeometry(),
    material = new MeshStandardMaterial();
  source.add(new ThreeMesh(geometry, material));
  const batch = instanceWorldModel(source, [new Matrix4()], 16, 0.11);
  f.scene.add(batch.container);
  const leaf = batch.container.children[0] as ThreeMesh;
  // The actual draw binds the foliage to its weather owner without a separate animation loop.
  leaf.onBeforeRender(
    {} as Parameters<typeof leaf.onBeforeRender>[0],
    f.scene,
    f.camera,
    geometry,
    material,
    new Group(),
  );
  f.update("clear");
  expect(f.weather.isMoving()).toBe(true);
  expect(f.weather.isFalling()).toBe(false);
  expect(f.weather.container.children).toHaveLength(0);
  f.update("clear", 1, false);
  expect(f.weather.isMoving()).toBe(false);
  f.update("clear", 1, true, true);
  expect(f.weather.isMoving()).toBe(false);
  batch.dispose();
  geometry.dispose();
  material.dispose();
});

it("reuses one depth-tested batch and immutable seeds across camera motion and precipitation kinds", () => {
  const f = fixture();
  f.update("rain");
  const mesh = f.mesh(),
    geometry = mesh.geometry,
    seeds = geometry.getAttribute("seed") as InstancedBufferAttribute,
    data = seeds.array.slice(),
    version = seeds.version;
  expect(geometry.instanceCount).toBe(384);
  expect(mesh.material.depthTest).toBe(true);
  expect(mesh.material.depthWrite).toBe(false);
  f.camera.position.x += 4;
  f.camera.updateMatrixWorld(true);
  f.update("snow", 0.5, true, false, 1200);
  expect(f.mesh()).toBe(mesh);
  expect(geometry.instanceCount).toBe(192);
  expect(seeds.version).toBe(version);
  expect(seeds.array).toEqual(data);
  expect(mesh.material.uniforms.mode!.value).toBe(2);
  expect(mesh.material.uniforms.time!.value).toBe(1.2);
  expect(mesh.material.uniforms.centre!.value.toArray()).toEqual([3, 14, 4]);
  f.update("sandstorm");
  expect(f.mesh()).toBe(mesh);
  expect(mesh.material.uniforms.mode!.value).toBe(3);
  f.update("clear");
  expect(f.weather.container.visible).toBe(false);
  expect(f.scene.fog).toBe(f.originalFog);
});

it("bounds light-layout particles, releases geometry once and restores fog on cancellation", () => {
  const f = fixture(true);
  f.update("snow", 5);
  const mesh = f.mesh(),
    destroyGeometry = vi.spyOn(mesh.geometry, "dispose"),
    destroyMaterial = vi.spyOn(mesh.material, "dispose");
  expect(mesh.geometry.instanceCount).toBe(96);
  f.owner.abort();
  f.weather.dispose();
  expect(destroyGeometry).toHaveBeenCalledTimes(1);
  expect(destroyMaterial).toHaveBeenCalledTimes(1);
  expect(f.scene.fog).toBe(f.originalFog);
  expect(f.weather.container.parent).toBeNull();
});

it("keeps cloud motion off for disabled shadows, night, reduced motion and disabled weather", async () => {
  const f = fixture();
  f.update("clouds");
  await f.weather.ready();
  expect(f.weather.isMoving()).toBe(true);
  for (const disabled of ["shadows", "night", "motion", "weather"]) {
    f.weather.update({
      frame: { now: 1000, delta: 0.016, reducedMotion: disabled === "motion" },
      weather: { kind: "clouds", intensity: 1 },
      camera: f.camera,
      target: new Vector3(),
      enabled: disabled !== "weather",
      shadows: disabled !== "shadows",
      sun: { x: 1, y: 0, z: 0.28, day: disabled === "night" ? 0 : 1 },
      pixelsPerMetre: 20,
    });
    expect(f.weather.isMoving()).toBe(false);
    expect(f.weather.isFalling()).toBe(false);
    expect(f.weather.container.children).toHaveLength(0);
  }
  expect(f.scene.fog).toBe(f.originalFog);
  expect(f.weather.light).toEqual({ sun: 1, ambient: 1 });
});
