import { afterEach, expect, it, vi } from "bun:test";
import {
  BoxGeometry,
  DirectionalLight,
  Group,
  HemisphereLight,
  InstancedMesh,
  Mesh,
  MeshStandardMaterial,
  OrthographicCamera,
  Vector3,
} from "three";
import type { GLTF } from "three/addons/loaders/GLTFLoader.js";
import type { HomeFurniture } from "@/libs/home";
import { getHomeOverviewCamera, moveHomeCamera } from "@/libs/homeProperty";
import { createHomeScene, type NativeHomeState } from "@/libs/rendering/world3d/home";
import type { NativeHomeFurniture } from "@/libs/rendering/world3d/homeFurniture";
import {
  createHomeFurnitureModels,
  nativeHomeFurniture,
} from "@/libs/rendering/world3d/homeFurniture";
import * as gardens from "@/libs/rendering/world3d/homeGarden";
import { homeModels } from "@/libs/rendering/world3d/homeModels";
import * as media from "@/libs/rendering/world3d/modelMedia";
import * as scenes from "@/libs/rendering/world3d/scene";
import { DEFAULT_VISUAL_EFFECTS, worldDetails } from "@/libs/visualEffects";
import { deferred } from "../../setup/deferred";

const definition: NativeHomeFurniture = {
  media: {
    url: "https://uploadthing.b-cdn.net/f/test-home",
    sha256: "a".repeat(64),
    bytes: 100,
    decodedBytes: 200,
  },
  bounds: { min: [-1, 0, -0.5], max: [1, 1, 0.5] },
  image: "https://ui0arpl8sm.ufs.sh/f/native-bed.webp",
  views: { "90": "https://ui0arpl8sm.ufs.sh/f/native-bed-90.webp" },
  support: { min: [-1, -0.5], max: [1, 0.5] },
};
const definitions = { "home-bed": definition };
const piece: HomeFurniture = {
  id: "owned-bed",
  itemId: "home-bed",
  name: "Bed",
  image: definition.image,
  width: 24,
  groundAnchor: 90,
  action: "sleep",
  isFloor: false,
  quantity: 1,
  views: {},
};
const model = () => {
  const scene = new Group();
  scene.add(
    new Mesh(new BoxGeometry(2, 1, 1).translate(0, 0.5, 0), new MeshStandardMaterial()),
  );
  return { scene } as unknown as GLTF;
};
afterEach(() => vi.restoreAllMocks());

it("keeps staff-created furniture artwork distinct while accepting the equivalent CDN file key", () => {
  expect(nativeHomeFurniture(piece, definitions)).toBe(definition);
  expect(
    nativeHomeFurniture(
      { ...piece, image: "https://uploadthing.b-cdn.net/f/native-bed.webp?width=256" },
      definitions,
    ),
  ).toBe(definition);
  expect(
    nativeHomeFurniture(
      { ...piece, image: "https://uploadthing.b-cdn.net/f/custom-bed.webp" },
      definitions,
    ),
  ).toBeUndefined();
});

it("checks the canonical orientation and every declared facing before binding a native design", () => {
  expect(
    nativeHomeFurniture({ ...piece, image: definition.views["90"]! }, definitions),
  ).toBeUndefined();
  expect(
    nativeHomeFurniture(
      { ...piece, views: { "90": { image: definition.views["90"]! } } },
      definitions,
    ),
  ).toBe(definition);
  expect(
    nativeHomeFurniture(
      {
        ...piece,
        views: { "90": { image: "https://uploadthing.b-cdn.net/f/custom-side.webp" } },
      },
      definitions,
    ),
  ).toBeUndefined();
});

