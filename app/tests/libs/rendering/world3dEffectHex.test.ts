import { expect, it } from "bun:test";
import { createHexGrid } from "@/libs/hexgrid";
import { worldEffectHex } from "@/libs/rendering/world3d/effectHex";
import { worldGroundHeight, worldGroundPoint } from "@/libs/rendering/world3d/terrain";

it("maps each physical terrain edge to a unique feather bit without changing translated hex shapes", () => {
  const grid = createHexGrid(4, 8, 8, { x: 0, y: 0 });
  for (const tile of grid) {
    tile.terrace = 2;
    const shape = worldEffectHex(tile),
      point = worldGroundPoint(tile, tile.width);
    expect(shape.width).toBeCloseTo(4);
    expect(shape.depth).toBeCloseTo(2 * Math.sqrt(3));
    expect(shape.x).toBeCloseTo(point.x);
    expect(shape.z).toBeCloseTo(point.z);
    expect(shape.y).toBe(worldGroundHeight(tile));
    expect(shape.edges).toBe(63);
    const bits = Array.from(
      { length: 6 },
      (_, index) =>
        worldEffectHex(
          tile,
          Array.from({ length: 6 }, (_, i) => i === index),
        ).edges,
    );
    expect([...bits].sort((a, b) => a - b)).toEqual([1, 2, 4, 8, 16, 32]);
    expect(worldEffectHex(tile, Array(6).fill(false)).edges).toBe(0);
  }
});
