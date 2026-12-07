import { expect, it, vi } from "bun:test";
import { BufferImageSource, type Renderer, type Sprite, Texture } from "pixi.js";
import type { CharacterCatalog } from "@/libs/characterSprites/catalog";
import {
  type CompositeCell,
  createCharacterComposites,
} from "@/libs/rendering/characterComposites";
import { createLayeredCharacter } from "@/libs/rendering/primitives/character";
import type { GameRenderer } from "@/libs/rendering/runtime";
import type { SpriteAppearance } from "@/validators/characterSprites";

it("composes real atlas buffers with the selected skin, body replacement and mirrored hex facing", async () => {
  const textures = new Map<string, Texture>();
  const image = (name: string, values: { x: number; color: number[] }[]) => {
    const pixels = new Uint8Array(128 * 128 * 4);
    for (const { x, color } of values) pixels.set(color, (63 * 128 + x) * 4);
    textures.set(
      name,
      new Texture({
        source: new BufferImageSource({ resource: pixels, width: 128, height: 128 }),
      }),
    );
    return name;
  };
  const body = image("body", [
    { x: 63, color: [240, 30, 20, 255] },
    { x: 64, color: [240, 30, 20, 255] },
  ]);
  const dark = image("body-dark", [
    { x: 63, color: [40, 50, 60, 255] },
    { x: 64, color: [40, 50, 60, 255] },
  ]);
  const bodyDepth = image("body-depth", [
    { x: 63, color: [0, 0, 161, 255] },
    { x: 64, color: [0, 0, 164, 255] },
  ]);
  const shirt = image("shirt", [{ x: 63, color: [0, 240, 0, 255] }]);
  const shirtDepth = image("shirt-depth", [{ x: 63, color: [0, 1, 65, 255] }]);
  const catalog: CharacterCatalog = {
    palettes: [{ channel: "skin", images: { black: dark } }],
    layouts: [
      {
        cell: 128,
        pixelsPerUnit: 128,
        columns: 1,
        clips: { stand: [[0], [0], [0], [0]], walk: [[0], [0], [0], [0]] },
        facings: [
          { row: 0, mirror: false },
          { row: 2, mirror: true },
          { row: 3, mirror: false },
          { row: 2, mirror: false },
          { row: 1, mirror: true },
          { row: 1, mirror: false },
        ],
      },
    ],
    designs: {
      body: {
        category: "body",
        replacementSlots: [],
        replacesBodyParts: ["torso", "hands"],
        defaultColor: "light",
        defaultEyes: "blue",
      },
      shirt: {
        category: "equipment",
        replacementSlots: ["shirt"],
        replacesBodyParts: ["torso"],
        defaultColor: "gray",
        defaultEyes: "blue",
      },
    },
    entries: {
      "body/male/light/blue": [
        {
          image: body,
          depth: bodyDepth,
          bodyRegions: true,
          palette: 0,
          z: 0,
          layout: 0,
        },
      ],
      "shirt/male/gray/blue": [
        { image: shirt, depth: shirtDepth, bodyRegions: true, z: 1, layout: 0 },
      ],
    },
  };
  const rasterizers = new Map<string, () => Uint8Array>();
  const acquire = vi.fn((key: string, _rig: unknown, rasterize: () => Uint8Array) => {
    rasterizers.set(key, rasterize);
    return { key, texture: Texture.EMPTY } as CompositeCell;
  });
  const cleanups: (() => void)[] = [];
  const game = {
    characterCatalog: catalog,
    assets: {
      texture: vi.fn(async (url: string) => {
        const texture = textures.get(url);
        if (!texture) throw Error("Unknown image");
        return texture;
      }),
    },
    signal: new AbortController().signal,
    isDisposed: () => false,
    own: (cleanup: () => void) => cleanups.push(cleanup),
    characterComposites: {
      cellSize: 128,
      pixelsPerUnit: 128,
      epoch: () => 0,
      acquire,
      release: vi.fn(),
    },
  } as unknown as GameRenderer;
  const appearance: SpriteAppearance = {
    version: 1,
    body: "male",
    layers: [
      { profile: "body", color: "black", slot: "body" },
      { profile: "shirt", color: "gray", slot: "CHEST" },
    ],
  };
  try {
    const actor = await createLayeredCharacter(game, appearance);
    const first = [...rasterizers.values()].at(-1)!();
    const pixel = (data: Uint8Array, x: number) => [
      ...data.slice((63 * 128 + x) * 4, (63 * 128 + x) * 4 + 4),
    ];
    expect(pixel(first, 63)).toEqual([0, 240, 0, 255]);
    expect(pixel(first, 64)).toEqual([40, 50, 60, 255]);
    expect(actor.sprite.children[0]?.scale.x).toBe(1 / 128);
    actor.render({ now: 100, delta: 0, reducedMotion: false }, "walk", 1, true);
    const mirrored = [...rasterizers.values()].at(-1)!();
    expect(pixel(mirrored, 63)).toEqual([40, 50, 60, 255]);
    expect(pixel(mirrored, 64)).toEqual([0, 240, 0, 255]);
    const clothedKey = acquire.mock.calls[0]![0];
    await createLayeredCharacter(game, {
      ...appearance,
      layers: [appearance.layers[0]!],
    });
    expect(acquire.mock.calls.at(-1)?.[0]).not.toBe(clothedKey);
    const bare = [...rasterizers.values()].at(-1)!();
    expect(pixel(bare, 63)).toEqual([40, 50, 60, 255]);
    expect(game.assets.texture).not.toHaveBeenCalledWith("body", 0, "nearest");
    // A standard staff import remains wearable on the native body in combat and travel.
    const standard = { ...catalog.entries["shirt/male/gray/blue"]![0]! };
    delete standard.depth;
    catalog.entries["shirt/male/gray/blue"] = [standard];
    for (const sheets of Object.values(catalog.entries))
      for (const sheet of sheets) sheet.travel = { ...sheet };
    const latestRaster = () => rasterizers.get(acquire.mock.calls.at(-1)![0])!();
    for (const mode of ["all", "travel"] as const) {
      const mixed = await createLayeredCharacter(game, appearance, mode);
      expect(mixed.layers).toHaveLength(2);
      expect(pixel(latestRaster(), 63)).toEqual([0, 240, 0, 255]);
      expect(pixel(latestRaster(), 64)).toEqual([40, 50, 60, 255]);
      mixed.render({ now: 100, delta: 0, reducedMotion: false }, "walk", 1, true);
      expect(pixel(latestRaster(), 64)).toEqual([0, 240, 0, 255]);
    }
    // Standard core artwork can coexist with a newly published native hand design.
    const nativeBody = catalog.entries["body/male/light/blue"]![0]!;
    const oldBody = { ...nativeBody, z: 10 };
    delete oldBody.depth;
    delete oldBody.bodyRegions;
    oldBody.travel = { ...oldBody, travel: undefined };
    catalog.entries["body/male/light/blue"] = [oldBody];
    catalog.designs.weapon = {
      category: "equipment",
      replacementSlots: [],
      defaultColor: "gray",
      defaultEyes: "blue",
    };
    const weapon = { image: shirt, depth: shirtDepth, z: 5, layout: 0 };
    catalog.entries["weapon/male/gray/blue"] = [{ ...weapon, travel: weapon }];
    const armed: SpriteAppearance = {
      ...appearance,
      layers: [
        appearance.layers[0]!,
        { profile: "weapon", color: "gray", slot: "HAND_1" },
      ],
    };
    for (const mode of ["all", "travel"] as const) {
      const mixed = await createLayeredCharacter(game, armed, mode);
      expect(pixel(latestRaster(), 63)).toEqual([0, 240, 0, 255]);
      expect(pixel(latestRaster(), 64)).toEqual([40, 50, 60, 255]);
      mixed.render({ now: 100, delta: 0, reducedMotion: false }, "walk", 1, true);
      expect(pixel(latestRaster(), 64)).toEqual([0, 240, 0, 255]);
    }
    catalog.entries["body/male/light/blue"] = [nativeBody];
    catalog.layouts[0] = {
      ...catalog.layouts[0]!,
      pixelsPerUnit: 100,
      ground: { x: 64, y: 105 },
    };
    game.characterComposites!.pixelsPerUnit = 100;
    const calibrated = await createLayeredCharacter(game, appearance);
    expect(calibrated.layers[0]?.sprite.y).toBeCloseTo(0.0275);
    expect(calibrated.layers[0]?.sprite.scale.y).toBe(1 / 100);
    expect(calibrated.sprite.children[0]?.scale.y).toBe(1 / 100);
    const shifted = [...rasterizers.values()].at(-1)!();
    expect([...shifted.slice((66 * 128 + 63) * 4, (66 * 128 + 63) * 4 + 4)]).toEqual([
      0, 240, 0, 255,
    ]);
  } finally {
    for (const cleanup of cleanups) cleanup();
    for (const texture of textures.values()) texture.destroy(true);
  }
});

