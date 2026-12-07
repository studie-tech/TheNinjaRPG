import { expect, it, vi } from "bun:test";
import { Container, type Renderer, Sprite } from "pixi.js";
import {
  type CompositeCell,
  createCharacterComposites,
} from "@/libs/rendering/characterComposites";
import {
  CHARACTER_COMPOSITE_CELL,
  CHARACTER_COMPOSITE_PAGE_SIZE,
  CHARACTER_PIXELS_PER_UNIT,
} from "@/libs/rendering/characterFrame";

it("retains distinct native poses for a 100-player crowd without evicting visible actors", () => {
  const cache = createCharacterComposites({ render: vi.fn() } as unknown as Renderer, {
    cellSize: CHARACTER_COMPOSITE_CELL,
    pixelsPerUnit: CHARACTER_PIXELS_PER_UNIT,
    pageSize: CHARACTER_COMPOSITE_PAGE_SIZE,
  });
  const rigs = Array.from({ length: 100 }, () => new Container());
  const cells = rigs.map((rig, index) => cache.acquire(`crowd-${index}`, rig));
  for (const [index, cell] of cells.entries()) expect(cell?.key).toBe(`crowd-${index}`);
  cache.destroy();
  for (const rig of rigs) rig.destroy();
});

it("uploads a rasterized pose once, shares it, and redraws it after a context reset", () => {
  const sources: Sprite[] = [];
  const render = vi.fn(({ container }: { container: Container }) => {
    for (const holder of container.children)
      if (holder instanceof Container)
        for (const child of holder.children)
          if (child instanceof Sprite) sources.push(child);
  });
  const cache = createCharacterComposites({ render } as unknown as Renderer, {
    cellSize: 2,
    pixelsPerUnit: 2,
    pageSize: 4,
    maxPages: 1,
  });
  const rig = new Container(),
    other = new Container();
  const bytes = new Uint8Array(16).fill(127),
    rasterize = vi.fn(() => bytes);
  const cell = cache.acquire("same", rig, rasterize)!;
  expect(cache.acquire("same", other, rasterize)).toBe(cell);
  cache.flush();
  expect(render).toHaveBeenCalledTimes(1);
  expect(rasterize).toHaveBeenCalledTimes(1);
  expect(sources[0]?.destroyed).toBe(true);
  expect(rig.parent).toBeNull();
  cache.flush();
  expect(render).toHaveBeenCalledTimes(1);
  cache.reset();
  cache.acquire("same", rig, rasterize);
  cache.flush();
  expect(rasterize).toHaveBeenCalledTimes(2);
  cache.release(cell);
  cache.release(cell);
  cache.destroy();
  rig.destroy();
  other.destroy();
});

it("removes failed rasterization work and permits the actor to request its pose again", () => {
  const render = vi.fn();
  const cache = createCharacterComposites({ render } as unknown as Renderer, {
    cellSize: 2,
    pixelsPerUnit: 2,
    pageSize: 4,
  });
  const rig = new Container();
  const failed = cache.acquire("broken", rig, () => new Uint8Array(4))!;
  expect(() => cache.flush()).toThrow("dimensions must match");
  expect(failed.key).toBeNull();
  expect(rig.parent).toBeNull();
  cache.release(failed);
  const retry = cache.acquire("broken", rig, () => new Uint8Array(16))!;
  cache.flush();
  expect(render).toHaveBeenCalledTimes(1);
  expect(retry.key).toBe("broken");
  cache.release(retry);
  cache.destroy();
  rig.destroy();
});

it("reuses cropped poses after GPU eviction while preserving translucent edge pixels and their native anchor", () => {
  const painted: {
    width: number;
    height: number;
    orig: number;
    trim: number[];
    bytes: number[];
  }[] = [];
  const render = vi.fn(({ container }: { container: Container }) => {
    for (const holder of container.children)
      for (const child of holder.children ?? []) {
        if (child instanceof Sprite && child.texture.source instanceof Object) {
          const texture = child.texture;
          const source = texture.source as unknown as {
            pixelWidth: number;
            pixelHeight: number;
            resource: Uint8Array;
          };
          painted.push({
            width: source.pixelWidth,
            height: source.pixelHeight,
            orig: texture.orig.width,
            trim: [texture.trim!.x, texture.trim!.y],
            bytes: [...source.resource],
          });
        }
      }
  });
  const cache = createCharacterComposites({ render } as unknown as Renderer, {
    cellSize: 4,
    pageSize: 4,
    maxPages: 1,
    rasterBudget: 32,
  });
  const rig = new Container();
  const pixels = new Uint8Array(64);
  pixels.set([30, 40, 50, 1], (2 * 4 + 1) * 4);
  const a = vi.fn(() => pixels),
    b = vi.fn(() => pixels.slice());
  let cell = cache.acquire("a", rig, a)!;
  cache.flush();
  cache.release(cell);
  cell = cache.acquire("b", rig, b)!;
  cache.flush();
  cache.release(cell);
  cell = cache.acquire("a", rig, a)!;
  cache.flush();
  expect(a).toHaveBeenCalledTimes(1);
  expect(b).toHaveBeenCalledTimes(1);
  expect(painted).toEqual(
    Array.from({ length: 3 }, () => ({
      width: 1,
      height: 1,
      orig: 4,
      trim: [1, 2],
      bytes: [30, 40, 50, 1],
    })),
  );
  expect(cache.stats().rasterBytes).toBe(8);
  cache.release(cell);
  cache.destroy();
  expect(cache.stats().rasterBytes).toBe(0);
  rig.destroy();
});

