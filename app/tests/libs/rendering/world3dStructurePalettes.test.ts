import { afterEach, expect, it, vi } from "bun:test";
import {
  BatchedMesh,
  Box3,
  BoxGeometry,
  Group,
  LinearSRGBColorSpace,
  Matrix4,
  Mesh,
  MeshStandardMaterial,
  PlaneGeometry,
  Raycaster,
  RepeatWrapping,
  SRGBColorSpace,
  Texture,
  Vector3,
} from "three";
import { createFoundationShade } from "@/libs/rendering/world3d/foundationShade";
import * as media from "@/libs/rendering/world3d/modelMedia";
import * as images from "@/libs/rendering/world3d/modelTextures";
import { createWorldStructures } from "@/libs/rendering/world3d/structures";
import { createWindowGeometry } from "@/libs/rendering/world3d/structureWindows";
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

const modelWithDistantScene = (source: ReturnType<typeof model>) => {
  const far = source.scene.clone();
  far.name = "Distant";
  const simplified = source.geometry.clone();
  simplified.setAttribute("position", source.geometry.getAttribute("position"));
  simplified.setIndex([0, 1, 2]);
  const walls = far.children[0];
  if (!(walls instanceof Mesh)) throw new Error("Missing test wall");
  walls.geometry = simplified;
  const resource = Promise.resolve({
    scene: source.scene,
    scenes: [source.scene, far],
  }) as ReturnType<typeof media.acquireModelMedia>["resource"];
  return { resource, simplified };
};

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

it("tests a swept stride against nearby foundations after a sector moves", async () => {
  const source = model();
  vi.spyOn(media, "acquireModelMedia").mockReturnValue({
    resource: fakeModel(source.scene),
    release: vi.fn(),
  });
  const result = await createWorldStructures(
    [
      { ...site(false), yaw: Math.PI / 2 },
      { ...site(false), point: { x: 28, y: 3, z: 24 }, structureIds: ["market"] },
    ],
    new AbortController().signal,
  );
  const market = result.container.children.find(
    (o) => o.userData.structureId === "market",
  )!;
  const probe = vi.spyOn(market, "worldToLocal");
  const sector = new Group();
  sector.add(result.container);
  const a = { x: 11, z: 4 };
  const b = { x: 15, z: 4 };
  expect(result.blocksStep(a, b)).toBeFalse();
  sector.position.x = 12;
  // Neither endpoint is in the rotated building, but the edge crosses both walls.
  expect(result.blocksStep(a, b)).toBeTrue();
  expect(result.standingOffset({ x: 13.4, z: 4 }).x).toBeCloseTo(0.45);
  expect(result.roofHeight({ x: 13, z: 4 })).toBeGreaterThan(3);
  expect(probe).not.toHaveBeenCalled();
  sector.position.x = 30;
  expect(result.blocksStep(a, b)).toBeFalse();
  expect(result.roofHeight({ x: 13, z: 4 })).toBeUndefined();
  result.dispose();
});

it("projects the recessed panel and enters only from the rotated front step", async () => {
  const source = model();
  source.geometry.scale(4, 4, 1);
  vi.spyOn(media, "acquireModelMedia").mockReturnValue({
    resource: fakeModel(source.scene),
    release: vi.fn(),
  });
  const building = site(false);
  building.definition.entrance.x = 1;
  const result = await createWorldStructures(
    [{ ...building, yaw: Math.PI / 2 }],
    new AbortController().signal,
  );
  const door = result.doorFor("academy", new Vector3())!;
  expect(door.x).toBeCloseTo(1.5);
  expect(door.z).toBeCloseTo(4);
  expect(result.doorAt({ x: 2, z: 4 }, { x: 1.75, z: 4 })).toBe("academy");
  expect(result.doorAt({ x: 2, z: 4.8 }, { x: 1.75, z: 4.8 })).toBeUndefined();
  expect(result.doorAt({ x: 2, z: 4 }, { x: 1.8, z: 4.6 })).toBeUndefined();
  expect(result.doorAt({ x: 0, z: 4 }, { x: 0.3, z: 4 })).toBeUndefined();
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
  expect(modelRelease.mock.calls).toEqual([[controller.signal], [controller.signal]]);
  expect(imageRelease.mock.calls).toEqual([[controller.signal]]);
});

