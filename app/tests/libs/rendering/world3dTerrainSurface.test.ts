import { afterEach, expect, it, vi } from "bun:test";
import {
  BoxGeometry,
  Group,
  Mesh,
  MeshStandardMaterial,
  NoColorSpace,
  RepeatWrapping,
  Scene,
  ShaderLib,
  Texture,
} from "three";
import { configureWorldCloudMaterials } from "@/libs/rendering/world3d/cloudShadows";
import * as textures from "@/libs/rendering/world3d/modelTextures";
import {
  configureWorldTerrainSurface,
  createWorldTerrainSurface,
} from "@/libs/rendering/world3d/terrainSurface";
import { configureWorldWaterMaterial } from "@/libs/rendering/world3d/water";
import { deferred } from "../../setup/deferred";

const cleanups: (() => void)[] = [];
afterEach(() => {
  for (const cleanup of cleanups.splice(0)) cleanup();
  vi.restoreAllMocks();
});

const fixture = () => {
  const scene = new Scene(),
    owner = new AbortController(),
    source = new Texture<HTMLImageElement>(),
    release = vi.fn(),
    invalidate = vi.fn(),
    onError = vi.fn();
  const load = vi
    .spyOn(textures, "acquireModelTexture")
    .mockReturnValue({ resource: Promise.resolve(source), release });
  const surface = createWorldTerrainSurface({
    scene,
    signal: owner.signal,
    invalidate,
    onError,
  });
  cleanups.push(() => {
    owner.abort();
    source.dispose();
  });
  return { scene, owner, source, release, invalidate, onError, load, surface };
};

const receiver = (water = false) => {
  const source = new MeshStandardMaterial(),
    geometry = new BoxGeometry(),
    root = new Group(),
    mesh = new Mesh(geometry, source);
  if (water) cleanups.push(configureWorldWaterMaterial(mesh));
  else configureWorldTerrainSurface(source);
  root.add(mesh);
  const release = configureWorldCloudMaterials(root);
  cleanups.push(() => {
    release();
    source.dispose();
    geometry.dispose();
  });
  const shader = {
    vertexShader: ShaderLib.standard.vertexShader,
    fragmentShader: ShaderLib.standard.fragmentShader,
    uniforms: {} as Record<string, { value: any }>,
  };
  mesh.material.onBeforeCompile(
    shader as Parameters<typeof mesh.material.onBeforeCompile>[0],
    {} as never,
  );
  const render = (scene: Scene) =>
    mesh.material.onBeforeRender({} as never, scene, {} as never, geometry, mesh, root);
  return { source, mesh, shader, render };
};

it("loads on demand and shares one numerical sampler across a scene's sectors", async () => {
  const f = fixture(),
    first = receiver(),
    second = receiver();
  expect(f.load).not.toHaveBeenCalled();
  first.render(f.scene);
  second.render(f.scene);
  expect(f.load).toHaveBeenCalledTimes(1);
  expect(first.shader.uniforms.worldTerrainDetail!.value).toBe(0);
  await f.surface.ready();
  first.render(f.scene);
  second.render(f.scene);
  const sampler = first.shader.uniforms.worldTerrainSurface!.value as Texture;
  expect(sampler).not.toBe(f.source);
  expect(sampler.source).toBe(f.source.source);
  expect(sampler).toBe(second.shader.uniforms.worldTerrainSurface!.value);
  expect(sampler.colorSpace).toBe(NoColorSpace);
  expect(sampler.flipY).toBe(false);
  expect(sampler.wrapS).toBe(RepeatWrapping);
  expect(sampler.wrapT).toBe(RepeatWrapping);
  expect(first.shader.uniforms.worldTerrainDetail!.value).toBe(1);
  expect(f.invalidate).toHaveBeenCalledTimes(1);
  first.render(new Scene());
  expect(first.shader.uniforms.worldTerrainDetail!.value).toBe(0);
  expect(first.shader.uniforms.worldTerrainSurface!.value).toBeNull();
  const dispose = vi.spyOn(sampler, "dispose"),
    sourceDispose = vi.spyOn(f.source, "dispose");
  f.owner.abort();
  f.surface.dispose();
  second.render(f.scene);
  expect(second.shader.uniforms.worldTerrainDetail!.value).toBe(0);
  expect(dispose).toHaveBeenCalledTimes(1);
  expect(sourceDispose).not.toHaveBeenCalled();
  expect(f.release).toHaveBeenCalledTimes(1);
});

it("shares the ground grain with the waterline and unbinds it on disposal", async () => {
  const f = fixture(),
    land = receiver(),
    water = receiver(true);
  land.render(f.scene);
  await f.surface.ready();
  land.render(f.scene);
  water.render(f.scene);
  expect(f.load).toHaveBeenCalledTimes(1);
  expect(water.shader.uniforms.worldTerrainDetail!.value).toBe(1);
  expect(water.shader.uniforms.worldTerrainSurface!.value).toBe(
    land.shader.uniforms.worldTerrainSurface!.value,
  );
  f.owner.abort();
  water.render(f.scene);
  expect(water.shader.uniforms.worldTerrainSurface!.value).toBeNull();
});

it("keeps plain terrain available after failure and retries the immutable source on a later draw", async () => {
  vi.spyOn(performance, "now").mockReturnValue(1000);
  const f = fixture(),
    r = receiver();
  f.load.mockReturnValueOnce({
    resource: Promise.reject(new Error("Offline")),
    release: f.release,
  });
  r.render(f.scene);
  await f.surface.ready();
  for (let i = 0; i < 30; i++) r.render(f.scene);
  expect(f.load).toHaveBeenCalledTimes(1);
  expect(f.onError).toHaveBeenCalledTimes(1);
  expect(r.shader.uniforms.worldTerrainDetail!.value).toBe(0);
  expect(f.release).toHaveBeenCalledTimes(1);
  vi.spyOn(performance, "now").mockReturnValue(31001);
  r.render(f.scene);
  await f.surface.ready();
  r.render(f.scene);
  expect(f.load).toHaveBeenCalledTimes(2);
  expect(f.load.mock.calls[0]).toEqual(f.load.mock.calls[1]);
  expect(r.shader.uniforms.worldTerrainDetail!.value).toBe(1);
});

it("releases a pending surface without cloning or invalidating after cancellation", async () => {
  const f = fixture(),
    r = receiver(),
    pending = deferred<Texture<HTMLImageElement>>();
  f.load.mockReturnValueOnce({ resource: pending.promise, release: f.release });
  const clone = vi.spyOn(f.source, "clone");
  r.render(f.scene);
  f.owner.abort();
  pending.resolve(f.source);
  await f.surface.ready();
  expect(clone).not.toHaveBeenCalled();
  expect(f.invalidate).not.toHaveBeenCalled();
  expect(f.release).toHaveBeenCalledTimes(1);
});

it("composes surface and cloud shaders on the same terrain material", () => {
  const r = receiver();
  expect(r.mesh.material).not.toBe(r.source);
  expect(r.shader.vertexShader).toContain("vTerrainSurface");
  expect(r.shader.vertexShader).toContain("vWorldCloudPosition");
  expect(r.shader.fragmentShader).toContain("vTerrainSurface.z > 0.8");
  expect(r.shader.fragmentShader).toContain("texture2D(worldTerrainSurface");
  expect(r.shader.uniforms.worldCloudMask).toBeDefined();
  expect(r.shader.uniforms.worldTerrainSurface!.value).toBeNull();
  expect(r.mesh.material.customProgramCacheKey()).toContain("world-terrain-surface-v2");
});
