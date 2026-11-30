import { expect, it, vi } from "bun:test";
import { Texture } from "pixi.js";
import type { CharacterCatalog } from "@/libs/characterSprites/catalog";
import { acquireCharacterAtlas } from "@/libs/rendering/characterTextures";
import { createLayeredCharacter } from "@/libs/rendering/primitives/character";
import type { GameRenderer } from "@/libs/rendering/runtime";

const bytes = Buffer.from(
  "434852330200000002000000040000005a0000000200789c6364686868e0572c166111966264626601001b5e0274",
  "hex",
);

it("shares source downloads and depth across dyed gameplay, preview and movement actors", async () => {
  const previous = globalThis.fetch;
  let requests = 0;
  globalThis.fetch = (async () => {
    requests++;
    return new Response(bytes);
  }) as typeof fetch;
  const image = `https://uploadthing.b-cdn.net/f/actor-${crypto.randomUUID()}.bin`;
  const material = { reference: 0.21586050011389926 };
  const atlas = (intensityTint: [number, number, number]) => ({
    image,
    depth: image,
    fourTone: material,
    intensityTint,
    layout: 0,
    z: 1,
    bodyRegions: true,
  });
  const red = atlas([1, 0, 0]),
    blue = atlas([0, 0, 1]);
  const catalog: CharacterCatalog = {
    layouts: [
      {
        cell: 32,
        pixelsPerUnit: 32,
        columns: 1,
        clips: { stand: [[0], [0], [0], [0]], walk: [[0], [0], [0], [0]] },
        cells: [{ x: 0, y: 0, trim: { x: 15, y: 15, width: 2, height: 2 } }],
      },
    ],
    designs: {
      body: {
        category: "body",
        replacementSlots: [],
        defaultColor: "light",
        defaultEyes: "blue",
      },
    },
    entries: {
      "body/male/light/blue": [{ ...red, travel: red }],
      "body/female/light/blue": [{ ...blue, travel: blue }],
    },
  };
  const cleanups: (() => void)[] = [],
    rasters: Uint8Array[] = [],
    keys: string[] = [];
  const game = {
    characterCatalog: catalog,
    signal: new AbortController().signal,
    isDisposed: () => false,
    assets: {
      texture: () => {
        throw Error("A character container must not be loaded as an image");
      },
    },
    own: (dispose: () => void) => cleanups.push(dispose),
    characterComposites: {
      cellSize: 32,
      pixelsPerUnit: 32,
      epoch: () => 0,
      release: vi.fn(),
      acquire: (key: string, _rig: unknown, rasterize: () => Uint8Array) => {
        keys.push(key);
        rasters.push(rasterize());
        return { key, texture: Texture.EMPTY };
      },
    },
  } as unknown as GameRenderer;
  const leases = [acquireCharacterAtlas(red), acquireCharacterAtlas(blue)];
  try {
    const [a, b] = await Promise.all(leases.map((lease) => lease.resource));
    if (!a || !b) throw new Error("Both character palettes must load");
    expect(a.depthTexture).toBe(b.depthTexture);
    expect(a.texture).not.toBe(b.texture);
    await createLayeredCharacter(game, {
      version: 1,
      body: "male",
      layers: [{ profile: "body", color: "light" }],
    });
    await createLayeredCharacter(
      game,
      { version: 1, body: "female", layers: [{ profile: "body", color: "light" }] },
      "travel",
    );
    expect(requests).toBe(1);
    expect(keys[0]).not.toBe(keys[1]);
    const center = (15 * 32 + 15) * 4;
    expect(rasters[0]![center]).toBeGreaterThan(0);
    expect(rasters[0]![center + 2]).toBe(0);
    expect(rasters[1]![center]).toBe(0);
    expect(rasters[1]![center + 2]).toBeGreaterThan(0);
    expect(rasters[0]![(14 * 32 + 15) * 4 + 3]).toBe(255);
    leases[0]!.release();
    expect(b.texture.destroyed).toBe(false);
  } finally {
    for (const dispose of cleanups.reverse()) dispose();
    for (const lease of leases) lease.release();
    globalThis.fetch = previous;
  }
});
