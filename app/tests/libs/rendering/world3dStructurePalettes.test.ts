import { afterEach, expect, it, vi } from "bun:test";
import {
  BoxGeometry,
  Group,
  LinearSRGBColorSpace,
  Mesh,
  MeshStandardMaterial,
  Raycaster,
  RepeatWrapping,
  SRGBColorSpace,
  Texture,
  Vector3,
} from "three";
import { WORLD_MODEL_SHADOW_LAYER } from "@/libs/rendering/world3d/modelInstances";
import * as media from "@/libs/rendering/world3d/modelMedia";
import * as images from "@/libs/rendering/world3d/modelTextures";
import { createWorldStructures } from "@/libs/rendering/world3d/structures";
import { deferred } from "../../setup/deferred";

const reference = {
  url: "https://uploadthing.b-cdn.net/f/test-building",
  sha256: "a".repeat(64),
  bytes: 10,
  decodedBytes: 20,
};
const definition = (palette = true) => ({
  route: "/academy",
  sourceImage: "https://uploadthing.b-cdn.net/f/test-art",
  model: reference,
  entrance: { x: 0, y: 0, z: 1 },
  footprint: { x: 0, z: 0, width: 1, depth: 1 },
  ...(palette ? { palette: { ...reference, width: 64, height: 1 } } : {}),
});
const site = (palette = true) => ({
  yaw: 0,
  point: { x: 2, y: 3, z: 4 },
  structureIds: ["academy"],
  definition: definition(palette),
});
const model = () => {
  const scene = new Group();
  const texture = new Texture<HTMLImageElement>();
  texture.colorSpace = SRGBColorSpace;
  texture.wrapS = RepeatWrapping;
  texture.flipY = false;
  const material = new MeshStandardMaterial({ map: texture });
  const geometry = new BoxGeometry();
  scene.add(new Mesh(geometry, material), new Mesh(geometry, material));
  return { scene, texture, material, geometry };
};
const fakeModel = (scene: Group) =>
  Promise.resolve({ scene }) as ReturnType<typeof media.acquireModelMedia>["resource"];

afterEach(() => vi.restoreAllMocks());

it("keeps regional palette clones local while sharing source geometry and verified image pixels", async () => {
  const source = model();
  const palette = new Texture<HTMLImageElement>();
  const modelRelease = vi.fn();
  const imageRelease = vi.fn();
  const sites = [site()];
  vi.spyOn(media, "acquireModelMedia").mockReturnValue({
    resource: fakeModel(source.scene),
    release: modelRelease,
  });
  vi.spyOn(images, "acquireModelTexture").mockReturnValue({
    resource: Promise.resolve(palette),
    release: imageRelease,
  });
  const result = await createWorldStructures(sites, new AbortController().signal);
  const meshes: Mesh[] = [];
  result.container.traverse((object) => {
    if (object instanceof Mesh) meshes.push(object);
  });
  expect(result.missingAssets).toBe(0);
  expect(meshes).toHaveLength(2);
  const material = meshes[0]!.material as MeshStandardMaterial;
  expect(meshes[1]!.material).toBe(material);
  expect(material).not.toBe(source.material);
  expect(meshes[0]!.geometry).toBe(source.geometry);
  expect(material.map).not.toBe(source.texture);
  expect(material.map!.source).toBe(palette.source);
  expect(material.map!.colorSpace).toBe(LinearSRGBColorSpace);
  expect(material.map!.wrapS).toBe(RepeatWrapping);
  expect(material.map!.flipY).toBe(false);
  expect(source.texture.colorSpace).toBe(SRGBColorSpace);
  const ownDisposal = vi.fn();
  const sharedDisposal = vi.fn();
  material.addEventListener("dispose", ownDisposal);
  material.map!.addEventListener("dispose", ownDisposal);
  source.geometry.addEventListener("dispose", sharedDisposal);
  source.material.addEventListener("dispose", sharedDisposal);
  source.texture.addEventListener("dispose", sharedDisposal);
  palette.addEventListener("dispose", sharedDisposal);
  result.dispose();
  result.dispose();
  expect(ownDisposal).toHaveBeenCalledTimes(2);
  expect(sharedDisposal).not.toHaveBeenCalled();
  expect(modelRelease).toHaveBeenCalledTimes(1);
  expect(imageRelease).toHaveBeenCalledTimes(1);
});

