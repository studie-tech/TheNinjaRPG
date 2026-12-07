import { expect, it, vi } from "bun:test";
import { deflateSync, inflateSync } from "node:zlib";
import { characterAtlasResources } from "@/libs/characterSprites/atlases";
import {
  buildCharacterCatalog,
  spriteLayerSheets,
} from "@/libs/characterSprites/catalog";
import {
  acquireCharacterMedia,
  shadeCharacterMedia,
} from "@/libs/characterSprites/characterMedia";
import { decodeCharacterMedia } from "@/libs/characterSprites/characterMediaDecode";
import { readCharacterMediaJson } from "@/libs/characterSprites/media";
import {
  packCharacterCatalog,
  unpackCharacterCatalog,
} from "@/libs/characterSprites/transport";
import { serveBundledMedia } from "@/utils/image";
import { characterConfigValidator } from "@/validators/characterAsset";

const narrow = Buffer.from(
  "434852330200000002000000040000005a0000000200789c6364686868e0572c166111966264626601001b5e0274",
  "hex",
);
const wide = Buffer.from(
  "434852330200000002000000040000005a0000008200789cf3666818ee805fb1588445588a914187919981850100979371e9",
  "hex",
);
const material = {
  reference: 0.21586050011389926,
};

it("keeps detailed painted RGB palettes lossless and releases their unused depth", async () => {
  const colors = 50000;
  const header = Buffer.alloc(22);
  header.write("CHR3");
  header.writeUInt32LE(1, 4);
  header.writeUInt32LE(1, 8);
  header.writeUInt32LE(1, 12);
  header.writeUInt32LE(1, 16);
  header[20] = 128 | 64;
  header[21] = 1;
  const payload = Buffer.alloc(2 + colors * 3 + 4);
  payload.writeUInt16LE(colors);
  payload.set([100, 150, 200], 2 + (colors - 1) * 3);
  payload.set([1, 0, colors & 255, colors >> 8], 2 + colors * 3);
  const bytes = Buffer.concat([header, deflateSync(payload)]);
  const decoded = await decodeCharacterMedia(bytes);
  const painted = {
    reference: 0.25,
    original: true as const,
    channels: "~0:49999,8:1",
  };
  expect(decoded.bands).toBe(1);
  expect([...shadeCharacterMedia(decoded, painted)]).toEqual([100, 150, 200, 255]);
  expect([
    ...shadeCharacterMedia(decoded, { ...painted, tints: { fur: [0.4, 0.02, 0.01] } }),
  ]).not.toEqual([100, 150, 200, 255]);
  expect(() => shadeCharacterMedia(decoded, material)).toThrow("original palette");
  const fetcher = vi
    .spyOn(globalThis, "fetch")
    .mockImplementation(async () => new Response(bytes));
  const lease = acquireCharacterMedia(
    `https://uploadthing.b-cdn.net/f/painted-${crypto.randomUUID()}.bin`,
    true,
  );
  try {
    expect((await lease.resource).depth.byteLength).toBe(0);
    expect([...shadeCharacterMedia(await lease.resource, painted)]).toEqual([
      100, 150, 200, 255,
    ]);
  } finally {
    lease.release();
    fetcher.mockRestore();
  }
});

it("loads artwork and shared manifests without static AbortSignal helpers or native decompression", async () => {
  const native = globalThis.DecompressionStream;
  const timeout = vi
    .spyOn(AbortSignal, "timeout")
    .mockImplementation(undefined as never);
  const any = vi.spyOn(AbortSignal, "any").mockImplementation(undefined as never);
  Object.defineProperty(AbortSignal, "timeout", {
    configurable: true,
    value: undefined,
  });
  Object.defineProperty(AbortSignal, "any", { configurable: true, value: undefined });
  const fetch = vi
    .spyOn(globalThis, "fetch")
    .mockImplementation(
      async (input) =>
        new Response(
          String(input).endsWith(".bin") ? narrow : JSON.stringify({ ready: true }),
        ),
    );
  Object.defineProperty(globalThis, "DecompressionStream", {
    configurable: true,
    value: undefined,
  });
  const lease = acquireCharacterMedia(
    `https://uploadthing.b-cdn.net/f/compatible-${crypto.randomUUID()}.bin`,
  );
  try {
    expect((await lease.resource).indexes).toEqual(new Uint8Array([1, 2, 3, 4]));
    expect(
      await readCharacterMediaJson(
        `https://uploadthing.b-cdn.net/f/compatible-${crypto.randomUUID()}.json`,
        new AbortController().signal,
      ),
    ).toEqual({ ready: true });
    expect(fetch).toHaveBeenCalledTimes(2);
  } finally {
    lease.release();
    fetch.mockRestore();
    timeout.mockRestore();
    any.mockRestore();
    Object.defineProperty(globalThis, "DecompressionStream", {
      configurable: true,
      value: native,
    });
  }
});

