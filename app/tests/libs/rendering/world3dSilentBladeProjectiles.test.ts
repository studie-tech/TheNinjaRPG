import { afterEach, expect, it, vi } from "bun:test";
import {
  BufferAttribute,
  BufferGeometry,
  Float32BufferAttribute,
  Group,
  InstancedMesh,
  Matrix4,
  Mesh,
  MeshStandardMaterial,
  Vector3,
} from "three";
import type { GLTF } from "three/addons/loaders/GLTFLoader.js";
import * as media from "@/libs/rendering/world3d/modelMedia";
import * as profiles from "@/libs/rendering/world3d/modelProfile";
import { createSilentBladeProjectiles } from "@/libs/rendering/world3d/silentBladeProjectiles";
import { sbLevel } from "@/libs/silentBlade/level";
import {
  characterModelIndexValidator,
  characterModelProfileValidator,
} from "@/validators/characterModel";
import { characterMaterials } from "@/validators/characterSprites";
import { deferred } from "../../setup/deferred";

const cleanups: (() => void)[] = [];
afterEach(() => {
  for (const cleanup of cleanups.splice(0)) cleanup();
  vi.restoreAllMocks();
});
const level = () => sbLevel({ kind: "contract", region: "horizon", index: 0 });
const point = (x: number, y: number, above = 0, target = new Vector3()) =>
  target.set(x * 1.5, above, -y * 1.5);

const fixture = () => {
  const owner = new AbortController(),
    geometry = new BufferGeometry(),
    material = new MeshStandardMaterial({ vertexColors: true }),
    model = new Group();
  geometry.setAttribute(
    "position",
    new BufferAttribute(
      new Int16Array([-32767, 0, 0, 0, 32767, 0, 32767, 0, 0, 0, -32767, 0]),
      3,
      true,
    ),
  );
  geometry.setAttribute(
    "normal",
    new Float32BufferAttribute([0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1], 3),
  );
  geometry.setAttribute("color", new Float32BufferAttribute(Array(12).fill(0.1), 3));
  for (const [name, value] of Object.entries({
    _surface: 4,
    _body_region: 0,
    _dye_channel: characterMaterials.indexOf("metal") + 1,
    _dye_shade: 1,
  }))
    geometry.setAttribute(name, new Float32BufferAttribute(Array(4).fill(value), 1));
  geometry.setIndex([0, 1, 2, 0, 2, 3]);
  const part = new Mesh(geometry, material);
  part.name = "partstar01";
  part.position.set(8, 5, -12);
  part.rotation.set(1, 2, 3);
  model.add(part);
  const reference = {
    url: "https://uploadthing.b-cdn.net/f/test-weapon",
    sha256: "a".repeat(64),
    bytes: 10,
    category: "equipment",
  };
  const variant = {
    media: { ...reference, decodedBytes: 20 },
    parts: [{ node: "part.star.01", skinned: false }],
    attachments: [],
  };
  const definition = characterModelProfileValidator.parse({
    version: 1,
    format: "model",
    profile: "shuriken",
    metadata: {
      category: "equipment",
      replacementSlots: [],
      replacesBodyParts: [],
      defaultColor: "gray",
      defaultEyes: "blue",
      materialPalette: { silver: [0.4, 0.5, 0.6] },
    },
    identity: {},
    variants: { male: { main: [variant] }, female: { main: [variant] } },
  });
  const index = characterModelIndexValidator.parse({
    version: 1,
    format: "model",
    revision: "a".repeat(64),
    profiles: {
      shuriken: {
        name: "Throwing star",
        image: reference.url,
        hidden: false,
        manifest: reference,
      },
    },
  });
  const releaseProfile = vi.fn(),
    releaseSource = vi.fn();
  vi.spyOn(profiles, "readCharacterModelIndex").mockResolvedValue(index);
  vi.spyOn(profiles, "acquireCharacterModelProfile").mockReturnValue({
    resource: Promise.resolve(definition),
    release: releaseProfile,
  });
  const gltf = {
    scene: model,
    parser: {
      associations: new Map([[part, { nodes: 0 }]]),
      json: { nodes: [{ name: "part.star.01" }] },
    },
  } as unknown as GLTF;
  const load = vi
    .spyOn(media, "acquireModelMedia")
    .mockReturnValue({ resource: Promise.resolve(gltf), release: releaseSource });
  cleanups.push(() => {
    owner.abort();
    geometry.dispose();
    material.dispose();
  });
  return {
    owner,
    geometry,
    material,
    definition,
    index,
    load,
    gltf,
    releaseProfile,
    releaseSource,
  };
};