it("keeps leased source pixels while owning the building's lighting materials", async () => {
  const source = model();
  const sites = [{ ...site(false), yaw: Math.PI / 2 }];
  vi.spyOn(media, "acquireModelMedia").mockReturnValue({
    resource: fakeModel(source.scene),
    release: vi.fn(),
  });
  const acquireImage = vi.spyOn(images, "acquireModelTexture");
  const result = await createWorldStructures(sites, new AbortController().signal);
  result.container.traverse((object) => {
    if (object instanceof Mesh) {
      const material = object.material as MeshStandardMaterial;
      expect(material).not.toBe(source.material);
      expect(material.map).toBe(source.material.map);
      expect(material.color.equals(source.material.color)).toBe(true);
      expect(object.geometry).toBe(source.geometry);
    }
  });
  // The door is at (2,4). The building extends west from it after a quarter turn.
  expect(result.standingOffset({ x: 1.4, z: 4 }).x).toBeCloseTo(0.45);
  expect(result.standingOffset({ x: 2, z: 4 })).toEqual({ x: 0, z: 0 });
  expect(result.blocksStep({ x: 2, z: 4 }, { x: 1.75, z: 4 })).toBeTrue();
  expect(result.blocksStep({ x: 1.4, z: 4 }, { x: 1.65, z: 4 })).toBeFalse();
  expect(acquireImage).not.toHaveBeenCalled();
  result.dispose();
});

it("keeps the default building colours visible when its regional palette fails", async () => {
  const source = model();
  const modelRelease = vi.fn();
  const imageRelease = vi.fn();
  const sites = [site()];
  vi.spyOn(media, "acquireModelMedia").mockReturnValue({
    resource: fakeModel(source.scene),
    release: modelRelease,
  });
  vi.spyOn(images, "acquireModelTexture").mockReturnValue({
    resource: Promise.reject(new Error("Regional palette unavailable")),
    release: imageRelease,
  });
  const result = await createWorldStructures(sites, new AbortController().signal);
  expect(result.missingAssets).toBe(1);
  expect(result.container.children).toHaveLength(1);
  const material = (result.container.children[0]!.children[0]!.children[0] as Mesh)
    .material as MeshStandardMaterial;
  expect(material.map).not.toBe(source.texture);
  expect(material.map!.source).toBe(source.texture.source);
  expect(material.map!.colorSpace).toBe(LinearSRGBColorSpace);
  expect(source.texture.colorSpace).toBe(SRGBColorSpace);
  const ownDisposal = vi.fn();
  material.addEventListener("dispose", ownDisposal);
  material.map!.addEventListener("dispose", ownDisposal);
  result.dispose();
  result.dispose();
  expect(ownDisposal).toHaveBeenCalledTimes(2);
  expect(modelRelease).toHaveBeenCalledTimes(1);
  expect(imageRelease).toHaveBeenCalledTimes(1);
});

it("keeps fitted details aligned with the building without applying its cloth palette", async () => {
  const source = model();
  const detail = model();
  detail.material.map = null;
  detail.scene.position.set(0, 2, 0);
  const releases = [vi.fn(), vi.fn()];
  const sample = site();
  const sites = [
    { ...sample, definition: { ...sample.definition, overlays: [reference] } },
  ];
  vi.spyOn(media, "acquireModelMedia")
    .mockReturnValueOnce({ resource: fakeModel(source.scene), release: releases[0]! })
    .mockReturnValueOnce({ resource: fakeModel(detail.scene), release: releases[1]! });
  vi.spyOn(images, "acquireModelTexture").mockReturnValue({
    resource: Promise.resolve(new Texture<HTMLImageElement>()),
    release: vi.fn(),
  });
  const result = await createWorldStructures(sites, new AbortController().signal);
  const building = result.container.children[0]!;
  expect(result.missingAssets).toBe(0);
  expect(building.children).toHaveLength(2);
  expect(building.position.toArray()).toEqual([2, 3, 3]);
  const decoration = building.children[1]!;
  expect(decoration.position.toArray()).toEqual([0, 2, 0]);
  for (const mesh of decoration.children as Mesh[]) {
    const material = mesh.material as MeshStandardMaterial;
    expect(material).not.toBe(detail.material);
    expect(material.map).toBeNull();
    expect(material.color.equals(detail.material.color)).toBe(true);
    expect(mesh.geometry).toBe(detail.geometry);
    expect(mesh.castShadow).toBe(true);
    expect(mesh.receiveShadow).toBe(true);
  }
  const sharedDisposal = vi.fn();
  detail.material.addEventListener("dispose", sharedDisposal);
  result.dispose();
  result.dispose();
  expect(sharedDisposal).not.toHaveBeenCalled();
  for (const release of releases) expect(release).toHaveBeenCalledTimes(1);
});

it("retains an available building when its optional detail is unavailable", async () => {
  const sample = site(false);
  const sites = [
    { ...sample, definition: { ...sample.definition, overlays: [reference] } },
  ];
  const release = vi.fn();
  vi.spyOn(media, "acquireModelMedia")
    .mockReturnValueOnce({ resource: fakeModel(model().scene), release: vi.fn() })
    .mockReturnValueOnce({
      resource: Promise.reject(new Error("Missing fitted detail")),
      release,
    });
  const result = await createWorldStructures(sites, new AbortController().signal);
  expect(result.missingAssets).toBe(1);
  expect(result.container.children[0]!.children).toHaveLength(1);
  result.dispose();
  expect(release).toHaveBeenCalledTimes(1);
});