it("uses bundled artwork in standalone mini-games while validating the original CDN key", async () => {
  const original = globalThis.fetch;
  const url = `https://uploadthing.b-cdn.net/f/portal-${crypto.randomUUID()}.bin`;
  const requests: string[] = [];
  serveBundledMedia(new Map([[url, "assets/character.bin"]]));
  globalThis.fetch = (async (input) => {
    requests.push(String(input));
    return new Response(narrow);
  }) as typeof fetch;
  const lease = acquireCharacterMedia(url);
  try {
    expect((await lease.resource).indexes).toEqual(new Uint8Array([1, 2, 3, 4]));
    expect(requests).toEqual(["assets/character.bin"]);
  } finally {
    lease.release();
    serveBundledMedia(null);
    globalThis.fetch = original;
  }
});

it("restores exact camera distances, body-region bits and 8/16-bit material shade IDs", async () => {
  const a = await decodeCharacterMedia(narrow),
    b = await decodeCharacterMedia(wide);
  expect(a.width).toBe(2);
  expect(a.height).toBe(2);
  expect([...a.depth]).toEqual([
    0, 6, 65, 255, 0, 6, 98, 255, 0, 5, 163, 255, 0, 6, 151, 255,
  ]);
  expect(b.depth).toEqual(a.depth);
  expect([...a.indexes]).toEqual([1, 2, 3, 4]);
  expect([...b.indexes]).toEqual([1, 300, 3, 4]);
  expect(a.indexes).toBeInstanceOf(Uint8Array);
  expect(b.indexes).toBeInstanceOf(Uint16Array);
});

it("decodes the same materials on supported browsers without native decompression", async () => {
  const native = globalThis.DecompressionStream;
  const expected = await decodeCharacterMedia(wide);
  try {
    Object.defineProperty(globalThis, "DecompressionStream", {
      configurable: true,
      value: undefined,
    });
    const actual = await decodeCharacterMedia(wide);
    expect(actual.depth).toEqual(expected.depth);
    expect(actual.indexes).toEqual(expected.indexes);
    const header = Buffer.from(narrow.subarray(0, 22));
    await expect(
      decodeCharacterMedia(
        Buffer.concat([
          header,
          deflateSync(
            Buffer.concat([Buffer.from([1, 0, 128, 128, 128]), Buffer.alloc(1000)]),
          ),
        ]),
      ),
    ).rejects.toThrow("expands");
  } finally {
    Object.defineProperty(globalThis, "DecompressionStream", {
      configurable: true,
      value: native,
    });
  }
});

it("changes dye ramps without mutating shade IDs, depth, silhouettes or fixed material colours", async () => {
  const source = await decodeCharacterMedia(narrow),
    before = source.depth.slice();
  const red = shadeCharacterMedia(source, material, [1, 0, 0]),
    blue = shadeCharacterMedia(source, material, [0, 0, 1]);
  for (let i = 0; i < 4; i++) {
    expect(red[i * 4]).toBeGreaterThan(0);
    expect(red[i * 4 + 2]).toBe(0);
    expect(blue[i * 4]).toBe(0);
    expect(blue[i * 4 + 2]).toBeGreaterThan(0);
    expect(red[i * 4 + 3]).toBe(blue[i * 4 + 3]);
  }
  expect(source.depth).toEqual(before);
  expect([...source.indexes]).toEqual([1, 2, 3, 4]);
  const fixed = shadeCharacterMedia(source, material);
  expect(fixed[0]).toBeGreaterThan(0);
  expect(fixed[1]).toBeGreaterThan(0);
  expect(() =>
    shadeCharacterMedia(
      { ...source, indexes: new Uint16Array([5, 1, 1, 1]) },
      material,
    ),
  ).toThrow("outside");
});

