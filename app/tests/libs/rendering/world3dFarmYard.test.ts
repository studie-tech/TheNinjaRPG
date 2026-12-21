import { expect, it } from "bun:test";
import { Matrix4, Raycaster, Vector3 } from "three";
import { FARM_MAX_PLOTS, FARM_PLOT_COLUMNS } from "@/drizzle/constants";
import {
  FARM_PLOT_SIZE,
  FARM_PLOT_SPACING,
  FARM_SOIL_HEIGHT,
  farmPlotAt,
  farmPlotPosition,
} from "@/libs/rendering/scenes/farmLayout";
import { createFarmBeds } from "@/libs/rendering/world3d/farmBeds";
import { createFarmOrchard } from "@/libs/rendering/world3d/farmOrchard";
import { createFarmLawn } from "@/libs/rendering/world3d/farmYard";

it("keeps soil anchored to the ground during growth and aligned with the planting plane at full size", () => {
  const beds = createFarmBeds(),
    geometry = beds.mesh.geometry;
  const positions = geometry.getAttribute("position"),
    matrix = new Matrix4(),
    point = new Vector3();
  expect(positions.count).toBeLessThan(110);
  expect((geometry.index?.count ?? 0) / 3).toBeLessThan(185);
  geometry.computeBoundingBox();
  expect(geometry.boundingBox?.max.y).toBeLessThan(0.11);
  expect(geometry.boundingBox?.max.x).toBeLessThanOrEqual(FARM_PLOT_SIZE / 2);
  const total = FARM_MAX_PLOTS;
  for (const scale of [0.01, 0.56, 1]) {
    beds.render(total, new Map([[total - 1, scale]]), 0, []);
    beds.mesh.getMatrixAt(total - 1, matrix);
    expect(point.set(0, -FARM_SOIL_HEIGHT, 0).applyMatrix4(matrix).y).toBeCloseTo(
      -FARM_SOIL_HEIGHT,
      5,
    );
    expect(geometry.getAttribute("bedState").getZ(0)).toEqual(1);
  }
  for (let slot = 0; slot < total; slot++) {
    beds.mesh.getMatrixAt(slot, matrix);
    point.fromBufferAttribute(positions, 0).applyMatrix4(matrix);
    expect(point.y).toBeCloseTo(FARM_SOIL_HEIGHT, 5);
    expect(point.x).toBeCloseTo(farmPlotPosition(slot, total).x, 5);
    expect(farmPlotAt(point.x, point.z, total)).toBe(slot);
  }
  beds.render(1, new Map(), null, []);
  expect(geometry.getAttribute("bedState").getZ(0)).toBe(0);
  expect(beds.mesh.count).toBe(1);
  beds.dispose();
});

it("keeps every level of the orchard clear of the selectable plots, including in the 45 degree camera", () => {
  const orchard = createFarmOrchard({ value: 0 }),
    mesh = orchard.mesh;
  const positions = mesh.geometry.getAttribute("position");
  let end = -Infinity;
  for (let j = 0; j < positions.count; j++) {
    const height = positions.getY(j) - FARM_SOIL_HEIGHT;
    end = Math.max(
      end,
      positions.getZ(j),
      positions.getZ(j) - height + FARM_SOIL_HEIGHT,
    );
  }
  expect(end).toBeLessThan(0);
  for (let total = 1; total <= FARM_MAX_PLOTS; total++) {
    const half = (Math.ceil(total / FARM_PLOT_COLUMNS) * FARM_PLOT_SPACING) / 2;
    let triangles = 0;
    for (const level of ["sparse", "normal", "dense"] as const) {
      orchard.arrange(half, level);
      expect(mesh.position.z).toBe(-half);
      expect(mesh.position.y).toBe(-FARM_SOIL_HEIGHT);
      expect(mesh.geometry.drawRange.count / 3).toBeGreaterThan(triangles);
      triangles = mesh.geometry.drawRange.count / 3;
      expect(triangles).toBeLessThan(level === "sparse" ? 2700 : 4500);
      expect(farmPlotAt(0, mesh.position.z + end, total)).toBeNull();
    }
  }
  expect(new Raycaster().intersectObject(mesh)).toHaveLength(0);
  orchard.dispose();
});

it("dries a watered bed when watering returns or the last crop is removed", () => {
  const beds = createFarmBeds(),
    status = beds.mesh.geometry.getAttribute("bedState");
  const plot = {
    id: "bean",
    slotIndex: 1,
    seedItemId: "seed",
    seedName: "bean",
    cropName: "bean",
    cropImage: null,
    plantedAt: new Date(0),
    finishAt: new Date(300000),
    lastWateredAt: new Date(30000),
    fertilizerApplied: false,
    isReady: false,
    canWater: false,
    nextWateringAt: null,
    growthProgress: 0.2,
    growthStage: 1,
  };
  beds.render(3, new Map(), null, [plot]);
  expect(status.getX(1)).toBe(1);
  expect(status.getY(1)).toBe(1);
  expect(status.getY(0)).toBe(0);
  beds.render(3, new Map(), null, [{ ...plot, canWater: true }]);
  expect(status.getY(1)).toBe(0);
  beds.render(3, new Map(), null, []);
  expect(status.getX(1)).toBe(0);
  expect(status.getY(1)).toBe(0);
  beds.dispose();
});

it("receives farm shadows on one level, dry surface clear of plot picking", () => {
  const lawn = createFarmLawn();
  expect(lawn.castShadow).toBeFalse();
  expect(lawn.receiveShadow).toBeTrue();
  expect(lawn.geometry.getAttribute("position").count).toBe(4);
  expect(lawn.geometry.getAttribute("bank").getX(0)).toBe(1);
  expect(lawn.geometry.getAttribute("transition").getW(0)).toBe(0);
  lawn.geometry.computeBoundingBox();
  expect((lawn.geometry.boundingBox?.max.y ?? 0) + lawn.position.y).toBeCloseTo(
    -FARM_SOIL_HEIGHT,
  );
  expect(
    new Raycaster(new Vector3(0, 5, 0), new Vector3(0, -1, 0)).intersectObject(lawn),
  ).toHaveLength(0);
  lawn.material.dispose();
  lawn.geometry.dispose();
});
