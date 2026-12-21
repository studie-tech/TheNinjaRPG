import { afterEach, expect, it, vi } from "bun:test";
import { BoxGeometry, Group, InstancedMesh, Mesh, MeshStandardMaterial } from "three";
import type { GLTF } from "three/addons/loaders/GLTFLoader.js";
import type { HomeFurniture } from "@/libs/home";
import type { NativeHomeFurniture } from "@/libs/rendering/world3d/homeFurniture";
import {
  createHomeFurnitureModels,
  nativeHomeFurniture,
} from "@/libs/rendering/world3d/homeFurniture";
import * as media from "@/libs/rendering/world3d/modelMedia";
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
  expect(furniture.bounds.size).toBe(0);
  expect(furniture.contacts).toHaveLength(0);
  expect([...furniture.fallbackIds].sort()).toEqual(["custom", "owned-bed"]);
  expect(onError).toHaveBeenCalledTimes(1);
  expect(release).toHaveBeenCalledTimes(1);
  owner.abort();
  expect(furniture.fallbackIds.size).toBe(0);
});