it("switches only the distant index set and keeps full foundations across zoom", async () => {
  const source = model();
  const { resource, simplified } = modelWithDistantScene(source);
  vi.spyOn(media, "acquireModelMedia").mockReturnValue({ resource, release: vi.fn() });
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

it("fits one grid across a split pane and leaves the thin edges of the glass clear", () => {
  const panel = new PlaneGeometry(0.5, 0.4, 2).rotateY(Math.PI / 2);
  const transform = new Matrix4().makeScale(2, 2, 2);
  const glass = createWindowGeometry(panel, transform);
  const uv = glass.getAttribute("windowGrid");
  expect(panel.hasAttribute("windowGrid")).toBeFalse();
  expect(panel.hasAttribute("roomTone")).toBeFalse();
  const tone = glass.getAttribute("roomTone");
  expect(tone.array.byteLength).toBe(uv.count);
  expect(new Set(tone.array).size).toBe(1);
  const adjacent = createWindowGeometry(
    panel,
    transform.clone().setPosition(0, 0, 1.5),
  );
  expect(adjacent.getAttribute("roomTone").getX(0)).not.toBe(tone.getX(0));
  adjacent.dispose();
  expect(uv.getX(1)).toBeCloseTo(0.5, 2);
  expect(Math.abs(uv.getX(2) - uv.getX(0))).toBeCloseTo(1);
  expect(Math.abs(uv.getY(3) - uv.getY(0))).toBeCloseTo(1);
  expect(uv.getZ(0)).toBeCloseTo(4 * 0.035, 2);
  expect(uv.getW(0)).toBeCloseTo((2 * 0.045) / 0.8, 2);
  const edge = createWindowGeometry(panel.scale(1, 1, 0.04), transform);
  expect(
    edge.getAttribute("windowGrid").array.every((value) => value === 0),
  ).toBeTrue();
  edge.dispose();
  glass.dispose();
  panel.dispose();
});

it("switches each window grid with its timber detail and shares the fitted glass across sites", async () => {
  const source = model();
  const material = new MeshStandardMaterial({ map: source.texture });
  material.name = "warm-window-glass";
  const glass = new BoxGeometry(0.82, 0.76, 0.04);
  const pane = new Mesh(glass, material);
  pane.position.set(0, 1.5, 0.5);
  source.scene.add(pane);
  const { resource, simplified } = modelWithDistantScene(source);
  vi.spyOn(media, "acquireModelMedia").mockReturnValue({ resource, release: vi.fn() });
  const sites = [
    site(false),
    { ...site(false), point: { x: 22, y: 3, z: 4 }, yaw: Math.PI / 2 },
  ];
  const origin = new Vector3(80, 0, -80);
  const shade = createFoundationShade(sites, origin);
  if (!shade) throw new Error("Missing foundation light map");
  const result = await createWorldStructures(
    sites,
    new AbortController().signal,
    undefined,
    shade,
  );
  try {
    result.container.updateMatrixWorld(true);
    const panes: Mesh[] = [];
    const toggle: { value: boolean }[] = [];
    const patterns: unknown[] = [];
    result.container.traverse((part) => {
      if (!(part instanceof Mesh) || part.material.name !== material.name) return;
      const paint = part.material as MeshStandardMaterial;
      const shader = {
        uniforms: {} as Record<string, { value: boolean }>,
        vertexShader: "#include <project_vertex>",
        fragmentShader: "#include <lights_physical_fragment>",
      };
      paint.onBeforeCompile(
        shader as Parameters<typeof paint.onBeforeCompile>[0],
        {} as Parameters<typeof paint.onBeforeCompile>[1],
      );
      patterns.push(shader.uniforms.latticePattern?.value);
      if (part instanceof BatchedMesh) return;
      panes.push(part);
      const flag = shader.uniforms.distantWindows;
      if (!flag) throw new Error("Missing window detail uniform");
      toggle.push(flag);
    });
    const district = result.container.getObjectByName("distant-panes");
    if (!(district instanceof BatchedMesh)) throw new Error("Missing district panes");
    expect(district.visible).toBeFalse();
    expect(patterns).toHaveLength(3);
    expect(typeof patterns[0]).toBe("number");
    expect(new Set(patterns).size).toBe(1);
    expect(panes).toHaveLength(2);
    for (const [index, pane] of panes.entries()) {
      const transform = new Matrix4();
      district.getMatrixAt(index, transform);
      transform.elements.forEach((value, i) =>
        expect(value).toBeCloseTo(pane.matrixWorld.elements[i] ?? Infinity, 4),
      );
    }
    const fitted = panes[0]?.geometry;
    expect(fitted).toBe(panes[1]?.geometry);
    expect(fitted?.index?.count).toBe(glass.index?.count);
    expect(glass.hasAttribute("windowGrid")).toBeFalse();
    expect(toggle.map((t) => t.value)).toEqual([false, false]);
    const { data, width, height } = shade.texture.image;
    if (!data) throw new Error("Missing foundation pixels");
    const energy = (x: number, z: number) => {
      const i = Math.floor((x - shade.bounds.x) * shade.bounds.z * width);
      const j = Math.floor((z - shade.bounds.y) * shade.bounds.w * height);
      return data[(j * width + i) * 2 + 1];
    };
    expect(shade.origin).toBe(origin);
    expect(energy(2, 3.7)).toBeGreaterThan(180);
    expect(energy(21.7, 4)).toBeGreaterThan(170);
    expect(energy(12, 4)).toBe(0);
    expect(shade.light.value).toBe(0);
    result.updateDetail((p) => (p.x < 12 ? 10 : 200), 1);
    expect(shade.light.value).toBe(1);
    expect(district.visible).toBeTrue();
    expect(district.getVisibleAt(0)).toBeTrue();
    expect(district.getVisibleAt(1)).toBeFalse();
    expect(panes.map((p) => p.visible)).toEqual([false, true]);
    expect(toggle.map((t) => t.value)).toEqual([true, false]);
    const rise = new Box3().setFromObject(result.container).getSize(new Vector3()).y;
    result.updateDetail(() => 225 / rise);
    expect(shade.light.value).toBe(0);
    expect(toggle.map((t) => t.value)).toEqual([true, false]);
    result.updateDetail((p) => (p.x < 12 ? 10 : 200));
    result.updateDetail(() => 100 / rise, 1, undefined, true);
    expect(panes.map((p) => p.visible)).toEqual([false, false]);
    result.updateDetail(() => 165 / rise);
    expect(panes.map((p) => p.visible)).toEqual([false, true]);
    result.updateDetail(() => 165 / rise, 1, undefined, true);
    expect(panes.map((p) => p.visible)).toEqual([false, false]);
    result.updateDetail(() => 275 / rise);
    expect(district.visible).toBeFalse();
    expect(panes.every((p) => p.visible)).toBeTrue();
    expect(toggle.map((t) => t.value)).toEqual([false, false]);
  } finally {
    result.dispose();
    shade.texture.dispose();
    glass.dispose();
    material.dispose();
    simplified.dispose();
    source.geometry.dispose();
    source.texture.dispose();
    source.material.dispose();
  }
});

it("constrains the camera at a rotated facade without losing picking or roof contact", async () => {
  const source = model();
  // A higher ridge behind the eave must not block a jump onto the near side.
  source.scene.children[1]!.scale.set(0.25, 1, 0.25);
  source.scene.children[1]!.position.set(0, 1, -0.2);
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
  const eye = new Vector3(10, 3, 4);
  const fraction = result.cameraLimit(target, eye);
  expect(fraction).toBeGreaterThan(0);
  expect(fraction).toBeLessThan(1);
  expect(target.clone().lerp(eye, fraction).x).toBeGreaterThan(13.5);
  expect(result.cameraLimit(target, new Vector3(20, 3, 4))).toBe(1);
  expect(result.cameraLimit(target, new Vector3(15, 3, 0))).toBe(1);
  expect(result.doorFor("academy", new Vector3(), eye)).toBeNull();
  expect(result.doorFor("academy", new Vector3(), target)).not.toBeNull();
  for (const pixels of [100, 10, 500]) {
    result.updateDetail(() => pixels, 0, eye);
    expect(picks().length).toBeGreaterThan(0);
    expect(result.cameraLimit(target, eye)).toBe(fraction);
    expect(result.roofHeight({ x: 13, z: 4 })).toBeGreaterThan(3);
    expect(result.blocksStep({ x: 11, z: 4 }, { x: 15, z: 4 })).toBeTrue();
    expect(result.blocksStep({ x: 11, z: 4 }, { x: 15, z: 4 }, 10)).toBeFalse();
    const from = { x: 14, z: 4 },
      lip = { x: 13.75, z: 4 };
    const eave = result.roofHeight({ x: 13.45, z: 4 })!;
    expect(result.roofHeight(lip)).toBeCloseTo(eave);
    expect(result.blocksStep(from, lip)).toBeTrue();
    expect(result.blocksStep(from, lip, eave - 1)).toBeTrue();
    expect(result.blocksStep(from, lip, eave)).toBeFalse();
    expect(result.blocksStep(lip, { x: 12.8, z: 4 }, eave)).toBeTrue();
  }
  result.dispose();
  source.geometry.dispose();
  source.material.dispose();
  source.texture.dispose();
});

it("batches every fitted snow triangle at street and reflection distances", async () => {
  const source = model(),
    detail = model();
  const { resource, simplified } = modelWithDistantScene(source);
  detail.material.name = "settled-snow";
  detail.material.map = null;
  detail.scene.position.y = 2;
  const sample = site(false);
  const overlay = { ...reference, url: `${reference.url}-snow` };
  vi.spyOn(media, "acquireModelMedia").mockImplementation((asset) => ({
    resource: asset.url === overlay.url ? fakeModel(detail.scene) : resource,
    release: vi.fn(),
  }));
  const result = await createWorldStructures(
    [{ ...sample, definition: { ...sample.definition, overlays: [overlay] } }],
    new AbortController().signal,
  );
  try {
    const batch = result.container.getObjectByName("roof-snow");
    if (!(batch instanceof BatchedMesh)) throw new Error("Missing snow batch");
    const instance = result.container.children[0]!;
    const wall = instance.children[0]!.children[0] as Mesh;
    const parts = instance.children[1]!.children as Mesh[];
    const height = new Box3().setFromObject(instance).getSize(new Vector3()).y;
    const eye = new Vector3(2, sample.point.y + 1, 6);
    expect(batch.instanceCount).toBe(parts.length);
    expect(batch.geometry.index?.count).toBe(detail.geometry.index?.count);
    // At 250 px a distant facade returns directly to the street detail band.
    for (const [pixels, mirror, geometry] of [
      [250, false, source.geometry],
      [80, false, simplified],
      [250, false, source.geometry],
      [80, true, simplified],
      [250, false, source.geometry],
    ] as const) {
      result.updateDetail(() => pixels / height, 1, eye, mirror);
      expect(wall.geometry).toBe(geometry);
      expect(batch.visible).toBeTrue();
      for (const [i, part] of parts.entries()) {
        const matrix = new Matrix4();
        batch.getMatrixAt(i, matrix);
        expect([...matrix.elements]).toEqual(
          part.matrixWorld.elements.map(Math.fround),
        );
        expect(batch.getVisibleAt(i)).toBeTrue();
        expect(part.visible).toBeFalse();
      }
    }
  } finally {
    result.dispose();
    simplified.dispose();
  }
});

it("supports each Horizon terrace and turret independently of roofs on the street below", async () => {
  const source = model();
  vi.spyOn(media, "acquireModelMedia").mockReturnValue({
    resource: fakeModel(source.scene),
    release: vi.fn(),
  });
  const result = await createWorldStructures(
    [{ ...site(false), point: { x: 17.4, y: 1, z: -60 } }],
    new AbortController().signal,
    undefined,
    undefined,
    301,
  );
  result.container.position.set(100, 2, 10);
  result.container.updateMatrixWorld(true);
  for (const pixels of [100, 5, 40]) {
    result.updateDetail(() => pixels);
    for (const [x, y, z, r] of [
      [15, 21, -61, 4.6],
      [59, 24, -65, 5.8],
      [34, 27, -84, 3.6],
      [67, 21, -48, 2.6],
    ] as const) {
      const centre = { x: 100 + x, z: z + 10 };
      const deck = { ...centre, x: centre.x + r * 0.53 };
      const lawn = { ...centre, x: centre.x + r * 0.73 };
      const edge = { ...centre, x: centre.x + r * 1.3 };
      const tower = result.roofHeight(centre)!;
      const target = new Vector3(deck.x, y + 3, deck.z);
      const eye = new Vector3(centre.x - r, y + 4, centre.z);
      expect(result.cameraLimit(target, eye)).toBeLessThan(1);
      expect(result.cameraLimit(target.setY(16), eye.setY(16))).toBe(1);
      expect(tower).toBeGreaterThan(y + 6);
      expect(result.roofHeight(deck)).toBeCloseTo(y + 2.23);
      expect(result.roofHeight(lawn)).toBeCloseTo(y + 2, 0);
      expect(result.roofHeight(edge)).toBeUndefined();
      expect(result.blocksStep(lawn, deck, y + 2)).toBeFalse();
      expect(result.blocksStep(deck, centre, y + 2.23)).toBeTrue();
      expect(result.blocksStep(deck, centre, tower)).toBeFalse();
      expect(result.blocksStep(deck, centre, 15)).toBeFalse();
    }
    const below = { x: 117.4, z: -51 };
    const lowerRoof = result.roofHeight(below, 16)!;
    expect(lowerRoof).toBeGreaterThan(3);
    expect(lowerRoof).toBeLessThan(16);
    expect(result.roofHeight(below, lowerRoof + 0.55)).toBe(lowerRoof);
    expect(result.roofHeight(below)).toBeCloseTo(23.23);
  }
  result.dispose();
  source.geometry.dispose();
  source.material.dispose();
  source.texture.dispose();
});
