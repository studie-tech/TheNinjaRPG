import { expect, it } from "bun:test";
import {
  createTravelJump,
  projectTravelJump,
  vaultProgress,
} from "@/libs/rendering/world3d/travelJump";
import { wallObstacles } from "@/libs/rendering/world3d/wallLayout";

it("emits one takeoff at the original height per accepted jump", () => {
  const jump = createTravelJump();
  jump.request();
  const first = jump.advance(0.1, 2);
  expect(first.impulse).toEqual({ y: 2, midair: false });
  const next = jump.advance(0.1, 2);
  expect(next.impulse).toBeUndefined();
  jump.request();
  expect(jump.advance(0.1, 2).impulse).toEqual({ y: next.y, midair: true });
  jump.request();
  expect(jump.advance(0.1, 2).impulse).toBeUndefined();
});

it("allows one extra impulse, lands on a roof and falls when its support ends", () => {
  const jump = createTravelJump();
  jump.request();
  for (let i = 0; i < 4; i++) expect(jump.advance(0.1, 0).pose?.second).toBeFalse();
  expect(jump.feet()).toBeCloseTo(6.08, 1);
  jump.request();
  expect(jump.advance(0.1, 0).pose?.second).toBeTrue();
  for (let i = 0; i < 3; i++) {
    jump.request();
    jump.advance(0.1, 0, 8);
  }
  expect(jump.feet()).toBeCloseTo(12.16, 1);
  expect(jump.supportHeight()).toBe(0);
  for (let i = 0; i < 6; i++) jump.advance(0.1, 0, 8);
  expect(jump.advance(0.1, 0, 8)).toEqual({ y: 8, pose: undefined });
  expect(jump.supportHeight()).toBe(8);
  const drop = jump.advance(0.1, 0, 5);
  expect(drop.y).toBeLessThan(8);
  expect(drop.y).toBeGreaterThan(5);
  expect(drop.pose).toBeDefined();
  expect(drop.impulse).toBeUndefined();
  for (let i = 0; i < 5; i++) jump.advance(0.1, 0);
  expect(jump.feet()).toBeUndefined();
  jump.request();
  expect(jump.advance(0.1, 0).pose?.second).toBeFalse();
  jump.reset();
  expect(jump.advance(0.1, 2).y).toBe(2);
});

it("leaves a gate open but catches its posts and rotated wall panels across a full stride", () => {
  const obstacle = wallObstacles({
    gate: [{ x: 0, y: 0, z: 0, angle: 0, span: 4, scaleY: 1.52 }],
    panel: [{ x: 6, y: 0, z: 0, angle: Math.PI / 2, span: 2, scaleY: 2.05 }],
    pier: [],
    tower: [],
    footing: [],
  });
  const origin = { x: 10, z: 20 };
  const throughGate = (x: number) => obstacle({ x, z: 18 }, { x, z: 22 }, origin);
  expect(throughGate(10)).toBeUndefined();
  expect(obstacle(origin, origin, origin)).toBe(throughGate(8));
  expect(throughGate(8)).toBeGreaterThan(5);
  expect(throughGate(12)).toBeGreaterThan(5);
  const top = obstacle({ x: 14, z: 20 }, { x: 18, z: 20 }, origin);
  expect(top).toBeCloseTo(4.643);
  const lip = { x: 15.55, z: 20 };
  expect(obstacle(lip, lip, { ...origin, y: 1 })).toBeCloseTo(5.643);
  expect(obstacle({ x: 16, z: 20 }, { x: 16, z: 20 }, origin)).toBe(top);
  expect(obstacle({ x: 14, z: 22 }, { x: 18, z: 22 }, origin)).toBeUndefined();
  expect(vaultProgress(0.2)).toBe(0);
  expect(vaultProgress(0.5)).toBeCloseTo(0.5);
  expect(vaultProgress(0.8)).toBe(1);
});

it("cannot snap up onto an overhang above the apex", () => {
  const jump = createTravelJump();
  jump.request();
  for (let i = 0; i < 10; i++) jump.advance(0.1, 0, 9);
  expect(jump.feet()).toBeUndefined();
});

it("projects the same airborne pose and rooftop support as the jumping player", () => {
  const jump = createTravelJump();
  jump.request();
  jump.advance(0.35, 0);
  jump.request();
  jump.advance(0.01, 0);
  const sample = jump.takeSample()!;
  const local = jump.advance(0.16, 0);
  const other = projectTravelJump(sample, 0.16, 0);
  expect(other.y).toBeCloseTo(local.y);
  expect(other.pose?.phase).toBeCloseTo(local.pose!.phase);
  expect(other.pose?.second).toBeTrue();
  for (let i = 0; i < 8; i++) jump.advance(0.1, 0, 8);
  expect(jump.pending()).toBeTrue();
  expect(projectTravelJump(jump.takeSample()!, 3, 0)).toEqual({ y: 8 });
  jump.advance(0.02, 0);
  expect(jump.pending()).toBeTrue();
  expect(projectTravelJump(jump.takeSample()!, 1, 0).y).toBe(0);
});

it("can push off a tall facade and keeps the camera relative to the roof on takeoff", () => {
  const jump = createTravelJump();
  for (let i = 0; i < 3; i++) {
    jump.request();
    jump.pushOffWall();
    for (let j = 0; j < 4; j++) jump.advance(0.1, 0);
  }
  expect(jump.feet()).toBeGreaterThan(18);
  for (let i = 0; i < 5; i++) jump.advance(0.1, 0, 15);
  expect(jump.takeSample()).toEqual({ y: 15 });
  jump.request();
  const next = jump.advance(0.1, 0, 15);
  expect(next.pose?.second).toBeFalse();
  expect(jump.lift()).toBeCloseTo(next.y - 15);
});
