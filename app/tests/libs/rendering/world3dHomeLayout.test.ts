import { expect, it } from "bun:test";
import { Box3, Vector3 } from "three";
import { HOME_FURNITURE_ROTATIONS, HomeTypes } from "@/drizzle/constants";
import type { HomeFurniture } from "@/libs/home";
import {
  getHomeFurnitureGeometry,
  homeLayoutPlacementError,
  recoverHomeLayout,
} from "@/libs/home";
import { getHomeOverviewCamera, getHomeRoom } from "@/libs/homeProperty";
import { HOME_ART_PLANS } from "@/libs/homeRoomGeometry";
import {
  homeProjectedBounds,
  homeWorldCamera,
  homeWorldFurnitureMatrix,
  homeWorldPoint,
} from "@/libs/rendering/world3d/homeLayout";
import { homeModels } from "@/libs/rendering/world3d/homeModels";
import { homeBarriers } from "@/libs/rendering/world3d/homeWalk";
import { furnitureDataSchema } from "@/validators/itemFurniture";
import nativeFootprint from "../../queries/fixtures/nativeHomeFurnitureFootprintPublication.json";

const furniture: HomeFurniture = {
  id: "owned-bed",
  itemId: "home-bed",
  name: "Bed",
  image: "https://uploadthing.b-cdn.net/f/bed",
  width: 24,
  groundAnchor: 90,
  action: "sleep",
  isFloor: false,
  quantity: 1,
  geometry: {
    aspectRatio: 2,
    visibleBounds: { x: 0, y: 0, width: 100, height: 100 },
    footprint: { x: 10, y: 60, width: 80, height: 30 },
  },
  views: {
    "90": {
      image: "https://uploadthing.b-cdn.net/f/bed-right",
      width: 16,
      geometry: {
        aspectRatio: 0.6,
        visibleBounds: { x: 0, y: 0, width: 100, height: 100 },
        footprint: { x: 20, y: 40, width: 60, height: 50 },
      },
    },
  },
};

it.each(HomeTypes)(
  "keeps %s room anchors and the overview camera in the saved coordinate frame",
  (homeType) => {
    const plan = HOME_ART_PLANS[homeType],
      camera = getHomeOverviewCamera(homeType),
      native = homeWorldCamera(homeType, camera);
    expect(native.zoom).toBeCloseTo(1, 10);
    expect(native.target.length()).toBeCloseTo(0, 10);
    for (const [x, y] of [
      [0, 0],
      [plan.size, plan.size],
      [21, 73],
    ]) {
      const point = homeWorldPoint(homeType, x!, y!),
        projected = homeProjectedBounds(homeType, new Box3(point, point));
      expect(projected.x).toBeCloseTo(x!, 9);
      expect(projected.y).toBeCloseTo(y!, 9);
      expect(projected.width).toBe(0);
      expect(projected.height).toBe(0);
    }
    const panned = homeWorldCamera(homeType, { x: -40, y: -70, scale: 1.4 }),
      centre = homeProjectedBounds(homeType, new Box3(panned.target, panned.target));
    expect(centre.x * 1.4 - 40).toBeCloseTo(50, 9);
    expect(centre.y * 1.4 - 70).toBeCloseTo(50, 9);
  },
);

