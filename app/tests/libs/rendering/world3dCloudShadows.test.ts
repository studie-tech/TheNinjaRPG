import { afterEach, expect, it, vi } from "bun:test";
import {
  BoxGeometry,
  Group,
  Mesh,
  MeshStandardMaterial,
  Scene,
  ShaderLib,
  Texture,
} from "three";
import {
  configureWorldCloudMaterials,
  createWorldCloudShadows3d,
} from "@/libs/rendering/world3d/cloudShadows";
import * as textures from "@/libs/rendering/world3d/modelTextures";
import { worldSunlight } from "@/libs/rendering/worldSunlight";
import { deferred } from "../../setup/deferred";

const cleanups: (() => void)[] = [];
afterEach(() => {
  for (const cleanup of cleanups.splice(0)) cleanup();
  vi.restoreAllMocks();
});
const fixture = () => {
  const scene = new Scene(),
    owner = new AbortController(),
    source = new Texture<HTMLImageElement>();
  const release = vi.fn(),
    invalidate = vi.fn(),
    onError = vi.fn();
  const load = vi
    .spyOn(textures, "acquireModelTexture")
    .mockReturnValue({ resource: Promise.resolve(source), release });
  const clouds = createWorldCloudShadows3d({
    scene,
    signal: owner.signal,
    invalidate,
    onError,
  });
  cleanups.push(() => {
    owner.abort();
    source.dispose();
  });
  return {
    scene,
    owner,
    source,
    release,
    invalidate,
    onError,
    load,
    clouds,
    update: (amount = 0.8, now = 1000) =>
      clouds.update(
        { now, delta: 0.016, reducedMotion: false },
        amount,
        worldSunlight(),
      ),
  };
};
const receiver = () => {
  const source = new MeshStandardMaterial(),
    geometry = new BoxGeometry(),
    root = new Group();
  const mesh = new Mesh(geometry, source);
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

it("retains source materials and reads each scene's sky without leaking cloud weather into portraits", async () => {
  const f = fixture(),
    r = receiver(),
    untouched = new Scene();
  expect(r.mesh.material).not.toBe(r.source);
  f.update(0);
  expect(f.load).not.toHaveBeenCalled();
  f.update();
  await f.clouds.ready();
  r.render(f.scene);
  expect(r.shader.uniforms.worldCloudMotion!.value.z).toBe(0.8);
  const mask = r.shader.uniforms.worldCloudMask!.value;
  expect(mask).not.toBe(f.source);
  expect(mask.source).toBe(f.source.source);
  r.render(untouched);
  expect(r.shader.uniforms.worldCloudMotion!.value.z).toBe(0);
  expect(r.shader.uniforms.worldCloudMask!.value).toBeNull();
  f.update(0.8, 0);
  r.render(f.scene);
  const start = r.shader.uniforms.worldCloudMotion!.value.clone();
  f.update(0.8, 1280000);
  r.render(f.scene);
  expect(r.shader.uniforms.worldCloudMotion!.value.equals(start)).toBe(true);
  const sourceDispose = vi.spyOn(f.source, "dispose"),
    samplerDispose = vi.spyOn(mask, "dispose");
  f.owner.abort();
  r.render(f.scene);
  expect(r.shader.uniforms.worldCloudMotion!.value.z).toBe(0);
  expect(samplerDispose).toHaveBeenCalledTimes(1);
  expect(sourceDispose).not.toHaveBeenCalled();
  expect(f.release).toHaveBeenCalledTimes(1);
});

it("backs off a failed mask while leaving the scene usable, then retries the same immutable resource", async () => {
  vi.spyOn(performance, "now").mockReturnValue(1000);
  const f = fixture();
  f.load.mockReturnValueOnce({
    resource: Promise.reject(new Error("Offline")),
    release: f.release,
  });
  f.update();
  await f.clouds.ready();
  for (let i = 0; i < 30; i++) f.update();
  expect(f.load).toHaveBeenCalledTimes(1);
  expect(f.onError).toHaveBeenCalledTimes(1);
  expect(f.clouds.missingAssets).toBe(1);
  vi.spyOn(performance, "now").mockReturnValue(31001);
  f.update();
  await f.clouds.ready();
  expect(f.load).toHaveBeenCalledTimes(2);
  expect(f.clouds.missingAssets).toBe(0);
});

it("releases a pending mask on cancellation without cloning a late result", async () => {
  const f = fixture(),
    pending = deferred<Texture<HTMLImageElement>>();
  f.load.mockReturnValueOnce({ resource: pending.promise, release: f.release });
  const clone = vi.spyOn(f.source, "clone");
  f.update();
  f.owner.abort();
  pending.resolve(f.source);
  await f.clouds.ready();
  expect(clone).not.toHaveBeenCalled();
  expect(f.invalidate).not.toHaveBeenCalled();
  expect(f.release).toHaveBeenCalledTimes(1);
});