it("shares intensity textures across colours while keeping distinct cached poses and ignoring preview manifests", async () => {
  const source = new Uint8Array(128 * 128 * 4);
  const distance = new Uint8Array(source.length);
  source.set([128, 0, 0, 255], (63 * 128 + 63) * 4);
  distance.set([0, 1, 0, 255], (63 * 128 + 63) * 4);
  const colour = new Texture({
    source: new BufferImageSource({ resource: source, width: 128, height: 128 }),
  });
  const depth = new Texture({
    source: new BufferImageSource({ resource: distance, width: 128, height: 128 }),
  });
  const atlas = {
    image: "intensity",
    depth: "depth",
    palette: 0,
    z: 1,
    layout: 0,
    intensityTint: [1, 0, 0] as [number, number, number],
  };
  const catalog: CharacterCatalog = {
    entries: { "body/male/light/blue": [atlas] },
    palettes: [
      {
        channel: "skin",
        images: { light: "intensity", black: "intensity" },
        intensityTints: { light: [1, 0.25, 0], black: [0, 0.25, 1] },
      },
    ],
    layouts: [
      {
        cell: 128,
        columns: 1,
        pixelsPerUnit: 128,
        clips: { stand: [[0], [0], [0], [0]] },
      },
    ],
    designs: {
      body: {
        category: "body",
        replacementSlots: [],
        defaultColor: "light",
        defaultEyes: "blue",
        preview: {
          source: "0".repeat(64),
          index: "https://uploadthing.b-cdn.net/f/preview-unused",
        },
      },
    },
  };
  const paints = new Map<string, Uint8Array>();
  const cleanups: (() => void)[] = [];
  const game = {
    characterCatalog: catalog,
    signal: new AbortController().signal,
    isDisposed: () => false,
    own: (cleanup: () => void) => cleanups.push(cleanup),
    assets: {
      texture: vi.fn(async (url: string) => (url === "intensity" ? colour : depth)),
    },
    characterComposites: {
      cellSize: 128,
      pixelsPerUnit: 128,
      epoch: () => 0,
      release: vi.fn(),
      acquire: (key: string, _rig: unknown, rasterize: () => Uint8Array) => {
        paints.set(key, rasterize());
        return { key, texture: Texture.EMPTY } as CompositeCell;
      },
    },
  } as unknown as GameRenderer;
  const fetch = vi.spyOn(globalThis, "fetch");
  try {
    for (const color of ["light", "black"])
      await createLayeredCharacter(game, {
        version: 1,
        body: "male",
        layers: [{ profile: "body", slot: "body", color }],
      });
    expect(paints.size).toBe(2);
    const pixels = [...paints.values()].map((bytes) => [
      ...bytes.slice((63 * 128 + 63) * 4, (63 * 128 + 63) * 4 + 4),
    ]);
    expect(pixels).toEqual([
      [255, 137, 0, 255],
      [0, 137, 255, 255],
    ]);
    expect(fetch).not.toHaveBeenCalled();
  } finally {
    fetch.mockRestore();
    for (const cleanup of cleanups) cleanup();
    colour.destroy(true);
    depth.destroy(true);
  }
});

