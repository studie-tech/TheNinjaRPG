import { afterEach, expect, it, vi } from "bun:test";
import {
  buildCharacterCatalog,
  type CharacterCatalog,
  mergeCharacterCatalogs,
  spriteLayerSheets,
} from "@/libs/characterSprites/catalog";
import { characterArtworkFingerprint } from "@/libs/characterSprites/media";
import { loadCharacterPreviewCatalog } from "@/libs/characterSprites/previewAssets";
import {
  packCharacterCatalog,
  unpackCharacterCatalog,
} from "@/libs/characterSprites/transport";
import type { CharacterPreviewManifest } from "@/validators/characterPreview";
import type { SpriteAppearance } from "@/validators/characterSprites";
import { characterAssets } from "../../setup/characterSprites";
import { deferred } from "../../setup/deferred";

afterEach(() => vi.restoreAllMocks());
let counter = 0;
const appearance: SpriteAppearance = {
  version: 1,
  body: "male",
  layers: [{ profile: "body", color: "light", slot: "body" }],
};
const fixture = async () => {
  const base = buildCharacterCatalog([
    characterAssets.find((asset) => asset.id === "body")!,
  ]);
  const source = await characterArtworkFingerprint(base, "body");
  const url = `https://uploadthing.b-cdn.net/f/preview-test-${++counter}`;
  const { preview: _preview, ...metadata } = base.designs.body!;
  const atlas = {
    image: "https://uploadthing.b-cdn.net/f/intensity",
    depth: "https://uploadthing.b-cdn.net/f/depth",
    z: 1,
    layout: 0,
    intensityTint: [1, 0.5, 0.2] as [number, number, number],
  };
  const detailed: CharacterCatalog = {
    designs: { body: metadata },
    palettes: [],
    entries: Object.fromEntries(
      Object.keys(base.entries).map((key) => [key, [{ ...atlas, travel: atlas }]]),
    ),
    layouts: [
      {
        cell: 640,
        columns: 1,
        pixelsPerUnit: 128000 / 381,
        ground: { x: 320, y: 320 + 52480 / 381 },
        cells: [{ x: 1, y: 1, trim: { x: 320, y: 320, width: 1, height: 1 } }],
        clips: { idle: [[0], [0], [0], [0]] },
      },
    ],
  };
  const manifest: CharacterPreviewManifest = {
    version: 1,
    profile: "body",
    source,
    revision: "f".repeat(64),
    animation: "idle",
    catalog: packCharacterCatalog(detailed),
  };
  base.designs.body = { ...metadata, preview: { source, index: `${url}-index` } };
  const index = {
    version: 1,
    profile: "body",
    source,
    revision: manifest.revision,
    clips: { idle: url },
  };
  return { base, manifest, url, index };
};

it("fingerprints visual definitions identically across transport and ignores preview pointers", async () => {
  const { base } = await fixture();
  const restored = unpackCharacterCatalog(
    JSON.parse(JSON.stringify(packCharacterCatalog(base))),
  );
  expect(await characterArtworkFingerprint(restored, "body")).toBe(
    await characterArtworkFingerprint(base, "body"),
  );
});

it("rejects missing movement companions without caching an invisible preview", async () => {
  const { base, manifest, index } = await fixture();
  const original = manifest.catalog;
  const damaged = unpackCharacterCatalog(structuredClone(original));
  for (const sheets of Object.values(damaged.entries))
    for (const sheet of sheets) delete sheet.travel;
  manifest.catalog = packCharacterCatalog(damaged);
  vi.spyOn(globalThis, "fetch").mockImplementation(
    async (input) =>
      new Response(JSON.stringify(String(input).endsWith("-index") ? index : manifest)),
  );
  await expect(
    loadCharacterPreviewCatalog(base, appearance, "idle", new AbortController().signal),
  ).rejects.toThrow("Movement previews require matching movement artwork");
  manifest.catalog = original;
  const catalog = await loadCharacterPreviewCatalog(
    base,
    appearance,
    "idle",
    new AbortController().signal,
  );
  expect(
    spriteLayerSheets(catalog, appearance, appearance.layers[0]!, "travel"),
  ).not.toHaveLength(0);
});

