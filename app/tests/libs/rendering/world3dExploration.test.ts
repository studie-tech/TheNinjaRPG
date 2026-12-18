import { expect, it, vi } from "bun:test";
import { BoxGeometry, Mesh, MeshBasicMaterial } from "three";
import {
  createChaseCamera,
  createSectorWalker,
  createTravelCompass,
} from "@/libs/rendering/world3d/exploration";
import { worldGroundPoint } from "@/libs/rendering/world3d/terrain";
import {
  adjacentFooting,
  clipFooting,
  insideTravelCell,
} from "@/libs/sector-map/footing";
import { buildWindowNav } from "@/libs/sector-map/navigation";
import { sectorMap } from "../../setup/sectorMap";

const map = sectorMap(8, 8, () => ({}));
const nav = buildWindowNav(
  [
    { sector: 1, dx: 0, dy: 0, map },
    { sector: 2, dx: 1, dy: 0, map },
  ],
  40,
)!;
const snapshot = { sector: 1, col: 4, row: 4, nav, enabled: true, thirdPerson: true };

it.each([3, 4])(
  "preserves ground coordinates through all six edges of column %i",
  (col) => {
    const tile = nav.toUnified(0, 0, col, 4)!;
    const origin = worldGroundPoint(tile, tile.width);
    const cells = new Set<string>();
    for (let i = 0; i < 6; i++) {
      const angle = (Math.PI * i) / 3;
      const point = { x: 1.88 * Math.sin(angle), z: 1.88 * Math.cos(angle) };
      expect(insideTravelCell(point)).toBeFalse();
      expect(insideTravelCell(clipFooting(point))).toBeTrue();
      const next = adjacentFooting(nav, { ...snapshot, col }, point)!;
      expect(insideTravelCell(next)).toBeTrue();
      const other = nav.toUnified(0, 0, next.col, next.row)!;
      const centre = worldGroundPoint(other, other.width);
      expect(centre.x + next.x).toBeCloseTo(origin.x + point.x, 5);
      expect(centre.z + next.z).toBeCloseTo(origin.z + point.z, 5);
      cells.add(JSON.stringify([next.col, next.row]));
    }
    expect(cells.size).toBe(6);
  },
);

it("respects the window boundary and hands off a crossing only once", () => {
  expect(
    adjacentFooting(nav, { ...snapshot, col: 0 }, { x: -2.1, z: 0 }),
  ).toBeUndefined();
  expect(adjacentFooting(nav, { ...snapshot, col: 7 }, { x: 2.1, z: 0 })?.sector).toBe(
    2,
  );
  const onStep = vi.fn();
  const walker = createSectorWalker({ onStep }, vi.fn());
  walker.key("w");
  for (let i = 0; i <= 6; i++) walker.update(snapshot, i * 100, 0.1, 0);
  expect(onStep).toHaveBeenCalledTimes(1);
  const next = onStep.mock.calls[0]![0];
  expect(next).toMatchObject({ col: 4, row: 5 });
  expect(walker.arrival(1, 4, 5)).toEqual({ x: next.x, z: next.z });
  expect(walker.arrival(1, 4, 6)).toBeUndefined();
  walker.stop();
  walker.update({ ...snapshot, travelling: true }, 900, 0.1, 0);
  walker.update({ ...snapshot, row: 5 }, 1000, 0.1, 0);
  expect(walker.point()).toEqual(next);
  walker.update({ ...snapshot, row: 1 }, 1100, 0.1, 0);
  expect(walker.point()).toMatchObject({ row: 1, x: 0, z: 0 });
});

it("coalesces steering, publishes the final stop and never requests a tile for a local tap", () => {
  const onStep = vi.fn(),
    onFooting = vi.fn();
  const walker = createSectorWalker({ onFooting, onStep }, vi.fn());
  walker.key("w");
  walker.update(snapshot, 0, 0.1, Math.PI / 2);
  expect(walker.point()?.x).toBeCloseTo(-0.36);
  expect(onFooting).not.toHaveBeenCalled();
  walker.stop();
  walker.update(snapshot, 100, 0.1, 0);
  expect(onFooting).toHaveBeenCalledTimes(1);
  const target = { sector: 1, col: 4, row: 4, x: 0.2, z: 0.1 };
  walker.aim(target);
  for (let t = 200; t <= 1300; t += 100)
    walker.update({ ...snapshot, thirdPerson: false }, t, 0.1, 0);
  expect(onStep).not.toHaveBeenCalled();
  expect(onFooting).toHaveBeenCalledTimes(2);
  expect(onFooting).toHaveBeenLastCalledWith(target);
});

it("slides along a wall and releases movement when control is lost", () => {
  const walker = createSectorWalker({}, vi.fn(), (_, to) => to.x > 0);
  walker.steer({ x: 1, z: 1 });
  walker.update(snapshot, 0, 0.1, 0);
  expect(walker.point()?.x).toBe(0);
  expect(walker.point()!.z).toBeGreaterThan(0);
  const before = walker.point();
  walker.update({ ...snapshot, enabled: false }, 100, 0.1, 0);
  walker.update(snapshot, 200, 0.1, 0);
  expect(walker.point()).toEqual(before);
});

