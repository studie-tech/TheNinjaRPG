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
 * are added on demand up to `softPages`; after that the least recently shown frame no actor is
 * displaying is redrawn with the new pose, and only a page whose frames are all on screen
 * grows the atlas further, up to `maxPages`.
 *
 * CPU-composited poses cost several milliseconds each (tens on slow phones), so one flush
 * rasterizes only until `rasterMsPerFlush` is spent and leaves the rest for later frames. A
 * cell `isPending` until it is drawn; its actors keep their previous frame meanwhile and hear
 * of it through `onDrawn`. Actors that have never shown a frame are composited first.
 */
export const createCharacterComposites = (
  renderer: Renderer,
  options: {
    pageSize?: number;
    maxPages?: number;
    /**
     * Pages added freely; past them a new pose takes the least recently shown idle frame
     * before another page is added, up to `maxPages`. Defaults to `maxPages`.
     */
    softPages?: number;
    cellSize?: number;
    pixelsPerUnit?: number;
    /**
     * Cropped CPU poses, kept past GPU cell eviction and past this compositor. Defaults to the
     * page-wide cache, so the next battle or minigame shows known figures without compositing them.
     */
    rasters?: CharacterRasterCache;
    /** CPU compositing time one flush may spend; its first rasterization always runs. */
    rasterMsPerFlush?: number;
    now?: () => number;
  } = {},
) => {
  const cellSize = options.cellSize ?? COMPOSITE_CELL;
  const pixelsPerUnit = options.pixelsPerUnit ?? COMPOSITE_CELL;
  const pageSize = options.pageSize ?? COMPOSITE_PAGE_SIZE;
  const maxPages = options.maxPages ?? COMPOSITE_MAX_PAGES;
  const softPages = Math.min(maxPages, options.softPages ?? maxPages);
  const rasters = options.rasters ?? sharedCharacterRasters;
  /** Raster keys name the cell geometry too, since compositors of other sizes share the cache. */
  const rasterKey = (key: string) => `${cellSize}:${pixelsPerUnit}:${key}`;
  const rasterMsPerFlush = options.rasterMsPerFlush ?? COMPOSITE_RASTER_MS_PER_FLUSH;
  const now = options.now ?? (() => performance.now());
  const columns = Math.floor(pageSize / cellSize);
  const pages: RenderTexture[] = [];
  const free: CompositeCell[] = [];
  const byKey = new Map<string, CompositeCell>();
  /** Frames no actor displays, least recently shown first. */
  const idle = new Set<CompositeCell>();
  /** Each rig's latest requested pose, so a frame is only drawn from a rig still in that pose. */
  const rigKeys = new WeakMap<Container, string>();
  const rasterizers = new WeakMap<Container, () => Uint8Array>();
  const drawnListeners = new WeakMap<Container, (cell: CompositeCell) => void>();
  /** Rigs that have shown a drawn frame; the others are composited first. */
  const drawnRigs = new WeakSet<Container>();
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
          isPending: false,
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
    cell.isPending = false;
    pending.delete(cell);
    if (!cell.users) {
      idle.delete(cell);
      free.push(cell);
    }
  };

  const allocate = () => {
    if (!free.length && (pages.length < softPages || !idle.size)) addPage();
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
     * The cell holding `key`, drawn from `rig` by a coming flush while it `isPending`; `onDrawn`
     * then receives it if the rig still shows that pose. The caller displays it until it
     * releases it. Null when every cell is on screen.
     */
    acquire: (
      key: string,
      rig: Container,
      rasterize?: () => Uint8Array,
      onDrawn?: (cell: CompositeCell) => void,
    ) => {
      if (destroyed) return null;
      rigKeys.set(rig, key);
      if (rasterize) rasterizers.set(rig, rasterize);
      else rasterizers.delete(rig);
      if (onDrawn) drawnListeners.set(rig, onDrawn);
      else drawnListeners.delete(rig);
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
      cell.isPending = true;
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
    /**
     * Draw this frame's new poses into their pages; rigs leave the pass afterwards. Returns
     * whether poses wait for a later frame.
     */
    flush: () => {
      if (destroyed || !pending.size) return false;
      const ready: [CompositeCell, Container, Set<Container>][] = [];
      for (const [cell, rigs] of pending) {
        let source: Container | undefined;
        for (const rig of rigs)
          if (!rig.destroyed && rigKeys.get(rig) === cell.key) {
            source = rig;
            break;
          }
        // No rig still shows this pose; whoever displays the cell will request it again.
        if (source) ready.push([cell, source, rigs]);
        else unmap(cell);
      }
      // A figure with nothing on screen yet appears before others change pose.
      ready.sort(([, a], [, b]) => Number(drawnRigs.has(a)) - Number(drawnRigs.has(b)));
      const byPage = new Map<RenderTexture, Drawing[]>();
      // A rig appears once per pass; identical outfits in one frame share one cell already.
      const used = new Set<Container>();
      const startedAt = now();
      let hasRasterized = false;
      try {
        for (const [cell, rig, rigs] of ready) {
          if (used.has(rig)) {
            unmap(cell);
            continue;
          }
          const rasterize = rasterizers.get(rig);
          let raster: CroppedCharacterRaster | undefined;
          if (rasterize) {
            const key = rasterKey(cell.key!);
            raster = rasters.get(key);
            if (!raster) {
              // Over budget, the pose stays pending for the next frame.
              if (hasRasterized && now() - startedAt >= rasterMsPerFlush) continue;
              hasRasterized = true;
              raster = cropCharacterRaster(rasterize(), cellSize);
              rasters.set(key, raster);
            }
          }
          used.add(rig);
          pending.delete(cell);
          const list = byPage.get(cell.page) ?? [];
          list.push({ cell, rig, rigs, raster });
          byPage.set(cell.page, list);
        }
      } catch (error) {
        for (const [cell] of ready) if (cell.key !== null) unmap(cell);
        throw error;
      }
      for (const [page, drawings] of byPage) {
        const holders: Container[] = [];
        const temporary: Sprite[] = [];
        let index = 0;
        try {
          for (const { cell, rig, raster } of drawings) {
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
            if (raster) {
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
          // Nothing waits on a cell this flush will no longer draw.
          for (const list of byPage.values())
            for (const { cell } of list) if (cell.isPending) unmap(cell);
          throw error;
        } finally {
          for (const holder of holders) holder.removeChildren();
          for (const sprite of temporary)
            sprite.destroy({ texture: true, textureSource: true });
          pass.removeChildren();
        }
        for (const { cell, rigs } of drawings) {
          cell.isPending = false;
          for (const rig of rigs)
            if (!rig.destroyed && rigKeys.get(rig) === cell.key) {
              drawnRigs.add(rig);
              drawnListeners.get(rig)?.(cell);
            }
        }
      }
      return pending.size > 0;
    },
    /**
     * After a lost context every page is blank again; displayed actors redraw on their next
     * frame, from the CPU poses that the loss leaves intact.
     */
    reset: () => {
      epoch++;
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
    },
    /** Pages allocated so far and frames currently mapped, for diagnostics and tests. */
    stats: () => ({
      pages: pages.length,
      frames: byKey.size,
      idle: idle.size,
      rasterBytes: rasters.bytes(),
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
  /** Requested but not yet drawn; until then it holds nothing or an earlier pose. */
  isPending: boolean;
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

/**
 * Cropped CPU poses by key, least recently used first, within a byte budget. Poses are
 * immutable and keyed by the uids of the textures they were drawn from, so they hold for
 * any renderer and survive context loss.
 */
export const createCharacterRasterCache = (budget = CHARACTER_RASTER_BUDGET) => {
  const entries = new Map<string, CroppedCharacterRaster>();
  let bytes = 0;
  return {
    /** The pose under `key`, which becomes the most recently used. */
    get: (key: string) => {
      const raster = entries.get(key);
      if (raster) {
        entries.delete(key);
        entries.set(key, raster);
      }
      return raster;
    },
    /** Keeps `raster` unless it alone exceeds the budget, evicting the oldest poses past it. */
    set: (key: string, raster: CroppedCharacterRaster) => {
      const previous = entries.get(key);
      if (previous) {
        entries.delete(key);
        bytes -= previous.pixels.byteLength;
      }
      if (raster.pixels.byteLength > budget) return;
      entries.set(key, raster);
      bytes += raster.pixels.byteLength;
      while (bytes > budget || entries.size > CHARACTER_RASTER_ENTRIES) {
        const oldest = entries.keys().next().value!;
        bytes -= entries.get(oldest)!.pixels.byteLength;
        entries.delete(oldest);
      }
    },
    bytes: () => bytes,
  };
};

export type CharacterRasterCache = ReturnType<typeof createCharacterRasterCache>;

/** CPU pose memory shared by every compositor on the page. */
const CHARACTER_RASTER_BUDGET = 16 * 1024 * 1024;
const CHARACTER_RASTER_ENTRIES = 2048;
const sharedCharacterRasters = createCharacterRasterCache();

type Drawing = {
  cell: CompositeCell;
  rig: Container;
  /** Actors waiting for the cell, told once it is drawn. */
  rigs: Set<Container>;
  raster?: CroppedCharacterRaster;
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
/**
 * A CPU pose costs about 6.5 ms on a desktop and 30-40 ms on a slow phone: slow devices
 * composite one per frame, fast ones whatever fits before the scene's own draw.
 */
export const COMPOSITE_RASTER_MS_PER_FLUSH = 4;
/** Default pages use 32 MiB; each renderer can supply native frame and page dimensions. */
export const COMPOSITE_MAX_PAGES = 8;
