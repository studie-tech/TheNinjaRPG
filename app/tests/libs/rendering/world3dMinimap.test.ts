import { expect, it } from "bun:test";
import { minimapPin } from "@/libs/rendering/world3d/minimap";

it("keeps north above the player or to their right when looking west", () => {
  const north = minimapPin(0, -5, 0);
  expect(north.edge).toBe(false);
  expect(north.y).toBeLessThan(0);
  const turned = minimapPin(0, -5, Math.PI / 2);
  expect(turned.x).toBeCloseTo(-north.y);
  expect(turned.y).toBeCloseTo(0);
  expect(minimapPin(-5, 0, Math.PI / 2).y).toBeCloseTo(north.y);
});

it("keeps a distant objective on the same bearing as it reaches the rim", () => {
  const { x, y, edge } = minimapPin(300, 400, 0);
  expect(edge).toBe(true);
  expect(x / y).toBeCloseTo(3 / 4);
  expect(Math.hypot(x, y)).toBeLessThan(80);
  expect(minimapPin(3, 4, 0).edge).toBe(false);
});