it.each(HomeTypes)(
  "keeps native %s furniture on its occupied floor across quarter turns",
  (homeType) => {
    const completeFurniture: HomeFurniture = {
      ...furniture,
      views: {
        ...furniture.views,
        "180": { image: furniture.image },
        "270": furniture.views["90"],
      },
    };
    const source = { min: [-1, 0, -0.4], max: [1, 1, 0.4] } as const,
      bounds = { min: [...source.min], max: [...source.max] } as {
        min: [number, number, number];
        max: [number, number, number];
      },
      room = getHomeRoom(homeType, "main")!;
    let physicalScale: number | undefined;
    for (const rotation of HOME_FURNITURE_ROTATIONS) {
      const placement = { id: furniture.id, x: 45, y: 50, rotation },
        matrix = homeWorldFurnitureMatrix(
          homeType,
          completeFurniture,
          placement,
          bounds,
          0.11,
          { min: [bounds.min[0], bounds.min[2]], max: [bounds.max[0], bounds.max[2]] },
        ),
        box = new Box3(
          new Vector3(...bounds.min),
          new Vector3(...bounds.max),
        ).applyMatrix4(matrix),
        footprint = getHomeFurnitureGeometry(
          completeFurniture,
          placement,
          homeType,
        ).footprint,
        before = homeWorldPoint(
          homeType,
          room.x + (footprint.x * room.width) / 100,
          room.y + (footprint.y * room.height) / 100,
        ),
        after = homeWorldPoint(
          homeType,
          room.x + ((footprint.x + footprint.width) * room.width) / 100,
          room.y + ((footprint.y + footprint.height) * room.height) / 100,
        );
      expect((box.min.x + box.max.x) / 2).toBeCloseTo((before.x + after.x) / 2, 8);
      expect((box.min.z + box.max.z) / 2).toBeCloseTo((before.z + after.z) / 2, 8);
      const scale = new Vector3().setFromMatrixScale(matrix);
      expect(scale.x).toBeCloseTo(scale.y, 8);
      expect(scale.x).toBeCloseTo(scale.z, 8);
      expect(box.max.x - box.min.x).toBeCloseTo((rotation % 2 ? 0.8 : 2) * scale.x, 8);
      expect(box.max.z - box.min.z).toBeCloseTo((rotation % 2 ? 2 : 0.8) * scale.x, 8);
      expect(box.min.x).toBeGreaterThanOrEqual(before.x - 1e-8);
      expect(box.max.x).toBeLessThanOrEqual(after.x + 1e-8);
      expect(box.min.z).toBeGreaterThanOrEqual(before.z - 1e-8);
      expect(box.max.z).toBeLessThanOrEqual(after.z + 1e-8);
      physicalScale ??= scale.x;
      expect(scale.x).toBeCloseTo(physicalScale, 8);
      expect(box.min.y).toBeCloseTo(0.11, 8);
      expect(box.max.y).toBeGreaterThan(box.min.y);
    }
  },
);

it("keeps floor decorations clear of the receiver and rejects empty native geometry", () => {
  const placement = { id: furniture.id, x: 45, y: 50, rotation: 0 as const },
    bounds = { min: [-1, 0, -1], max: [1, 0.01, 1] } as {
      min: [number, number, number];
      max: [number, number, number];
    },
    matrix = homeWorldFurnitureMatrix(
      "NONE",
      { ...furniture, isFloor: true },
      placement,
      bounds,
      0.11,
      { min: [-1, -1], max: [1, 1] },
    );
  expect(new Vector3(...bounds.min).applyMatrix4(matrix).y).toBeCloseTo(0.112, 10);
  expect(() =>
    homeWorldFurnitureMatrix(
      "NONE",
      furniture,
      placement,
      { min: [0, 0, 0], max: [0, 1, 1] },
      0.11,
      { min: [0, 0], max: [0, 1] },
    ),
  ).toThrow("nonempty");
});

it("recovers saved layouts against calibrated furniture footprints without changing ownership or using a second collision system", () => {
  const previous = furnitureDataSchema.parse(nativeFootprint.previous),
    next = furnitureDataSchema.parse(nativeFootprint.next),
    owned = ["first", "second"].map((id) => ({
      id,
      itemId: nativeFootprint.id,
      name: "Wicker Loveseat",
      image: nativeFootprint.image,
      quantity: 1,
      ...previous,
    })),
    revised = owned.map((piece) => ({ ...piece, ...next })),
    saved = [
      { id: "first", x: 50, y: 50, rotation: 1 as const },
      { id: "second", x: 50, y: 55, rotation: 1 as const },
    ];
  expect(homeLayoutPlacementError(saved, owned, "TOWN_HOUSE")).toBeNull();
  expect(homeLayoutPlacementError(saved, revised, "TOWN_HOUSE")).not.toBeNull();
  const recovered = recoverHomeLayout(saved, revised, "TOWN_HOUSE");
  expect(recovered).toHaveLength(2);
  expect(homeLayoutPlacementError(recovered, revised, "TOWN_HOUSE")).toBeNull();
  expect(recovered).not.toEqual(saved);
  expect(owned.map(({ id, quantity }) => ({ id, quantity }))).toEqual([
    { id: "first", quantity: 1 },
    { id: "second", quantity: 1 },
  ]);
});

