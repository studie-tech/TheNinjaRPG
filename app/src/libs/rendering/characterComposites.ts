import {
  BufferImageSource,
  Container,
  Rectangle,
  type Renderer,
  RenderTexture,
  Sprite,
  Texture,
} from "pixi.js";
import { stabilizeNearestTexture } from "@/libs/rendering/assets";

/**
 * Shared atlas of composited character frames, so a crowd draws one quad per actor from a
 * handful of textures instead of one quad per clothing layer from hundreds.
 *
 * Each actor keeps its layered rig offscreen and asks for the frame its rig currently shows,
 * keyed by the rig's layer textures. Frames already in the atlas are shared by every actor in
 * that pose; new ones are drawn by `flush` in one pass per page before the scene renders. Pages
 * are added on demand up to `maxPages`; after that the least recently shown frame no actor is
 * displaying is redrawn with the new pose.
 */
export const createCharacterComposites = (
  renderer: Renderer,
  options: {
    pageSize?: number;
    maxPages?: number;
    cellSize?: number;
    pixelsPerUnit?: number;
    /** Cropped CPU poses survive GPU cell eviction without retaining transparent overscan. */
    rasterBudget?: number;
  } = {},
) => {
  const cellSize = options.cellSize ?? COMPOSITE_CELL;
  const pixelsPerUnit = options.pixelsPerUnit ?? COMPOSITE_CELL;
  const pageSize = options.pageSize ?? COMPOSITE_PAGE_SIZE;
  const maxPages = options.maxPages ?? COMPOSITE_MAX_PAGES;
  const rasterBudget = options.rasterBudget ?? 16 * 1024 * 1024;
  const rasters = new Map<string, CroppedCharacterRaster>();
  let rasterBytes = 0;
  const columns = Math.floor(pageSize / cellSize);
  const pages: RenderTexture[] = [];
  const free: CompositeCell[] = [];
  const byKey = new Map<string, CompositeCell>();
  /** Frames no actor displays, least recently shown first. */
  const idle = new Set<CompositeCell>();
  /** Each rig's latest requested pose, so a frame is only drawn from a rig still in that pose. */
  const rigKeys = new WeakMap<Container, string>();
  const rasterizers = new WeakMap<Container, () => Uint8Array>();
  const pending = new Map<CompositeCell, Set<Container>>();
  const pass = new Container();
  const slots: { erase: Sprite; holder: Container }[] = [];
  let epoch = 0;
  let destroyed = false;

  const addPage = () => {
    if (pages.length >= maxPages) return false;
    const page = RenderTexture.create({
      width: pageSize,
      height: pageSize,
      resolution: 1,
      antialias: false,
      scaleMode: "nearest",
    });
    page.source.label = "character-composites";
    pages.push(page);
    const cells: CompositeCell[] = [];
    for (let row = 0; row < columns; row++)
      for (let column = 0; column < columns; column++) {
        const x = column * cellSize,
          y = row * cellSize;
        cells.push({
          page,
          x,
          y,
          key: null,
          users: 0,
          texture: stabilizeNearestTexture(
            new Texture({
              source: page.source,
              frame: new Rectangle(x, y, cellSize, cellSize),
            }),
          ),
        });
      }
    // Pop from the end so cells fill the page from its top-left corner.
    free.push(...cells.reverse());
    return true;
  };

  const unmap = (cell: CompositeCell) => {
    if (cell.key !== null && byKey.get(cell.key) === cell) byKey.delete(cell.key);
    cell.key = null;
    pending.delete(cell);
    if (!cell.users) {
      idle.delete(cell);
      free.push(cell);
    }
  };

  const allocate = () => {
    if (!free.length) addPage();
    const fresh = free.pop();
    if (fresh) return fresh;
    const oldest = idle.values().next().value;
    if (!oldest) return null;
    idle.delete(oldest);
    if (oldest.key !== null) byKey.delete(oldest.key);
    oldest.key = null;
    return oldest;
  };

  return {
    cellSize,
    pixelsPerUnit,
    /** Incremented whenever every cell's content is lost; displayed frames must be requested again. */
    epoch: () => epoch,
    /**
     * The cell holding `key`, drawn from `rig` at the next flush when it is new. The caller
     * displays it until it releases it. Null when every cell is on screen.
     */
    acquire: (key: string, rig: Container, rasterize?: () => Uint8Array) => {
      if (destroyed) return null;
      rigKeys.set(rig, key);
      if (rasterize) rasterizers.set(rig, rasterize);
      else rasterizers.delete(rig);
      let cell: CompositeCell | null | undefined = byKey.get(key);
      if (cell) {
        if (!cell.users++) idle.delete(cell);
        pending.get(cell)?.add(rig);
        return cell;
      }
      cell = allocate();
      if (!cell) return null;
      cell.key = key;
      cell.users = 1;
      byKey.set(key, cell);
      pending.set(cell, new Set([rig]));
      return cell;
    },
    release: (cell: CompositeCell) => {
      if (destroyed || cell.users <= 0) return;
      if (--cell.users) return;
      if (cell.key === null) {
        free.push(cell);
        return;
      }
      // Most recently shown frames are evicted last.
      idle.add(cell);
    },
    /** Draw this frame's new poses into their pages; rigs leave the pass afterwards. */
    flush: () => {
      if (destroyed || !pending.size) return;
      const byPage = new Map<RenderTexture, [CompositeCell, Container][]>();
      for (const [cell, rigs] of pending) {
        let source: Container | undefined;
        for (const rig of rigs)
          if (!rig.destroyed && rigKeys.get(rig) === cell.key) {
            source = rig;
            break;
          }
        if (!source) {
          // No rig still shows this pose; whoever displays the cell will request it again.
          pending.delete(cell);
          unmap(cell);
          continue;
        }
        const list = byPage.get(cell.page) ?? [];
        list.push([cell, source]);
        byPage.set(cell.page, list);
      }
      pending.clear();
      for (const [page, cells] of byPage) {
        // A rig appears once per pass; identical outfits in one frame share one cell already.
        const used = new Set<Container>();
        const holders: Container[] = [];
        const temporary: Sprite[] = [];
        let index = 0;
        try {
          for (const [cell, rig] of cells) {
            if (used.has(rig)) {
              unmap(cell);
              continue;
            }
            used.add(rig);
            let slot = slots[index];
            if (!slot) {
              const erase = new Sprite(Texture.WHITE);
              erase.blendMode = "erase";
              erase.width = cellSize;
              erase.height = cellSize;
              const holder = new Container();
              holder.scale.set(pixelsPerUnit);
              slot = { erase, holder };
              slots.push(slot);
            }
            index++;
            slot.erase.position.set(cell.x, cell.y);
            slot.holder.position.set(cell.x + cellSize / 2, cell.y + cellSize / 2);
            pass.addChildAt(slot.erase, 0);
            pass.addChild(slot.holder);
            holders.push(slot.holder);
            const rasterize = rasterizers.get(rig);
            if (rasterize) {
              const held = rasters.get(cell.key!);
              const raster = held ?? cropCharacterRaster(rasterize(), cellSize);
              if (held) rasters.delete(cell.key!);
              if (raster.pixels.byteLength <= rasterBudget) {
                if (!held) rasterBytes += raster.pixels.byteLength;
                rasters.set(cell.key!, raster);
                while (rasterBytes > rasterBudget || rasters.size > 2048) {
                  const oldest = rasters.keys().next().value!;
                  rasterBytes -= rasters.get(oldest)!.pixels.byteLength;
                  rasters.delete(oldest);
                }
              }
              const texture = new Texture({
                source: new BufferImageSource({
                  resource: raster.pixels,
                  width: raster.width,
                  height: raster.height,
                  format: "rgba8unorm",
                  alphaMode: "premultiply-alpha-on-upload",
                  scaleMode: "nearest",
                }),
                orig: new Rectangle(0, 0, cellSize, cellSize),
                trim: new Rectangle(raster.x, raster.y, raster.width, raster.height),
              });
              const composed = new Sprite(texture);
              composed.anchor.set(0.5);
              composed.scale.set(1 / pixelsPerUnit);
              slot.holder.addChild(composed);
              temporary.push(composed);
            } else slot.holder.addChild(rig);
          }
          renderer.render({ container: pass, target: page, clear: false });
        } catch (error) {
          for (const [cell] of cells) if (cell.key !== null) unmap(cell);
          throw error;
        } finally {
          for (const holder of holders) holder.removeChildren();
          for (const sprite of temporary)
            sprite.destroy({ texture: true, textureSource: true });
          pass.removeChildren();
        }
      }
    },
    /** After a lost context every page is blank again; displayed actors redraw on their next frame. */
    reset: () => {
      epoch++;
      rasters.clear();
      rasterBytes = 0;
      for (const cell of [...byKey.values()]) unmap(cell);
      pending.clear();
    },
    destroy: () => {
      if (destroyed) return;
      destroyed = true;
      for (const slot of slots) {
        slot.holder.removeChildren();
        slot.erase.destroy();
        slot.holder.destroy();
      }
      pass.destroy();
      for (const page of pages) page.destroy(true);
      pages.length = 0;
      free.length = 0;
      byKey.clear();
      idle.clear();
      pending.clear();
      rasters.clear();
      rasterBytes = 0;
    },
    /** Pages allocated so far and frames currently mapped, for diagnostics and tests. */
    stats: () => ({
      pages: pages.length,
      frames: byKey.size,
      idle: idle.size,
      rasterBytes,
    }),
  };
};

