import { expect, it } from "bun:test";
import { worldEffectAtlasLayout } from "@/libs/rendering/world3d/effectAtlas";

it("preserves every frame and its two-pixel extrusion on bounded pages without resizing", () => {
  for (const [width, frames] of [
    [128, 1],
    [128, 35],
    [128, 512],
    [512, 20],
  ] as const) {
    const layout = worldEffectAtlasLayout(width, width * frames, frames);
    expect(layout.frameWidth).toBe(width);
    expect(layout.frameHeight).toBe(width);
    expect(layout.pages.reduce((sum, page) => sum + page.count, 0)).toBe(frames);
    let next = 0;
    for (const page of layout.pages) {
      expect(page.start).toBe(next);
      next += page.count;
      expect(page.width).toBeLessThanOrEqual(2048);
      expect(page.height).toBeLessThanOrEqual(2048);
      for (let i = 0; i < page.count; i++) {
        const x = (i % layout.columns) * layout.cellWidth + layout.gutter,
          y = Math.floor(i / layout.columns) * layout.cellHeight + layout.gutter;
        expect(x).toBeGreaterThanOrEqual(2);
        expect(y).toBeGreaterThanOrEqual(2);
        expect(x + width + 2).toBeLessThanOrEqual(page.width);
        expect(y + width + 2).toBeLessThanOrEqual(page.height);
      }
    }
  }
});

it("rejects malformed or oversized source frames before creating texture pages", () => {
  for (const [width, height, frames] of [
    [0, 128, 1],
    [128, 4481, 35],
    [2045, 2045, 1],
    [128, 128, 0],
    [128, 128, 1.5],
    [128, 128 * 513, 513],
  ] as const)
    expect(() => worldEffectAtlasLayout(width, height, frames)).toThrow();
});