it("requests only the chosen immutable clip and retains native colour decoding metadata", async () => {
  const { base, manifest, url, index } = await fixture();
  const fetch = vi
    .spyOn(globalThis, "fetch")
    .mockImplementation(
      async (input) =>
        new Response(
          JSON.stringify(String(input).endsWith("-index") ? index : manifest),
        ),
    );
  const catalog = await loadCharacterPreviewCatalog(
    base,
    appearance,
    "idle",
    new AbortController().signal,
  );
  expect(fetch).toHaveBeenCalledTimes(2);
  expect(fetch.mock.calls[0]?.[0]).toBe(`${url}-index`);
  expect(fetch.mock.calls[1]?.[0]).toBe(url);
  const [sheet] = spriteLayerSheets(
    catalog,
    appearance,
    appearance.layers[0]!,
    "travel",
  );
  expect(catalog.layouts[sheet!.layout]!.cell).toBe(640);
  expect(sheet!.intensityTint).toEqual([1, 0.5, 0.2]);
  await loadCharacterPreviewCatalog(
    base,
    appearance,
    "idle",
    new AbortController().signal,
  );
  expect(fetch).toHaveBeenCalledTimes(2);
  expect(
    await loadCharacterPreviewCatalog(
      base,
      appearance,
      "slash",
      new AbortController().signal,
    ),
  ).toBe(base);
  expect(fetch).toHaveBeenCalledTimes(2);
});

it("retains edited gameplay artwork when its preview fingerprint no longer matches", async () => {
  const { base } = await fixture();
  const changed = {
    ...base,
    layouts: base.layouts.map((layout) => ({ ...layout, pixelsPerUnit: 100 })),
  };
  const fetch = vi.spyOn(globalThis, "fetch");
  expect(
    await loadCharacterPreviewCatalog(
      changed,
      appearance,
      "idle",
      new AbortController().signal,
    ),
  ).toBe(changed);
  expect(fetch).not.toHaveBeenCalled();
});

it("supports the same source under a standalone editor or thumbnail alias", async () => {
  const { base, manifest, index } = await fixture();
  const alias: CharacterCatalog = {
    ...base,
    designs: { draft: base.designs.body! },
    entries: Object.fromEntries(
      Object.entries(base.entries).map(([key, value]) => [
        `draft/${key.slice(5)}`,
        value,
      ]),
    ),
  };
  vi.spyOn(globalThis, "fetch").mockImplementation(
    async (input) =>
      new Response(JSON.stringify(String(input).endsWith("-index") ? index : manifest)),
  );
  const look = {
    ...appearance,
    layers: [{ ...appearance.layers[0]!, profile: "draft" }],
  };
  const catalog = await loadCharacterPreviewCatalog(
    alias,
    look,
    "idle",
    new AbortController().signal,
  );
  const [sheet] = spriteLayerSheets(catalog, look, look.layers[0]!, "travel");
  expect(catalog.layouts[sheet!.layout]!.cell).toBe(640);
});

it("does not retain a failed manifest or an aborted request", async () => {
  const { base, manifest, index } = await fixture();
  const fetch = vi
    .spyOn(globalThis, "fetch")
    .mockResolvedValueOnce(new Response("{}"))
    .mockImplementation(
      async (input) =>
        new Response(
          JSON.stringify(String(input).endsWith("-index") ? index : manifest),
        ),
    );
  await expect(
    loadCharacterPreviewCatalog(base, appearance, "idle", new AbortController().signal),
  ).rejects.toThrow();
  await loadCharacterPreviewCatalog(
    base,
    appearance,
    "idle",
    new AbortController().signal,
  );
  expect(fetch).toHaveBeenCalledTimes(3);
  const next = await fixture();
  const controller = new AbortController();
  controller.abort();
  await expect(
    loadCharacterPreviewCatalog(next.base, appearance, "idle", controller.signal),
  ).rejects.toThrow();
  expect(fetch).toHaveBeenCalledTimes(3);
});

