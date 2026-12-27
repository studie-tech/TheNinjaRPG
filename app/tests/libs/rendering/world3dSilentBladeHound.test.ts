import { afterEach, expect, it, vi } from "bun:test";
import {
  AnimationClip,
  Bone,
  BufferGeometry,
  Float32BufferAttribute,
  Group,
  MeshStandardMaterial,
  NumberKeyframeTrack,
  Skeleton,
  SkinnedMesh,
  Uint16BufferAttribute,
} from "three";
import type { GLTF } from "three/addons/loaders/GLTFLoader.js";
import * as media from "@/libs/rendering/world3d/modelMedia";
import { createSilentBladeHound } from "@/libs/rendering/world3d/silentBladeHound";
import { deferred } from "../../setup/deferred";

const cleanups: (() => void)[] = [];
afterEach(() => {
  for (const cleanup of cleanups.splice(0)) cleanup();
  vi.restoreAllMocks();
});

const fixture = () => {
  const scene = new Group(),
    bone = new Bone(),
    geometry = new BufferGeometry(),
    material = new MeshStandardMaterial(),
    owner = new AbortController();
  bone.name = "Body";
  geometry.setAttribute(
    "position",
    new Float32BufferAttribute([0, 0, 0, 1, 0, 0, 0, 1, 0], 3),
  );
  geometry.setAttribute("skinIndex", new Uint16BufferAttribute(Array(12).fill(0), 4));
  geometry.setAttribute(
    "skinWeight",
    new Float32BufferAttribute([1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0], 4),
  );
  const mesh = new SkinnedMesh(geometry, material),
    skeleton = new Skeleton([bone]);
  scene.add(bone, mesh);
  scene.updateMatrixWorld(true);
  mesh.bind(skeleton);
  const animations = ["idle", "walk", "run", "attack", "hurt", "die"].map(
    (name, i) =>
      new AnimationClip(name, 1, [
        new NumberKeyframeTrack("Body.position[x]", [0, 1], [0, i + 1]),
      ]),
  );
  const source = { scene, animations } as unknown as GLTF,
    release = vi.fn(),
    load = vi
      .spyOn(media, "acquireModelMedia")
      .mockReturnValue({ resource: Promise.resolve(source), release });
  cleanups.push(() => {
    owner.abort();
    geometry.dispose();
    material.dispose();
    skeleton.dispose();
  });
  return { source, mesh, bone, geometry, material, owner, release, load };
};

it("keeps independent poses and lighting materials while sharing cached geometry", async () => {
  const f = fixture(),
    a = await createSilentBladeHound(f.owner.signal),
    b = await createSilentBladeHound(f.owner.signal);
  const bones = [a, b].map((actor) => actor.root.getObjectByName("Body"));
  a.render("walk", 0.5);
  b.render("idle", 0.25);
  expect(bones[0]?.position.x).toBeCloseTo(1.5, 6);
  expect(bones[1]?.position.x).toBeCloseTo(0.25, 6);
  expect(f.bone.position.x).toBe(0);
  const meshes: SkinnedMesh[] = [];
  for (const actor of [a, b])
    actor.root.traverse((object) => {
      if (object instanceof SkinnedMesh) meshes.push(object);
    });
  expect(meshes).toHaveLength(2);
  expect(meshes[0]?.geometry).toBe(f.geometry);
  expect(meshes[1]?.geometry).toBe(f.geometry);
  expect(meshes[0]?.skeleton).not.toBe(meshes[1]?.skeleton);
  expect(meshes[0]?.material).not.toBe(meshes[1]?.material);
  expect(meshes[0]?.material).not.toBe(f.material);
  expect(meshes.every((mesh) => mesh.castShadow && mesh.receiveShadow)).toBe(true);
  const geometryDispose = vi.spyOn(f.geometry, "dispose"),
    sourceMaterialDispose = vi.spyOn(f.material, "dispose");
  a.dispose();
  a.dispose();
  expect(f.release).toHaveBeenCalledTimes(1);
  expect(geometryDispose).not.toHaveBeenCalled();
  expect(sourceMaterialDispose).not.toHaveBeenCalled();
  expect(b.render("walk", 0.8)).toBe(true);
  expect(bones[1]?.position.x).toBeCloseTo(2.4, 6);
});

it("clamps one-shots, supports backwards seeks and restores the idle pose", async () => {
  const f = fixture(),
    actor = await createSilentBladeHound(f.owner.signal),
    bone = actor.root.getObjectByName("Body");
  actor.render("die", 2, false);
  expect(bone?.position.x).toBe(6);
  actor.render("die", 0.25, false);
  expect(bone?.position.x).toBeCloseTo(1.5, 6);
  actor.render("slash", 0.5, false);
  expect(bone?.position.x).toBe(2);
  actor.render("combat", 0);
  expect(bone?.position.x).toBe(0);
  expect(actor.duration("slash")).toBe(1);
  f.owner.abort();
  expect(actor.render("walk", 0.5)).toBe(false);
  expect(f.release).toHaveBeenCalledTimes(1);
});

it("releases a cancelled pending load once without creating a late rig", async () => {
  const f = fixture(),
    waiting = deferred<GLTF>();
  f.load.mockReturnValueOnce({ resource: waiting.promise, release: f.release });
  const loading = createSilentBladeHound(f.owner.signal);
  f.owner.abort();
  waiting.resolve(f.source);
  await expect(loading).rejects.toMatchObject({ name: "AbortError" });
  expect(f.release).toHaveBeenCalledTimes(1);
  expect(f.release).toHaveBeenCalledWith("cancelQueued");
  expect(f.bone.position.x).toBe(0);
});

it("rejects incomplete motion bundles and releases their source", async () => {
  const f = fixture();
  f.source.animations = f.source.animations.filter((clip) => clip.name !== "attack");
  await expect(createSilentBladeHound(f.owner.signal)).rejects.toThrow(
    "Tracking hound motion is unavailable",
  );
  expect(f.release).toHaveBeenCalledTimes(1);
});
