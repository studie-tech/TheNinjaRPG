import { afterEach, expect, it, vi } from "bun:test";
import { CanvasTexture } from "three";
import { createHexGrid } from "@/libs/hexgrid";
import * as atlases from "@/libs/rendering/world3d/effectAtlas";
import { createWorldEffectClip } from "@/libs/rendering/world3d/effectClip";
import { createWorldEffectDecal } from "@/libs/rendering/world3d/effectDecal";
import { worldEffectHex } from "@/libs/rendering/world3d/effectHex";
import { createWorldEffectSprites } from "@/libs/rendering/world3d/effectSprites";
import { deferred } from "../../setup/deferred";

const cleanups: (() => void)[] = [];
afterEach(() => {
  for (const cleanup of cleanups.splice(0)) cleanup();
  vi.restoreAllMocks();
});
const fixture = () => {
  const layer = createWorldEffectSprites(),
    controller = new AbortController(),
    texture = new CanvasTexture(document.createElement("canvas")),
    layout = atlases.worldEffectAtlasLayout(4, 16, 4),
    value: atlases.WorldEffectAtlas = {
      ...layout,
      pages: layout.pages.map((page) => ({ ...page, texture })),
      bounds: { x: 0.25, y: 0.25, width: 0.5, height: 0.5 },
    },
    waiting = deferred<atlases.WorldEffectAtlas>(),
    release = vi.fn();
  vi.spyOn(atlases, "acquireWorldEffectAtlas").mockReturnValue({
    resource: waiting.promise,
    release,
  });
  cleanups.push(() => {
    controller.abort();
    layer.dispose();
    texture.dispose();
  });
  const load = (loop = false, fitContent = false) =>
    createWorldEffectClip(
      layer,
      { image: "https://uploadthing.b-cdn.net/f/effect-test", frames: 4, speed: 50 },
      { size: 2, loop, fitContent, signal: controller.signal },
    );
  return { layer, controller, texture, value, waiting, release, load };
};

it("samples padded frame UVs, loops and backwards seeks without changing shared image state", async () => {
  const f = fixture(),
    pending = f.load();
  f.waiting.resolve(f.value);
  const clip = await pending;
  expect(clip.sprite.uv.toArray()).toEqual([0.125, 0.625, 0.25, 0.25]);
  clip.renderAt(50);
  expect(clip.sprite.uv.x).toBe(0.625);
  expect(clip.renderAt(250).finished).toBe(true);
  expect(clip.sprite.visible).toBe(false);
  clip.renderAt(0);
  expect(clip.sprite.visible).toBe(true);
  expect(clip.sprite.uv.x).toBe(0.125);
  const loop = await f.load(true);
  loop.renderAt(350);
  expect(loop.sprite.uv.toArray()).toEqual([0.625, 0.125, 0.25, 0.25]);
  loop.renderAt(350, true);
  expect(loop.sprite.uv.toArray()).toEqual([0.125, 0.625, 0.25, 0.25]);
  expect(f.texture.offset.toArray()).toEqual([0, 0]);
  expect(f.texture.repeat.toArray()).toEqual([1, 1]);
});

it("fits one stable union crop across the cycle instead of resizing each projectile frame", async () => {
  const f = fixture(),
    pending = f.load(false, true);
  f.waiting.resolve(f.value);
  const clip = await pending;
  expect(clip.sprite.uv.toArray()).toEqual([0.1875, 0.6875, 0.125, 0.125]);
  expect(clip.sprite.scale.toArray()).toEqual([2, 2, 1]);
  clip.renderAt(100);
  expect(clip.sprite.scale.toArray()).toEqual([2, 2, 1]);
});

it("releases a pending atlas on cancellation without adding a late sprite", async () => {
  const f = fixture(),
    pending = f.load();
  f.controller.abort();
  f.waiting.resolve(f.value);
  await expect(pending).rejects.toThrow();
  expect(f.layer.container.children).toHaveLength(0);
  expect(f.release).toHaveBeenCalledTimes(1);
});

it("places lit ground artwork on the physical hex and updates only its exposed feather edges", async () => {
  const f = fixture(),
    tile = createHexGrid(4, 3, 3, { x: 0, y: 0 }).toArray()[4]!;
  tile.terrace = 2;
  const pending = createWorldEffectDecal(
    f.layer,
    "https://uploadthing.b-cdn.net/f/decal-test",
    tile,
    { opacity: 0.6, feather: 0.08, signal: f.controller.signal },
  );
  const layout = atlases.worldEffectAtlasLayout(4, 4, 1);
  f.waiting.resolve({
    ...layout,
    pages: layout.pages.map((page) => ({ ...page, texture: f.texture })),
    bounds: { x: 0.25, y: 0, width: 0.5, height: 1 },
  });
  const decal = await pending,
    shape = worldEffectHex(tile);
  expect(decal.sprite.position.toArray()).toEqual([shape.x, shape.y + 0.025, shape.z]);
  expect(decal.sprite.scale.toArray()).toEqual([shape.width, shape.depth, 1]);
  expect(decal.sprite.billboard).toBe(false);
  expect(decal.sprite.lit).toBe(true);
  expect(decal.sprite.renderOrder).toBeLessThan(9);
  expect(decal.sprite.rotation.x).toBe(-Math.PI / 2);
  expect(decal.sprite.opacity).toBe(0.6);
  expect(decal.sprite.hex.toArray()).toEqual([0.08, 63]);
  expect(decal.frameRate).toBe(0);
  decal.setOuterEdges([false, false, false, false, false, false]);
  expect(decal.sprite.hex.toArray()).toEqual([0.08, 0]);
  decal.renderAt(5000);
  expect(decal.sprite.visible).toBe(true);
  decal.dispose();
  f.controller.abort();
  expect(f.release).toHaveBeenCalledTimes(1);
});
