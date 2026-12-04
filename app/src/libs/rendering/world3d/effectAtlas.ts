import { CanvasTexture, LinearFilter, SRGBColorSpace } from "three";
import { createLeaseCache } from "@/libs/rendering/leaseCache";
import { acquireWorldTexture } from "@/libs/rendering/world3d/billboard";

const MAX_SIDE = 2048;
const GUTTER = 2;
const held = new Map<string, WorldEffectAtlas>();
const atlases = createLeaseCache({
  load: async (key: string) => {
    const [image, frames] = JSON.parse(key) as [string, number];
    const lease = acquireWorldTexture(image);
    const pages: WorldEffectAtlas["pages"] = [];
    try {
      const source = (await lease.resource).image as HTMLImageElement;
      const layout = worldEffectAtlasLayout(source.width, source.height, frames);
      let left = 1,
        top = 1,
        right = 0,
        bottom = 0;
      for (const page of layout.pages) {
        const canvas = document.createElement("canvas");
        canvas.width = page.width;
        canvas.height = page.height;
        const context = canvas.getContext("2d", { willReadFrequently: true });
        if (!context) throw new Error("Effect frames could not be prepared");
        for (let frame = 0; frame < page.count; frame++) {
          const x = (frame % layout.columns) * layout.cellWidth + GUTTER,
            y = Math.floor(frame / layout.columns) * layout.cellHeight + GUTTER,
            sourceY = (page.start + frame) * layout.frameHeight,
            w = layout.frameWidth,
            h = layout.frameHeight;
          context.drawImage(source, 0, sourceY, w, h, x, y, w, h);
          // Extruded frame edges and disabled mipmaps prevent neighbouring frames bleeding at any zoom.
          context.drawImage(source, 0, sourceY, w, 1, x, y - GUTTER, w, GUTTER);
          context.drawImage(source, 0, sourceY + h - 1, w, 1, x, y + h, w, GUTTER);
          context.drawImage(source, 0, sourceY, 1, h, x - GUTTER, y, GUTTER, h);
          context.drawImage(source, w - 1, sourceY, 1, h, x + w, y, GUTTER, h);
          for (const [dx, sx] of [
            [-GUTTER, 0],
            [w, w - 1],
          ] as const)
            for (const [dy, sy] of [
              [-GUTTER, 0],
              [h, h - 1],
            ] as const)
              context.drawImage(
                source,
                sx,
                sourceY + sy,
                1,
                1,
                x + dx,
                y + dy,
                GUTTER,
                GUTTER,
              );
        }
        const pixels = context.getImageData(0, 0, page.width, page.height).data;
        for (let frame = 0; frame < page.count; frame++) {
          const ox = (frame % layout.columns) * layout.cellWidth + GUTTER,
            oy = Math.floor(frame / layout.columns) * layout.cellHeight + GUTTER;
          for (let y = 0; y < layout.frameHeight; y++)
            for (let x = 0; x < layout.frameWidth; x++)
              if ((pixels[((oy + y) * page.width + ox + x) * 4 + 3] ?? 0) >= 8) {
                left = Math.min(left, x / layout.frameWidth);
                top = Math.min(top, y / layout.frameHeight);
                right = Math.max(right, (x + 1) / layout.frameWidth);
                bottom = Math.max(bottom, (y + 1) / layout.frameHeight);
              }
        }
        const texture = new CanvasTexture(canvas);
        texture.colorSpace = SRGBColorSpace;
        texture.minFilter = texture.magFilter = LinearFilter;
        texture.generateMipmaps = false;
        pages.push({ ...page, texture });
        // Large sheets yield between bounded pages so preparation does not monopolise the render thread.
        await new Promise<void>((resolve) => setTimeout(resolve, 0));
      }
      const result = {
        ...layout,
        pages,
        bounds:
          right > left && bottom > top
            ? { x: left, y: top, width: right - left, height: bottom - top }
            : { x: 0, y: 0, width: 1, height: 1 },
      };
      held.set(key, result);
      return result;
    } catch (error) {
      for (const page of pages) page.texture.dispose();
      throw error;
    } finally {
      lease.release();
    }
  },
  unload: async (key: string) => {
    for (const page of held.get(key)?.pages ?? []) page.texture.dispose();
    held.delete(key);
  },
  // Retain CPU canvases for context restoration, plus the corresponding GPU images.
  bytes: (atlas) =>
    atlas.pages.reduce((sum, page) => sum + page.width * page.height * 8, 0),
  idleBudget: 16 * 1024 * 1024,
  idleLimit: 16,
  maxConcurrentLoads: 2,
});