it("rejects oversized headers, expansion bombs, missing shades, invalid depth and trailing payloads", async () => {
  const header = Buffer.from(narrow.subarray(0, 22)),
    body = inflateSync(narrow.subarray(22));
  const replace = (data: Uint8Array) => Buffer.concat([header, deflateSync(data)]);
  const tooLarge = Buffer.from(narrow);
  tooLarge.writeUInt32LE(4096, 4);
  await expect(decodeCharacterMedia(tooLarge)).rejects.toThrow("dimensions");
  await expect(
    decodeCharacterMedia(
      replace(Buffer.concat([Buffer.from([1, 0, 128, 128, 128]), Buffer.alloc(1000)])),
    ),
  ).rejects.toThrow("expands");
  const missing = Buffer.from(body);
  missing[missing.length - 1] = 0;
  await expect(decodeCharacterMedia(replace(missing))).rejects.toThrow("missing");
  await expect(
    decodeCharacterMedia(replace(Buffer.concat([body, Buffer.from([1])]))),
  ).rejects.toThrow();
  const depth = Buffer.from(body);
  depth[8] = 255;
  await expect(decodeCharacterMedia(replace(depth))).rejects.toThrow();
});

it("shares one immutable download between independent leases and keeps the remaining reader usable", async () => {
  const previous = globalThis.fetch;
  let calls = 0,
    finish!: (value: Response) => void;
  globalThis.fetch = (() => {
    calls++;
    return new Promise<Response>((resolve) => {
      finish = resolve;
    });
  }) as typeof fetch;
  const url = `https://uploadthing.b-cdn.net/f/test-${crypto.randomUUID()}.bin`;
  const a = acquireCharacterMedia(url),
    b = acquireCharacterMedia(url);
  try {
    a.release();
    await Promise.resolve();
    await Promise.resolve();
    finish(new Response(narrow));
    const [first, second] = await Promise.all([a.resource, b.resource]);
    expect(calls).toBe(1);
    expect(first).toBe(second);
    expect([...second.indexes]).toEqual([1, 2, 3, 4]);
  } finally {
    a.release();
    b.release();
    globalThis.fetch = previous;
  }
});

it("preserves the shared container and independent skin ramps through catalog transport and validation", () => {
  const image = "https://uploadthing.b-cdn.net/f/shade-fixture.bin";
  const layout = {
    cell: 32 as const,
    columns: 1,
    clips: { stand: [[0], [0], [0], [0]], walk: [[0], [0], [0], [0]] },
  };
  const atlas = {
    image,
    depth: image,
    fourTone: material,
    intensityTint: [1, 0, 0] as [number, number, number],
    z: 1,
    layout,
    bodyRegions: true,
    palette: {
      channel: "skin" as const,
      images: { light: image, black: image },
      intensityTints: {
        light: [1, 0, 0] as [number, number, number],
        black: [0, 0, 1] as [number, number, number],
      },
    },
  };
  const sheet = { ...atlas, travel: { ...atlas, offhand: atlas }, offhand: atlas };
  const config = characterConfigValidator.parse({
    version: 2,
    category: "body",
    replacementSlots: [],
    defaultColor: "light",
    defaultEyes: "blue",
    variants: { "male/light/blue": [sheet], "female/light/blue": [sheet] },
  });
  const catalog = unpackCharacterCatalog(
    packCharacterCatalog(
      buildCharacterCatalog([{ id: "body", characterConfig: config }]),
    ),
  );
  for (const body of ["male", "female"] as const)
    for (const mode of ["all", "travel"] as const) {
      const layer = { profile: "body", color: "black" },
        appearance = { version: 1 as const, body, layers: [layer] };
      const selected = spriteLayerSheets(catalog, appearance, layer, mode)[0]!;
      expect(selected.image).toBe(image);
      expect(selected.depth).toBe(image);
      expect(selected.intensityTint).toEqual([0, 0, 1]);
      expect(selected.offhand?.intensityTint).toEqual([0, 0, 1]);
      expect(selected.fourTone).toEqual(material);
    }
  expect(characterAtlasResources(config)).toHaveLength(1);
  expect(
    characterConfigValidator.safeParse({
      ...config,
      variants: {
        ...config.variants,
        "male/light/blue": [
          { ...sheet, depth: "https://uploadthing.b-cdn.net/f/other.bin" },
        ],
      },
    }).success,
  ).toBe(false);
});