it("evicts cropped CPU poses within their byte budget", () => {
  const cache = createCharacterComposites({ render: vi.fn() } as unknown as Renderer, {
    cellSize: 2,
    pageSize: 2,
    maxPages: 1,
    rasterBudget: 4,
  });
  const rig = new Container(),
    rasterize = vi.fn(
      () => new Uint8Array([1, 2, 3, 255, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0]),
    );
  for (const key of ["a", "b", "a"]) {
    const cell = cache.acquire(key, rig, rasterize)!;
    cache.flush();
    cache.release(cell);
    expect(cache.stats().rasterBytes).toBeLessThanOrEqual(4);
  }
  expect(rasterize).toHaveBeenCalledTimes(3);
  cache.destroy();
  rig.destroy();
});

it("spreads CPU poses across frames within the flush budget, drawing figures without a frame first", () => {
  let clock = 0;
  const cache = createCharacterComposites({ render: vi.fn() } as unknown as Renderer, {
    cellSize: 2,
    pixelsPerUnit: 2,
    pageSize: 8,
    rasterMsPerFlush: 4,
    now: () => clock,
  });
  const rasterizeIn = (ms: number) => () => {
    clock += ms;
    return new Uint8Array(16).fill(255);
  };
  const slow = rasterizeIn(5);
  const rigs = Array.from({ length: 3 }, () => new Container());
  const drawn: (string | null)[] = [];
  const onDrawn = (cell: CompositeCell) => drawn.push(cell.key);
  const first = cache.acquire("first-0", rigs[0]!, slow, onDrawn)!;
  expect(first.isPending).toBe(true);
  expect(cache.flush()).toBe(false);
  expect(drawn).toEqual(["first-0"]);
  // A figure on screen changes pose after the newcomers have a frame of their own.
  const moved = cache.acquire("moved-0", rigs[0]!, slow, onDrawn)!;
  const fresh = [1, 2].map((index) =>
    cache.acquire(`first-${index}`, rigs[index]!, slow, onDrawn),
  );
  expect(cache.flush()).toBe(true);
  expect(drawn).toEqual(["first-0", "first-1"]);
  expect([moved, ...fresh].map((cell) => cell?.isPending)).toEqual([true, false, true]);
  expect(cache.flush()).toBe(true);
  expect(cache.flush()).toBe(false);
  expect(drawn).toEqual(["first-0", "first-1", "first-2", "moved-0"]);
  // Quick poses share one flush until the budget is spent.
  for (const [index, rig] of rigs.entries())
    cache.acquire(`quick-${index}`, rig, rasterizeIn(1), onDrawn);
  expect(cache.flush()).toBe(false);
  expect(drawn.slice(-3)).toEqual(["quick-0", "quick-1", "quick-2"]);
  cache.destroy();
  for (const rig of rigs) rig.destroy();
});

it("drops a deferred pose its rig has moved past and reports only the pose it shows", () => {
  let clock = 0;
  const cache = createCharacterComposites({ render: vi.fn() } as unknown as Renderer, {
    cellSize: 2,
    pixelsPerUnit: 2,
    pageSize: 8,
    rasterMsPerFlush: 4,
    now: () => clock,
  });
  const rasterize = vi.fn(() => {
    clock += 10;
    return new Uint8Array(16).fill(255);
  });
  const first = new Container(),
    second = new Container();
  const onDrawn = vi.fn((_cell: CompositeCell) => {});
  cache.acquire("a", first, rasterize, onDrawn);
  const stale = cache.acquire("b", second, rasterize, onDrawn)!;
  expect(cache.flush()).toBe(true);
  cache.release(stale);
  const current = cache.acquire("c", second, rasterize, onDrawn)!;
  expect(cache.flush()).toBe(false);
  expect(stale.key).toBeNull();
  expect(rasterize).toHaveBeenCalledTimes(2);
  expect(onDrawn.mock.calls.map(([cell]) => cell.key)).toEqual(["a", "c"]);
  expect(current.isPending).toBe(false);
  cache.destroy();
  first.destroy();
  second.destroy();
});