/** Share one lazily repacked atlas per source/layout, retaining the original compressed transfer. */
export const acquireWorldEffectAtlas = (image: string, frames: number) => {
  if (!Number.isSafeInteger(frames) || frames < 1 || frames > 512)
    throw new Error("Invalid effect frame count");
  return atlases.acquire(JSON.stringify([image, frames]));
};

/** Keep every source frame and its extrusion within portable 2048px texture pages, without resampling. */
export const worldEffectAtlasLayout = (
  width: number,
  height: number,
  frames: number,
) => {
  if (
    ![width, height, frames].every(Number.isSafeInteger) ||
    width < 1 ||
    height < 1 ||
    frames < 1 ||
    frames > 512 ||
    height % frames
  )
    throw new Error("Effect sheet dimensions do not match its frame count");
  const frameWidth = width,
    frameHeight = height / frames,
    cellWidth = frameWidth + 2 * GUTTER,
    cellHeight = frameHeight + 2 * GUTTER,
    maxColumns = Math.floor(MAX_SIDE / cellWidth),
    maxRows = Math.floor(MAX_SIDE / cellHeight);
  if (maxColumns < 1 || maxRows < 1)
    throw new Error("Effect frames exceed the texture page limit");
  // Prefer fewer texture pages, then fewer allocated cells, then the most balanced dimensions.
  // Square-first layouts can waste enough transparent cells to evict a complete spell set.
  let columns = 1,
    bestPages = Infinity,
    bestCells = Infinity,
    bestAspect = Infinity;
  for (let candidate = 1; candidate <= Math.min(maxColumns, frames); candidate++) {
    const capacity = candidate * maxRows,
      pages = Math.ceil(frames / capacity),
      last = frames - (pages - 1) * capacity,
      cells = (pages - 1) * capacity + candidate * Math.ceil(last / candidate),
      width = candidate * cellWidth,
      height = (pages > 1 ? maxRows : Math.ceil(frames / candidate)) * cellHeight,
      aspect = Math.max(width / height, height / width);
    if (
      pages < bestPages ||
      (pages === bestPages &&
        (cells < bestCells || (cells === bestCells && aspect < bestAspect)))
    ) {
      columns = candidate;
      bestPages = pages;
      bestCells = cells;
      bestAspect = aspect;
    }
  }
  const perPage = columns * maxRows;
  return {
    frameWidth,
    frameHeight,
    cellWidth,
    cellHeight,
    columns,
    frames,
    gutter: GUTTER,
    pages: Array.from({ length: Math.ceil(frames / perPage) }, (_, index) => {
      const start = index * perPage,
        count = Math.min(frames - start, perPage);
      return {
        start,
        count,
        width: columns * cellWidth,
        height: Math.ceil(count / columns) * cellHeight,
      };
    }),
  };
};

export type WorldEffectAtlas = Omit<
  ReturnType<typeof worldEffectAtlasLayout>,
  "pages"
> & {
  pages: (ReturnType<typeof worldEffectAtlasLayout>["pages"][number] & {
    texture: CanvasTexture;
  })[];
  /** One union across the cycle preserves a projectile's apparent size without per-frame jitter. */
  bounds: { x: number; y: number; width: number; height: number };
};