it("keeps showing the previous composited pose until the compositor draws the next one", async () => {
  // Two frames side by side: standing, then walking.
  const pixels = new Uint8Array(256 * 128 * 4);
  pixels.set([128, 0, 0, 255], (63 * 256 + 63) * 4);
  pixels.set([0, 128, 0, 255], (63 * 256 + 191) * 4);
  const colour = new Texture({
    source: new BufferImageSource({ resource: pixels, width: 256, height: 128 }),
  });
  const depth = new Texture({
    source: new BufferImageSource({
      resource: pixels.slice(),
      width: 256,
      height: 128,
    }),
  });
  const sheet = { image: "colour", depth: "depth", z: 1, layout: 0 };
  const catalog: CharacterCatalog = {
    entries: { "body/male/light/blue": [{ ...sheet, travel: sheet }] },
    palettes: [],
    layouts: [
      {
        cell: 128,
        columns: 2,
        pixelsPerUnit: 128,
        clips: { stand: [[0], [0], [0], [0]], walk: [[1], [1], [1], [1]] },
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
  };
  const composites = createCharacterComposites(
    { render: vi.fn() } as unknown as Renderer,
    { cellSize: 128, pixelsPerUnit: 128, pageSize: 256 },
  );
  const cleanups: (() => void)[] = [];
  const game = {
    characterCatalog: catalog,
    signal: new AbortController().signal,
    isDisposed: () => false,
    own: (cleanup: () => void) => cleanups.push(cleanup),
    assets: {
      texture: vi.fn(async (url: string) => (url === "colour" ? colour : depth)),
    },
    characterComposites: composites,
  } as unknown as GameRenderer;
  try {
    const actor = await createLayeredCharacter(game, {
      version: 1,
      body: "male",
      layers: [{ profile: "body", slot: "body", color: "light" }],
    });
    const body = actor.sprite.children[0] as Sprite;
    // A new figure stays empty rather than showing whatever its cell held before.
    expect(body.texture).toBe(Texture.EMPTY);
    composites.flush();
    const standing = body.texture;
    expect(standing).not.toBe(Texture.EMPTY);
    expect(actor.render({ now: 0, delta: 0, reducedMotion: true }, "walk")).toBe(true);
    expect(composites.stats().frames).toBe(2);
    expect(body.texture).toBe(standing);
    composites.flush();
    expect(body.texture).not.toBe(standing);
    expect(composites.stats().idle).toBe(1);
  } finally {
    for (const cleanup of cleanups) cleanup();
    composites.destroy();
    colour.destroy(true);
    depth.destroy(true);
  }
});