it("releases pending palette and model leases once when the sector is cancelled", async () => {
  const pendingModel =
    deferred<Awaited<ReturnType<typeof media.acquireModelMedia>["resource"]>>();
  const pendingImage = deferred<Texture<HTMLImageElement>>();
  const modelRelease = vi.fn();
  const imageRelease = vi.fn();
  const sample = site();
  const sites = [
    { ...sample, definition: { ...sample.definition, overlays: [reference] } },
  ];
  vi.spyOn(media, "acquireModelMedia").mockReturnValue({
    resource: pendingModel.promise,
    release: modelRelease,
  });
  vi.spyOn(images, "acquireModelTexture").mockReturnValue({
    resource: pendingImage.promise,
    release: imageRelease,
  });
  const controller = new AbortController();
  const loading = createWorldStructures(sites, controller.signal);
  controller.abort();
  pendingModel.resolve(await fakeModel(model().scene));
  pendingImage.resolve(new Texture<HTMLImageElement>());
  await expect(loading).rejects.toThrow();
  expect(modelRelease).toHaveBeenCalledTimes(2);
  expect(imageRelease).toHaveBeenCalledTimes(1);
});

it("switches only the distant index set and keeps full foundations across zoom", async () => {
  const source = model();
  const far = new Group();
  far.name = "Distant";
  const simplified = source.geometry.clone();
  simplified.setAttribute("position", source.geometry.getAttribute("position"));
  simplified.setIndex([0, 1, 2]);
  far.add(
    new Mesh(simplified, source.material),
    new Mesh(source.geometry, source.material),
  );
  vi.spyOn(media, "acquireModelMedia").mockReturnValue({
    resource: Promise.resolve({
      scene: source.scene,
      scenes: [source.scene, far],
    }) as ReturnType<typeof media.acquireModelMedia>["resource"],
    release: vi.fn(),
  });
  const result = await createWorldStructures(
    [site(false)],
    new AbortController().signal,
  );
  try {
    result.container.position.x = 30;
    result.container.updateMatrixWorld(true);
    const parts: Mesh[] = [];
    result.container.traverse((node) => {
      if (node instanceof Mesh) parts.push(node);
    });
    expect(parts).toHaveLength(2);
    const material = parts[0]?.material;
    const footprint = result.standingOffset({ x: 32, z: 3 });
    result.updateDetail((centre) => {
      expect(centre.x).toBeCloseTo(32);
      return 10;
    });
    expect(parts[0]?.geometry).toBe(simplified);
    expect(parts[1]?.geometry).toBe(source.geometry);
    expect(result.standingOffset({ x: 32, z: 3 })).toEqual(footprint);
    result.updateDetail(() => 165);
    expect(parts[0]?.geometry).toBe(simplified);
    result.updateDetail(() => 200);
    expect(parts[0]?.geometry).toBe(source.geometry);
    result.updateDetail(() => 165);
    expect(parts[0]?.geometry).toBe(source.geometry);
    expect(parts[0]?.material).toBe(material);
  } finally {
    result.dispose();
    simplified.dispose();
    source.geometry.dispose();
    source.texture.dispose();
    source.material.dispose();
  }
});

it("cuts away a rotated roof and all fitted parts at any zoom, preserving shadows and collision", async () => {
  const source = model();
  vi.spyOn(media, "acquireModelMedia").mockReturnValue({
    resource: fakeModel(source.scene),
    release: vi.fn(),
  });
  const result = await createWorldStructures(
    [{ ...site(false), yaw: Math.PI / 2 }],
    new AbortController().signal,
  );
  result.container.position.x = 12;
  result.container.updateMatrixWorld(true);
  const target = new Vector3(15, 3, 4);
  const ray = new Raycaster(new Vector3(10, 3, 4), new Vector3(1, 0, 0));
  const picks = () => ray.intersectObject(result.container, true);
  expect(picks().length).toBeGreaterThan(0);
  for (const x of [13, 10, -10]) {
    result.updateDetail(() => 100, 0, new Vector3(x, 3, 4), target);
    expect(picks()).toHaveLength(0);
    result.container.traverse((part) => {
      if (part instanceof Mesh)
        expect(part.layers.isEnabled(WORLD_MODEL_SHADOW_LAYER)).toBeTrue();
    });
    expect(result.blocksStep({ x: 14, z: 4 }, { x: 13.75, z: 4 })).toBeTrue();
  }
  result.updateDetail(() => 100, 0, new Vector3(20, 3, 4), target);
  expect(picks().length).toBeGreaterThan(0);
  result.updateDetail(() => 100, 0, ray.ray.origin, target);
  result.updateDetail(() => 100);
  expect(picks().length).toBeGreaterThan(0);
  result.dispose();
  source.geometry.dispose();
  source.material.dispose();
  source.texture.dispose();
});