it.each(HomeTypes)(
  "keeps calibrated loveseat proportions and native base occupancy stable in %s through every facing",
  (homeType) => {
    const piece: HomeFurniture = {
        id: "owned-loveseat",
        itemId: nativeFootprint.id,
        name: "Wicker Loveseat",
        image: nativeFootprint.image,
        quantity: 1,
        ...furnitureDataSchema.parse(nativeFootprint.next),
      },
      native = homeModels.furniture[nativeFootprint.id]!,
      room = getHomeRoom(homeType, "main")!;
    let firstScale: number | undefined;
    for (const rotation of HOME_FURNITURE_ROTATIONS) {
      const placement = { id: piece.id, x: 50, y: 50, rotation },
        matrix = homeWorldFurnitureMatrix(
          homeType,
          piece,
          placement,
          native.bounds,
          homeModels.properties[homeType].floorY,
          native.support,
        ),
        box = new Box3(
          new Vector3(
            native.support.min[0],
            native.bounds.min[1],
            native.support.min[1],
          ),
          new Vector3(
            native.support.max[0],
            native.bounds.min[1],
            native.support.max[1],
          ),
        ).applyMatrix4(matrix),
        f = getHomeFurnitureGeometry(piece, placement, homeType).footprint,
        before = homeWorldPoint(
          homeType,
          room.x + (f.x * room.width) / 100,
          room.y + (f.y * room.height) / 100,
        ),
        after = homeWorldPoint(
          homeType,
          room.x + ((f.x + f.width) * room.width) / 100,
          room.y + ((f.y + f.height) * room.height) / 100,
        ),
        scale = new Vector3().setFromMatrixScale(matrix);
      firstScale ??= scale.x;
      expect(scale.x).toBeCloseTo(firstScale, 10);
      expect(scale.x).toBeCloseTo(scale.y, 10);
      expect(scale.x).toBeCloseTo(scale.z, 10);
      expect(box.min.x).toBeGreaterThanOrEqual(before.x - 1e-8);
      expect(box.max.x).toBeLessThanOrEqual(after.x + 1e-8);
      expect(box.min.z).toBeGreaterThanOrEqual(before.z - 1e-8);
      expect(box.max.z).toBeLessThanOrEqual(after.z + 1e-8);
    }
  },
);

it("keeps the path open at an offset apartment entrance while blocking the shoji, walls and lanterns", () => {
  const room = new Box3(new Vector3(-6.17, 0.11, -6.38), new Vector3(0.57, 1.81, 0.18));
  const barriers = homeBarriers(
    new Map([["main", room]]),
    { lanterns: [new Vector3(1, 0.67, 3)], trunks: [] },
    "ONE_BED_APARTMENT",
  );
  const blocked = (x: number, z: number) =>
    barriers.some((box) => box.containsPoint(new Vector3(x, 0.3, z)));
  expect(blocked(0, 0.18)).toBe(false);
  expect(blocked(-2.8, 0.18)).toBe(false);
  expect(blocked(0.43, 0.18)).toBe(true);
  expect(blocked(-5.65, 0.18)).toBe(true);
  expect(blocked(-2.8, -6.3)).toBe(true);
  expect(blocked(0.49, -3)).toBe(true);
  expect(blocked(1, 3)).toBe(true);
});
