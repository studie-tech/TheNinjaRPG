import { expect, it } from "bun:test";
import {
  Color,
  DataTexture,
  FogExp2,
  Group,
  Mesh,
  PerspectiveCamera,
  RepeatWrapping,
  Scene,
  ShaderMaterial,
  Texture,
} from "three";
import { createHexGrid } from "@/libs/hexgrid";
import { createIceCamera } from "@/libs/rendering/world3d/iceReflection";
import { createSectorSky } from "@/libs/rendering/world3d/sky";
import { worldSunlight } from "@/libs/rendering/worldSunlight";
import type { WorldWeather } from "@/libs/rendering/worldWeatherState";
import { BUILTIN_TERRAINS_BY_KEY } from "@/libs/sector-map/terrains";
import type { RenderQuality } from "@/libs/visualEffects";

it("keeps scene fog on the same daylight, twilight and weather palette as the sky", () => {
  const scene = new Scene();
  const fog = new FogExp2(0, 0.03);
  scene.fog = fog;
  const owner = new AbortController();
  const sky = createSectorSky(scene, owner.signal);
  const camera = new PerspectiveCamera();
  const sun = worldSunlight();
  const mesh = scene.getObjectByName("sector-sky");
  if (!(mesh instanceof Mesh && mesh.material instanceof ShaderMaterial))
    throw new Error("Missing skyline");
  const uniforms = mesh.material.uniforms;
  const render = (
    day: number,
    weather?: WorldWeather,
    quality: RenderQuality = "low",
  ) => {
    sky(camera, { ...sun, day }, weather, 1, quality);
    const color = uniforms.horizon?.value;
    if (!(color instanceof Color)) throw new Error("Missing horizon");
    expect(fog.color.equals(color)).toBe(true);
    expect(fog.density).toBe(0.03);
    return color.clone();
  };

  const ridge = uniforms.skyline?.value;
  expect(ridge).toBeInstanceOf(DataTexture);
  expect(ridge.wrapS).toBe(RepeatWrapping);
  expect(ridge.image.height).toBe(1);
  for (const [quality, level] of [
    ["high", 2],
    ["balanced", 1],
    ["low", 0],
  ] as const) {
    sky(camera, sun, undefined, 1, quality);
    expect(uniforms.quality?.value).toBe(level);
    expect(uniforms.skyline?.value).toBe(ridge);
    expect(
      Object.values(uniforms).filter(({ value }) => value instanceof Texture),
    ).toHaveLength(1);
  }
  const clear = render(1);
  expect(clear.b).toBeGreaterThan(clear.g);
  expect(clear.g).toBeGreaterThan(clear.r);
  const mist = render(1, undefined, "high");
  expect(mist.r).toBeLessThan(clear.r);
  expect(mist.b).toBeGreaterThan(mist.r);
  expect(render(1, undefined, "balanced").equals(clear)).toBe(true);
  expect(render(0, undefined, "high").equals(render(0))).toBe(true);
  const twilight = render(0.5);
  expect(twilight.r).toBeGreaterThan(clear.r);
  expect(Math.abs(twilight.g - twilight.b)).toBeLessThan(0.09);
  expect(render(0).b).toBeLessThan(clear.b);

  const clouds = render(1, { kind: "clouds", intensity: 1 });
  const snow = render(1, { kind: "snow", intensity: 1 });
  expect(clouds.b).toBeLessThan(clear.b);
  expect(clouds.b).toBeGreaterThan(snow.b);
  const sand = render(1, { kind: "sandstorm", intensity: 1 });
  expect(sand.r).toBeGreaterThan(sand.b);
  expect(render(1, { kind: "sandstorm", intensity: 1 }, "high").equals(sand)).toBe(
    true,
  );
  expect(render(1, undefined, "high").equals(mist)).toBe(true);
  expect(render(1, { kind: "sandstorm", intensity: 2 }).equals(sand)).toBe(true);
  for (const intensity of [0, -1, Number.NaN]) {
    expect(render(1, { kind: "sandstorm", intensity }).equals(clear)).toBe(true);
  }
  owner.abort();
});

it("marks sky fragments only in the reflection camera and restores main view coverage", () => {
  const scene = new Scene();
  const owner = new AbortController();
  const update = createSectorSky(scene, owner.signal);
  const camera = new PerspectiveCamera();
  const mirror = createIceCamera().camera;
  update(camera, worldSunlight(), undefined, 1, "high");
  const sky = scene.getObjectByName("sector-sky");
  if (!(sky instanceof Mesh && sky.material instanceof ShaderMaterial))
    throw new Error("Missing skyline");
  expect(sky.material.transparent).toBe(false);
  expect(sky.material.fragmentShader).toContain("vec4(colour,reflectedSky ? 0. : 1.)");
  for (const view of [camera, mirror, camera]) {
    sky.onBeforeRender(
      {} as never,
      scene,
      view,
      sky.geometry,
      sky.material,
      new Group(),
    );
    expect(sky.material.uniforms.reflectedSky?.value).toBe(view === mirror);
  }
  owner.abort();
});

it("carries warm valley light into the High horizon while leaving weather and night in control", () => {
  const scene = new Scene();
  const fog = new FogExp2(0);
  scene.fog = fog;
  const owner = new AbortController();
  const sky = createSectorSky(scene, owner.signal);
  const camera = new PerspectiveCamera();
  const sun = worldSunlight();
  const render = (
    terrain: "ground" | "dessert" | "ice",
    quality: RenderQuality,
    day = 1,
    weather?: WorldWeather,
  ) => {
    const grid = createHexGrid(40, 1, 1, { x: 0, y: 0 }).map((tile) => {
      tile.spec = BUILTIN_TERRAINS_BY_KEY.get(terrain);
      return tile;
    });
    sky(camera, { ...sun, day }, weather, 1, quality, grid);
    return fog.color.clone();
  };
  const clear = render("ground", "high");
  for (const terrain of ["ice", "dessert"] as const) {
    const warm = render(terrain, "high");
    const standard = render(terrain, "balanced");
    expect(warm.r).toBeGreaterThan(clear.r);
    expect(warm.r / warm.b).toBeGreaterThan(standard.r / standard.b);
    if (terrain === "dessert") expect(warm.g).toBeLessThan(clear.g);
    expect(render(terrain, "high", 0).equals(render(terrain, "low", 0))).toBe(true);
    const storm = { kind: "snow", intensity: 1 } as const;
    expect(
      render(terrain, "high", 1, storm).equals(render(terrain, "low", 1, storm)),
    ).toBe(true);
  }
  expect(render("ground", "high").equals(clear)).toBe(true);
  owner.abort();
});