it("shares a loaded furniture design across owned copies and retains shadows after buffer growth", async () => {
  const release = vi.fn(),
    acquire = vi
      .spyOn(media, "acquireModelMedia")
      .mockReturnValue({ resource: Promise.resolve(model()), release }),
    owner = new AbortController(),
    invalidate = vi.fn(),
    furniture = createHomeFurnitureModels(definitions, {
      homeType: "NONE",
      floorY: 0.111,
      yardY: -0.02,
      signal: owner.signal,
      invalidate,
      onError: vi.fn(),
    });
  const copies = [piece, { ...piece, id: "second-bed" }],
    placements = copies.map(({ id }, index) => ({
      id,
      x: 25 + index * 35,
      y: 50,
      rotation: 0 as const,
      ...(index ? { room: "yard" as const } : {}),
    }));
  furniture.sync({ furniture: copies, placements });
  await Promise.resolve();
  await Promise.resolve();
  expect(acquire).toHaveBeenCalledTimes(1);
  expect(furniture.bounds.size).toBe(2);
  expect(furniture.contacts.map(({ outdoor }) => outdoor)).toEqual([false, true]);
  expect(invalidate).toHaveBeenCalledTimes(1);
  furniture.container.traverse((node) => {
    if (node instanceof InstancedMesh) {
      expect(node.count).toBe(2);
      expect(node.castShadow).toBe(true);
      expect(node.instanceMatrix.array[13]).toBeCloseTo(0.111, 6);
      expect(node.instanceMatrix.array[29]).toBeCloseTo(-0.02, 6);
    }
  });
  furniture.sync({ furniture: copies, placements: [] });
  expect(furniture.bounds.size).toBe(0);
  expect(furniture.contacts).toHaveLength(0);
  expect(release).toHaveBeenCalledTimes(1);
  owner.abort();
  furniture.dispose();
  expect(release).toHaveBeenCalledTimes(1);
});

it("releases a pending model on cancellation and ignores its late resolution", async () => {
  const pending = deferred<GLTF>(),
    release = vi.fn(),
    invalidate = vi.fn(),
    owner = new AbortController();
  vi.spyOn(media, "acquireModelMedia").mockReturnValue({
    resource: pending.promise,
    release,
  });
  const furniture = createHomeFurnitureModels(definitions, {
    homeType: "NONE",
    floorY: 0.111,
    yardY: -0.02,
    signal: owner.signal,
    invalidate,
    onError: vi.fn(),
  });
  furniture.sync({
    furniture: [piece],
    placements: [{ id: piece.id, x: 50, y: 50, rotation: 0 }],
  });
  owner.abort();
  pending.resolve(model());
  await Promise.resolve();
  expect(release).toHaveBeenCalledTimes(1);
  expect(release).toHaveBeenCalledWith("cancelQueued");
  expect(invalidate).not.toHaveBeenCalled();
  expect(furniture.container.children).toHaveLength(0);
  expect(furniture.bounds.size).toBe(0);
  expect(furniture.contacts).toHaveLength(0);
});

it("distinguishes pending native media from explicit failure and unmapped artwork", async () => {
  const pending = deferred<GLTF>(),
    release = vi.fn(),
    onError = vi.fn(),
    owner = new AbortController();
  const acquire = vi
    .spyOn(media, "acquireModelMedia")
    .mockReturnValue({ resource: pending.promise, release });
  const furniture = createHomeFurnitureModels(definitions, {
    homeType: "NONE",
    floorY: 0.111,
    yardY: -0.02,
    signal: owner.signal,
    invalidate: vi.fn(),
    onError,
  });
  const custom = {
    ...piece,
    id: "custom",
    image: "https://uploadthing.b-cdn.net/f/custom-bed.webp",
  };
  furniture.sync({
    furniture: [piece, custom],
    placements: [piece, custom].map(({ id }) => ({ id, x: 50, y: 50, rotation: 0 })),
  });
  expect(acquire).toHaveBeenCalledTimes(1);
  expect([...furniture.fallbackIds]).toEqual(["custom"]);
  pending.reject(new Error("Media unavailable"));
  await Promise.resolve();
  await Promise.resolve();
  await Promise.resolve();
  expect(furniture.bounds.size).toBe(0);
  expect(furniture.contacts).toHaveLength(0);
  expect([...furniture.fallbackIds].sort()).toEqual(["custom", "owned-bed"]);
  expect(onError).toHaveBeenCalledTimes(1);
  expect(release).toHaveBeenCalledTimes(1);
  owner.abort();
  expect(furniture.fallbackIds.size).toBe(0);
});

