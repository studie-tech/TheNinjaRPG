import { afterEach, expect, it, vi } from "bun:test";
import {
  BoxGeometry,
  Group,
  LinearSRGBColorSpace,
  Mesh,
  MeshStandardMaterial,
  RepeatWrapping,
  SRGBColorSpace,
  Texture,
} from "three";
import { createHexGrid } from "@/libs/hexgrid";
import * as media from "@/libs/rendering/world3d/modelMedia";
import * as images from "@/libs/rendering/world3d/modelTextures";
import * as layout from "@/libs/rendering/world3d/structureLayout";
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
  ...(palette ? { palette: { ...reference, width: 64, height: 1 } } : {}),
});
const site = (palette = true) => ({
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
  vi.spyOn(layout, "worldStructureLayout").mockReturnValue([site()]);
  vi.spyOn(media, "acquireModelMedia").mockReturnValue({
    resource: fakeModel(source.scene),
    release: modelRelease,
  });
  vi.spyOn(images, "acquireModelTexture").mockReturnValue({
    resource: Promise.resolve(palette),
    release: imageRelease,
  });
  const result = await createWorldStructures(
    [],
    createHexGrid(40, 2, 2),
    new AbortController().signal,
  );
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
  vi.spyOn(layout, "worldStructureLayout").mockReturnValue([site(false)]);
  vi.spyOn(media, "acquireModelMedia").mockReturnValue({
    resource: fakeModel(source.scene),
    release: vi.fn(),
  });
  const acquireImage = vi.spyOn(images, "acquireModelTexture");
  const result = await createWorldStructures(
    [],
    createHexGrid(40, 2, 2),
    new AbortController().signal,
  );
  result.container.traverse((object) => {
    if (object instanceof Mesh) {
      const material = object.material as MeshStandardMaterial;
      expect(material).not.toBe(source.material);
      expect(material.map).toBe(source.material.map);
      expect(material.color.equals(source.material.color)).toBe(true);
      expect(object.geometry).toBe(source.geometry);
    }
  });
  expect(acquireImage).not.toHaveBeenCalled();
  result.dispose();
});

it("keeps the default building colours visible when its regional palette fails", async () => {
  const source = model();
  const modelRelease = vi.fn();
  const imageRelease = vi.fn();
  vi.spyOn(layout, "worldStructureLayout").mockReturnValue([site()]);
  vi.spyOn(media, "acquireModelMedia").mockReturnValue({
    resource: fakeModel(source.scene),
    release: modelRelease,
  });
  vi.spyOn(images, "acquireModelTexture").mockReturnValue({
    resource: Promise.reject(new Error("Regional palette unavailable")),
    release: imageRelease,
  });
  const result = await createWorldStructures(
    [],
    createHexGrid(40, 2, 2),
    new AbortController().signal,
  );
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
  vi.spyOn(layout, "worldStructureLayout").mockReturnValue([
    { ...sample, definition: { ...sample.definition, overlays: [reference] } },
  ]);
  vi.spyOn(media, "acquireModelMedia")
    .mockReturnValueOnce({ resource: fakeModel(source.scene), release: releases[0]! })
    .mockReturnValueOnce({ resource: fakeModel(detail.scene), release: releases[1]! });
  vi.spyOn(images, "acquireModelTexture").mockReturnValue({
    resource: Promise.resolve(new Texture<HTMLImageElement>()),
    release: vi.fn(),
  });
  const result = await createWorldStructures(
    [],
    createHexGrid(40, 2, 2),
    new AbortController().signal,
  );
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
  vi.spyOn(layout, "worldStructureLayout").mockReturnValue([
    { ...sample, definition: { ...sample.definition, overlays: [reference] } },
  ]);
  const release = vi.fn();
  vi.spyOn(media, "acquireModelMedia")
    .mockReturnValueOnce({ resource: fakeModel(model().scene), release: vi.fn() })
    .mockReturnValueOnce({
      resource: Promise.reject(new Error("Missing fitted detail")),
      release,
    });
  const result = await createWorldStructures(
    [],
    createHexGrid(40, 2, 2),
    new AbortController().signal,
  );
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
  vi.spyOn(layout, "worldStructureLayout").mockReturnValue([
    { ...sample, definition: { ...sample.definition, overlays: [reference] } },
  ]);
  vi.spyOn(media, "acquireModelMedia").mockReturnValue({
    resource: pendingModel.promise,
    release: modelRelease,
  });
  vi.spyOn(images, "acquireModelTexture").mockReturnValue({
    resource: pendingImage.promise,
    release: imageRelease,
  });
  const controller = new AbortController();
  const loading = createWorldStructures([], createHexGrid(40, 2, 2), controller.signal);
  controller.abort();
  pendingModel.resolve(await fakeModel(model().scene));
  pendingImage.resolve(new Texture<HTMLImageElement>());
  await expect(loading).rejects.toThrow();
  expect(modelRelease).toHaveBeenCalledTimes(2);
  expect(imageRelease).toHaveBeenCalledTimes(1);
});