it("lifts the view over a low wall and restores the preferred angle on clear ground", () => {
  const chase = createChaseCamera(document.createElement("canvas"), 0, vi.fn());
  const wall = new Mesh(new BoxGeometry(4, 2.4, 0.25), new MeshBasicMaterial());
  wall.position.set(0, 1.2, 1.4);
  wall.updateMatrixWorld();
  const foot = { x: 0, y: 0, z: 0 };
  chase.follow(foot, 0, () => []);
  chase.follow(foot, 500, () => [wall]);
  expect(chase.camera.position.y).toBeGreaterThan(4);
  expect(chase.camera.position.distanceTo(chase.target)).toBeGreaterThan(3);
  chase.follow(foot, 1000, () => []);
  expect(chase.camera.position.z).toBeCloseTo(5);
  chase.dispose();
  wall.geometry.dispose();
  wall.material.dispose();
});

it("zooms from behind the player into the sector overview and resets at the new footing", () => {
  const canvas = document.createElement("canvas");
  const chase = createChaseCamera(canvas, 0, vi.fn());
  const foot = { x: 1, y: 0, z: 2 };
  const range = () => chase.camera.position.distanceTo(chase.target);
  chase.follow(foot, 0, () => []);
  const initial = range();
  expect(chase.camera.position.z).toBeCloseTo(foot.z + 5);
  for (let i = 0; i < 5; i++)
    canvas.dispatchEvent(new WheelEvent("wheel", { deltaY: 850, cancelable: true }));
  expect(chase.follow(foot, 50, () => [])).toBeTrue();
  expect(range()).toBeGreaterThan(initial);
  const halfway = range();
  foot.x += 8;
  chase.follow(foot, 500, () => [], true);
  expect(range()).toBeGreaterThan(halfway);
  expect(range()).toBeGreaterThan(100);
  expect(chase.camera.fov).toBe(32);
  expect(chase.camera.position.y).toBeGreaterThan(chase.camera.position.z - foot.z);
  expect(chase.target.clone().project(chase.camera).y).toBeCloseTo(0);
  chase.reset(Math.PI / 2);
  chase.follow(foot, 700, () => [], true);
  expect(chase.camera.position.x).toBeCloseTo(foot.x + 5);
  expect(chase.camera.position.z).toBeCloseTo(foot.z);
  expect(range()).toBeCloseTo(initial);
  expect(chase.camera.fov).toBe(49);
  chase.dispose();
});

it("keeps the overhead heading marker at a fixed screen size and hides it on the street", () => {
  const compass = createTravelCompass();
  const foot = { x: 4, y: 0, z: 3 };
  compass.update(foot, 0, 110);
  expect(compass.group.visible).toBeFalse();
  for (const density of [6, 12]) {
    compass.update(foot, Math.PI / 2, density);
    expect(compass.group.visible).toBeTrue();
    expect(compass.group.rotation.y).toBeCloseTo(Math.PI / 2);
    expect(compass.group.scale.x * density).toBeCloseTo(1);
    expect(compass.group.position.x).toBe(4);
  }
  compass.dispose();
});

it("accelerates into a sprint and settles after the last input without losing the stop", () => {
  const walker = createSectorWalker({}, vi.fn());
  walker.key("w");
  walker.key("shift");
  const frames = Array.from({ length: 14 }, (_, index) => {
    walker.update(snapshot, index * 16, 0.016, 0);
    return walker.point()?.z ?? 0;
  });
  expect(Math.abs(frames[0] ?? 0)).toBeLessThan(0.04);
  expect((frames[12] ?? 0) - (frames[13] ?? 0)).toBeGreaterThan(0.078);
  walker.release(new KeyboardEvent("keyup", { key: "w" }));
  for (let i = 14; i < 40; i++) walker.update(snapshot, i * 16, 0.016, 0);
  const stop = walker.point();
  expect(stop?.z).toBeLessThan(frames[13] ?? 0);
  walker.update(snapshot, 640, 0.016, 0);
  expect(walker.point()).toEqual(stop);
});

it("orbits with the turn keys and clears held input on focus loss", () => {
  const chase = createChaseCamera(document.createElement("canvas"), 0, vi.fn());
  const walker = createSectorWalker({}, vi.fn());
  walker.key("e");
  chase.rotate(walker.turn(), 0.05);
  expect(chase.yaw()).toBeCloseTo(-0.11);
  walker.key("q");
  expect(walker.turn()).toBe(0);
  walker.release(new KeyboardEvent("keyup", { key: "E" }));
  expect(walker.turn()).toBe(-1);
  walker.stop();
  expect(walker.turn()).toBe(0);
  chase.dispose();
});