it("retains furniture and contact shadows through camera and lighting updates", async () => {
  let onChange = () => {};
  const owner = new AbortController(),
    onLayout = vi.fn(),
    getTimeDiff = vi.fn(() => 0),
    garden = vi.spyOn(gardens, "createHomeGarden"),
    game = {
      scene: new Group(),
      canvas: document.createElement("canvas"),
      camera: new OrthographicCamera(),
      controls: { target: new Vector3() },
      lighting: { sun: new DirectionalLight(), ambient: new HemisphereLight() },
      detail: worldDetails("auto", {}),
      visualEffects: { ...DEFAULT_VISUAL_EFFECTS },
      setShadows: vi.fn(),
      setOnChange: (callback: () => void) => {
        onChange = callback;
      },
      isActive: () => true,
      renderNow: vi.fn(),
      dispose: vi.fn(),
    };
  vi.spyOn(scenes, "createWorldScene").mockReturnValue(
    game as unknown as ReturnType<typeof scenes.createWorldScene>,
  );
  vi.spyOn(media, "acquireModelMedia").mockImplementation(() => ({
    resource: Promise.resolve(model()),
    release: vi.fn(),
  }));
  const state: NativeHomeState = {
    camera: getHomeOverviewCamera("NONE"),
    biome: "ground",
    styles: [],
    furniture: [piece, { ...piece, id: "second", itemId: "second-design" }],
    placements: [
      { id: piece.id, x: 25, y: 50, rotation: 0 },
      { id: "second", x: 55, y: 50, rotation: 0 },
    ],
  };
  try {
    const home = await createHomeScene({
      mount: document.createElement("div"),
      signal: owner.signal,
      homeType: "NONE",
      models: {
        ...homeModels,
        furniture: { ...definitions, "second-design": definition },
      },
      state,
      getTimeDiff,
      onLayout,
      onError: vi.fn(),
    });
    await Promise.resolve();
    // The property and one batch of warm designs each publish a single layout.
    expect(game.renderNow).toHaveBeenCalledTimes(2);
    expect(onLayout).toHaveBeenCalledTimes(2);
    expect(onLayout.mock.calls.at(-1)?.[0].size).toBe(2);
    const clamped = moveHomeCamera(
      state.camera,
      "NONE",
      { left: 0, top: 0, width: 640, height: 480 },
      { x: 100, y: 100 },
      { x: 120, y: 110 },
    );
    home.setCamera(clamped);
    expect(game.renderNow).toHaveBeenCalledTimes(2);
    home.update({ ...state, camera: { ...clamped } });
    expect(game.renderNow).toHaveBeenCalledTimes(2);
    const map = () =>
      (garden.mock.results.at(-1)!.value as ReturnType<typeof gardens.createHomeGarden>)
        .map;
    const mesh = game.scene.getObjectByProperty(
      "isInstancedMesh",
      true,
    ) as InstancedMesh;
    // Two item IDs share a definition, but each pool draws only its own placement.
    expect(mesh.count).toBe(1);
    const initial = map(),
      contacts = initial.version,
      matrices = mesh.instanceMatrix.version;
    onLayout.mockClear();
    const camera = { ...state.camera, x: -7 };
    home.setCamera(camera);
    home.update({ ...state, camera });
    expect(game.renderNow).toHaveBeenCalledTimes(3);
    const zoom = game.camera.zoom;
    const zoomed = { ...state, camera: { ...camera, scale: camera.scale * 1.2 } };
    home.update(zoomed);
    expect(game.camera.zoom).toBeCloseTo(zoom * 1.2);
    getTimeDiff.mockClear();
    game.renderNow.mockClear();
    game.visualEffects.sunlight = false;
    onChange();
    expect(game.renderNow).toHaveBeenCalledTimes(1);
    expect(getTimeDiff).toHaveBeenCalled();
    expect(game.lighting.sun.intensity).toBe(0);
    expect(initial.version).toBe(contacts);
    const winter = { ...state, biome: "snow" as const };
    home.update(winter);
    expect(map()).not.toBe(initial);
    expect(
      (map().image.data as Uint8Array).some((value, i) => i % 4 === 3 && value > 0),
    ).toBe(true);
    expect(mesh.instanceMatrix.version).toBe(matrices);
    expect(onLayout).not.toHaveBeenCalled();
    const moved = { ...winter, placements: [{ ...state.placements[0]!, x: 70 }] };
    const before = map().version;
    home.update(moved);
    expect(map().version).toBeGreaterThan(before);
    expect(mesh.instanceMatrix.version).toBeGreaterThan(matrices);
    expect(onLayout).toHaveBeenCalledTimes(1);
    home.update({ ...moved, furniture: [] });
    expect(game.scene.getObjectById(mesh.id)).toBeUndefined();
    expect(onLayout).toHaveBeenLastCalledWith(new Map(), new Set());
  } finally {
    owner.abort();
  }
});