export type CharacterComposites = ReturnType<typeof createCharacterComposites>;
export type CompositeCell = {
  page: RenderTexture;
  x: number;
  y: number;
  /** Pose drawn into this cell; null while unassigned. */
  key: string | null;
  /** Actors displaying this cell; only unused cells are redrawn. */
  users: number;
  texture: Texture;
};

/** Preserve every painted pixel and its original anchor while omitting transparent upload bytes. */
const cropCharacterRaster = (
  pixels: Uint8Array,
  size: number,
): CroppedCharacterRaster => {
  if (pixels.length !== size * size * 4)
    throw new Error("Composited character dimensions must match the cache cell");
  let left = size,
    top = size,
    right = -1,
    bottom = -1;
  for (let y = 0; y < size; y++)
    for (let x = 0; x < size; x++)
      if (pixels[(y * size + x) * 4 + 3]) {
        left = Math.min(left, x);
        top = Math.min(top, y);
        right = Math.max(right, x);
        bottom = Math.max(bottom, y);
      }
  if (right < left)
    return { pixels: new Uint8Array(4), x: 0, y: 0, width: 1, height: 1 };
  const width = right - left + 1,
    height = bottom - top + 1;
  const cropped = new Uint8Array(width * height * 4);
  for (let row = 0; row < height; row++) {
    const start = ((top + row) * size + left) * 4;
    cropped.set(pixels.subarray(start, start + width * 4), row * width * 4);
  }
  return { pixels: cropped, x: left, y: top, width, height };
};

type CroppedCharacterRaster = {
  pixels: Uint8Array;
  x: number;
  y: number;
  width: number;
  height: number;
};

/** Composite cells preserve the shared logical origin so animation poses swap in place. */
export const COMPOSITE_CELL = 64;
/** 4 MB pages hold 256 frames each (about two dozen walking characters); every WebGL device supports the size. */
export const COMPOSITE_PAGE_SIZE = 1024;
/** Default pages use 32 MiB; each renderer can supply native frame and page dimensions. */
export const COMPOSITE_MAX_PAGES = 8;