it("fits the rigid star independently of its held socket and dyes an owned geometry without a rig or image", async () => {
  const f = fixture(),
    before = f.geometry.getAttribute("position").array.slice(),
    weapons = await createSilentBladeProjectiles(level(), f.owner.signal);
  const mesh = weapons.container.children[0];
  if (!(mesh instanceof InstancedMesh)) throw Error("Missing projectile batch");
  const size = mesh.geometry.boundingBox?.getSize(new Vector3()),
    centre = mesh.geometry.boundingBox?.getCenter(new Vector3());
  expect(size?.x).toBeCloseTo(0.675, 6);
  expect(size?.z).toBeCloseTo(0.675, 6);
  expect(size?.y).toBeCloseTo(0, 6);
  expect(centre?.length()).toBeCloseTo(0, 6);
  expect(mesh.geometry.getAttribute("color").getX(0)).toBeCloseTo(0.4, 6);
  expect(f.geometry.getAttribute("position").array).toEqual(before);
  expect(f.geometry.getAttribute("color").getX(0)).toBeCloseTo(0.1, 6);
  expect(mesh.geometry).not.toBe(f.geometry);
  expect(mesh.material).not.toBe(f.material);
  expect(f.load).toHaveBeenCalledTimes(1);
  expect(mesh.count).toBe(0);
  weapons.dispose();
  weapons.dispose();
  expect(f.releaseProfile).toHaveBeenCalledTimes(1);
  expect(f.releaseSource).toHaveBeenCalledTimes(1);
});

it("reuses one batch, interpolates simulation positions and disables spin under reduced motion", async () => {
  const f = fixture(),
    weapons = await createSilentBladeProjectiles(level(), f.owner.signal),
    mesh = weapons.container.children[0];
  if (!(mesh instanceof InstancedMesh)) throw Error("Missing projectile batch");
  const geometry = mesh.geometry,
    material = mesh.material,
    matrices = mesh.instanceMatrix.array;
  const values = [
      { id: 1, x: 2, y: 3, vx: 0.4, vy: -0.2, until: 20 },
      { id: 2, x: -1, y: 0, vx: 0, vy: 0.5, until: 20 },
    ],
    matrix = new Matrix4();
  weapons.update(values, 0.5, 45, false, point);
  mesh.getMatrixAt(0, matrix);
  expect(new Vector3().setFromMatrixPosition(matrix).toArray()).toEqual([
    expect.closeTo(3.3, 6),
    1,
    expect.closeTo(-4.35, 6),
  ]);
  expect(matrix.elements[0]).toBeCloseTo(Math.cos(1), 6);
  expect(mesh.count).toBe(2);
  weapons.update(values, 0.5, 145, true, point);
  mesh.getMatrixAt(0, matrix);
  expect(matrix.elements[0]).toBeCloseTo(1, 6);
  for (let i = 0; i < 100; i++) weapons.update(values, 0.5, 1000 + i, false, point);
  expect(mesh.geometry).toBe(geometry);
  expect(mesh.material).toBe(material);
  expect(mesh.instanceMatrix.array).toBe(matrices);
  weapons.update([], 0, 2000, false, point);
  expect(mesh.visible).toBe(false);
  expect(mesh.count).toBe(0);
  expect(() =>
    weapons.update(
      Array(mesh.instanceMatrix.count + 1).fill(values[0]),
      0,
      0,
      false,
      point,
    ),
  ).toThrow("live-throw limit");
});

it("releases pending media on cancellation without constructing a late projectile batch", async () => {
  const f = fixture(),
    pending = deferred<GLTF>(),
    started = deferred();
  f.load.mockImplementation(() => {
    started.resolve();
    return { resource: pending.promise, release: f.releaseSource };
  });
  const loading = createSilentBladeProjectiles(level(), f.owner.signal);
  await started.promise;
  expect(f.load).toHaveBeenCalledTimes(1);
  f.owner.abort();
  expect(f.releaseProfile).toHaveBeenCalledWith(f.owner.signal);
  expect(f.releaseSource).toHaveBeenCalledWith(f.owner.signal);
  pending.resolve(f.gltf);
  await expect(loading).rejects.toMatchObject({ name: "AbortError" });
  expect(f.releaseSource).toHaveBeenCalledTimes(1);
  expect(f.releaseProfile).toHaveBeenCalledTimes(1);
});

it("rejects skinned throwing profiles before acquiring geometry", async () => {
  const f = fixture(),
    part = f.definition.variants.male.main[0]?.parts[0];
  if (!part) throw Error("Missing fixture part");
  part.skinned = true;
  await expect(createSilentBladeProjectiles(level(), f.owner.signal)).rejects.toThrow(
    "rigid part",
  );
  expect(f.load).not.toHaveBeenCalled();
  expect(f.releaseProfile).toHaveBeenCalledTimes(1);
});
