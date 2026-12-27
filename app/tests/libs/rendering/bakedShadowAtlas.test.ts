import { describe, expect, it } from "bun:test";
import { readFileSync } from "node:fs";
import sharp from "sharp";
import sources from "@/libs/rendering/bakedWorldSources.json";
import { WORLD_ASSET_SOURCES } from "@/libs/rendering/worldAssetSources";
import { worldArtDirectory, worldArtFile } from "../../setup/worldArt";

describe("prebaked world assets", () => {
  it.skipIf(!worldArtDirectory)(
    "retains canopy depth and occupied pixels in every baked compass direction",
    async () => {
      for (const width of [124.5, 110]) {
        const entry = Object.entries(sources).find(([key]) => {
          const [image, frame] = JSON.parse(key);
          return (
            image === WORLD_ASSET_SOURCES["/world-art/woodland-village.webp"]?.image &&
            frame.width === width
          );
        });
        expect(entry).toBeDefined();
        const [, source] = entry!;
        const { data, info } = await sharp(readFileSync(worldArtFile(source.atlas)))
          .ensureAlpha()
          .raw()
          .toBuffer({ resolveWithObject: true });
        const cellWidth = source.cellWidth,
          cellHeight = source.cellHeight;
        for (let direction = 0; direction < 8; direction++) {
          let x0 = cellWidth,
            y0 = cellHeight,
            x1 = -1,
            y1 = -1;
          const [fx, fy, w, h] = source.directions[direction]!.frame;
          const [tx, ty] = source.directions[direction]!.trim;
          for (let iy = 0; iy < h!; iy++)
            for (let ix = 0; ix < w!; ix++) {
              const x = ix + tx!,
                y = iy + ty!;
              if (data[((fy! + iy) * info.width + fx! + ix) * 4 + 3]! >= 128) {
                x0 = Math.min(x0, x);
                x1 = Math.max(x1, x);
                y0 = Math.min(y0, y);
                y1 = Math.max(y1, y);
              }
            }
          expect(x1 - x0).toBeGreaterThan(2);
          expect(y1 - y0).toBeGreaterThan(2);
          if (direction === 0 || direction === 4)
            expect(((y1 - y0) * 2) / (x1 - x0)).toBeGreaterThan(0.2);
        }
      }
    },
  );
  it.skipIf(!worldArtDirectory)(
    "publishes every compass mask as a trimmed view within bounded shared pages",
    async () => {
      const pages = new Map<string, { width: number; height: number }>();
      for (const source of Object.values(sources)) {
        let page = pages.get(source.atlas);
        if (!page) {
          const m = await sharp(readFileSync(worldArtFile(source.atlas))).metadata();
          page = { width: m.width!, height: m.height! };
          pages.set(source.atlas, page);
        }
        expect(page.width).toBeLessThanOrEqual(1024);
        expect(page.height).toBeLessThanOrEqual(1024);
        expect(source.directions).toHaveLength(8);
        for (const direction of source.directions) {
          const [x, y, w, h] = direction.frame,
            [tx, ty, tw, th] = direction.trim;
          expect(x! + w!).toBeLessThanOrEqual(page.width);
          expect(y! + h!).toBeLessThanOrEqual(page.height);
          expect([w, h]).toEqual([tw, th]);
          expect(tx! + tw!).toBeLessThanOrEqual(source.cellWidth);
          expect(ty! + th!).toBeLessThanOrEqual(source.cellHeight);
        }
        if ("emission" in source) {
          const m = await sharp(readFileSync(worldArtFile(source.emission))).metadata();
          const [x, y, w, h] = source.emissionFrame;
          expect(x! + w!).toBeLessThanOrEqual(m.width!);
          expect(y! + h!).toBeLessThanOrEqual(m.height!);
          expect(source.emissionBytes).toBe(w! * h! * 4);
          expect(source.emitters.length).toBeGreaterThan(0);
        }
      }
      expect(pages.size).toBeLessThan(40);
    },
  );
});