it("does not fetch replaced body layers or preload another animation", async () => {
  const { base, manifest, url, index } = await fixture();
  const catalog = {
    ...base,
    designs: {
      ...base.designs,
      replacement: { ...base.designs.body!, replacementSlots: ["body" as const] },
    },
    entries: {
      ...base.entries,
      ...Object.fromEntries(
        Object.entries(base.entries).map(([key, value]) => [
          `replacement/${key.slice(5)}`,
          value,
        ]),
      ),
    },
  };
  const source = await characterArtworkFingerprint(catalog, "replacement");
  catalog.designs.replacement.preview = {
    source,
    index: `${url}-replacement-index`,
  };
  const replacementManifest = {
    ...manifest,
    source,
    catalog: {
      ...manifest.catalog,
      designs: {
        body: { ...manifest.catalog.designs.body!, replacementSlots: ["body"] },
      },
    },
  };
  const fetch = vi
    .spyOn(globalThis, "fetch")
    .mockImplementation(
      async (input) =>
        new Response(
          JSON.stringify(
            String(input).endsWith("-index")
              ? { ...index, source, clips: { idle: `${url}-replacement` } }
              : replacementManifest,
          ),
        ),
    );
  const first = await loadCharacterPreviewCatalog(
    catalog,
    {
      ...appearance,
      layers: [
        ...appearance.layers,
        { profile: "replacement", color: "light", slot: "equipment" },
      ],
    },
    "idle",
    new AbortController().signal,
  );
  expect(fetch).toHaveBeenCalledTimes(2);
  expect(fetch.mock.calls[0]?.[0]).toBe(`${url}-replacement-index`);
  expect(fetch.mock.calls[1]?.[0]).toBe(`${url}-replacement`);
  fetch.mockImplementation(async (input) =>
    Response.json(String(input).endsWith("-index") ? index : manifest),
  );
  const unhidden = await loadCharacterPreviewCatalog(
    catalog,
    {
      ...appearance,
      layers: [
        ...appearance.layers,
        { profile: "replacement", color: "light", slot: "body" },
      ],
    },
    "idle",
    new AbortController().signal,
  );
  expect(unhidden).not.toBe(first);
  expect(fetch).toHaveBeenCalledTimes(4);
});

it("shares concurrent CDN reads without cancelling another preview and reuses validated clips across gender and dye changes", async () => {
  const { base, manifest, index } = await fixture();
  const response = deferred<Response>();
  const fetch = vi
    .spyOn(globalThis, "fetch")
    .mockImplementation(async (input) =>
      String(input).endsWith("-index") ? response.promise : Response.json(manifest),
    );
  const controller = new AbortController();
  const cancelled = loadCharacterPreviewCatalog(
    base,
    appearance,
    "idle",
    controller.signal,
  ).catch((cause: unknown) => cause);
  const retained = loadCharacterPreviewCatalog(
    base,
    appearance,
    "idle",
    new AbortController().signal,
  );
  await new Promise((resolve) => setTimeout(resolve, 0));
  expect(fetch).toHaveBeenCalledTimes(1);
  controller.abort();
  expect(await cancelled).toBeInstanceOf(DOMException);
  response.resolve(Response.json(index));
  const first = await retained;
  expect(fetch).toHaveBeenCalledTimes(2);
  const female = await loadCharacterPreviewCatalog(
    base,
    {
      ...appearance,
      body: "female",
      layers: [{ ...appearance.layers[0]!, color: "black" }],
    },
    "idle",
    new AbortController().signal,
  );
  expect(female).toBe(first);
  expect(
    spriteLayerSheets(
      female,
      { ...appearance, body: "female" },
      appearance.layers[0]!,
      "travel",
    )[0]?.depth,
  ).toBe("https://uploadthing.b-cdn.net/f/depth");
  expect(fetch).toHaveBeenCalledTimes(2);
});

it("keeps unrelated staff-library definitions out of a detailed portrait", async () => {
  const { base, manifest, index } = await fixture();
  const library = mergeCharacterCatalogs([
    buildCharacterCatalog(characterAssets),
    base,
  ]);
  vi.spyOn(globalThis, "fetch").mockImplementation(async (input) =>
    Response.json(String(input).endsWith("-index") ? index : manifest),
  );
  const detailed = await loadCharacterPreviewCatalog(
    library,
    appearance,
    "idle",
    new AbortController().signal,
  );
  expect(Object.keys(library.designs)).toHaveLength(characterAssets.length);
  expect(Object.keys(detailed.designs)).toEqual(["body"]);
  expect(Object.keys(detailed.entries).every((key) => key.startsWith("body/"))).toBe(
    true,
  );
  expect(detailed.layouts.length).toBeLessThan(library.layouts.length);
});
