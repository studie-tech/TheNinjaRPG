import { afterEach, expect, it, vi } from "bun:test";
import {
  buildCharacterCatalog,
  spriteLayerSheets,
} from "@/libs/characterSprites/catalog";
import { loadCharacterMapCatalog } from "@/libs/characterSprites/mapAssets";
import { characterArtworkFingerprint } from "@/libs/characterSprites/media";
import {
  packCharacterCatalog,
  unpackCharacterCatalog,
} from "@/libs/characterSprites/transport";
import {
  type CharacterAssetSheet,
  characterConfigValidator,
} from "@/validators/characterAsset";
import { characterMapManifestValidator } from "@/validators/characterMap";
import type { SpriteAppearance } from "@/validators/characterSprites";
import { characterAssets } from "../../setup/characterSprites";

const url = (name: string) => `https://uploadthing.b-cdn.net/f/${name}`;
const atlas = (name: string, factor = 1) => ({
  image: url(`${name}-color`),
  depth: url(`${name}-depth`),
  z: 3,
  bodyRegions: true,
  layout: {
    cell: 256 * factor,
    columns: 1,
    pixelsPerUnit: 128 * factor,
    ground: { x: 128 * factor, y: 192 * factor },
    clips: { stand: [[0], [0], [0], [0]], walk: [[0], [0], [0], [0]] },
  },
  palette: { channel: "skin" as const, images: { light: url(`${name}-skin`) } },
});
const fixture = async (id: string, fourTone?: CharacterAssetSheet["fourTone"]) => {
  const sheets = (factor = 1) => {
    const material = (name: string) => {
      const source = atlas(name, factor);
      if (!fourTone) return source;
      const image = url(`${name}.bin`);
      return {
        ...source,
        image,
        depth: image,
        fourTone,
        palette: { ...source.palette, images: { light: image } },
      };
    };
    const a = {
      ...material(id + factor),
      offhand: material(id + factor + "left"),
    };
    return [{ ...a, part: "skin", component: "coat", travel: a }];
  };
  const config = characterConfigValidator.parse({
    ...characterAssets[0]!.characterConfig,
    category: "equipment",
    replacementSlots: [],
    preview: undefined,
    map: undefined,
    defaultColor: "gray",
    defaultEyes: "blue",
    ...(fourTone?.channels ? { materialPalette: { blue: [0.03, 0.08, 0.4] } } : {}),
    variants: { "male/gray/blue": sheets(), "female/gray/blue": sheets() },
  });
  const base = buildCharacterCatalog([{ id, characterConfig: config }]);
  const source = await characterArtworkFingerprint(base, id);
  const manifests = Object.fromEntries(
    ([32, 64] as const).map((density) => {
      const detail = characterConfigValidator.parse({
        ...config,
        variants: {
          "male/gray/blue": sheets(density / 128),
          "female/gray/blue": sheets(density / 128),
        },
      });
      return [
        density,
        {
          version: 1,
          profile: id,
          source,
          density,
          catalog: packCharacterCatalog(
            buildCharacterCatalog([{ id, characterConfig: detail }]),
          ),
        },
      ];
    }),
  );
  base.designs[id]!.map = {
    source,
    tiers: { "32": url(id + "32"), "64": url(id + "64") },
  };
  const look: SpriteAppearance = {
    version: 1,
    body: "female",
    layers: [{ profile: id, color: "gray", mirror: true }],
  };
  const fetcher = vi
    .spyOn(globalThis, "fetch")
    .mockImplementation(
      async (input) =>
        new Response(
          JSON.stringify(String(input).endsWith("32") ? manifests[32] : manifests[64]),
        ),
    );
  return { base, look, manifests, fetcher };
};
afterEach(() => vi.restoreAllMocks());

it("keeps material identities when map palettes reorder or omit tiny surfaces", async () => {
  for (const [mask, accepted] of [
    ["21", true],
    ["2", true],
    ["28", false],
    [undefined, false],
  ] as const) {
    const { base, look, manifests } = await fixture(`mapped-surfaces-${mask}`, {
      reference: 0.25,
      channels: "12",
    });
    const target = unpackCharacterCatalog(manifests[32]!.catalog);
    for (const sheets of Object.values(target.entries))
      for (const sheet of sheets) {
        sheet.travel!.fourTone!.channels = mask;
        sheet.travel!.offhand!.fourTone!.channels = mask;
      }
    manifests[32]!.catalog = packCharacterCatalog(target);
    const request = loadCharacterMapCatalog(
      base,
      look,
      32,
      new AbortController().signal,
    );
    if (accepted) expect(await request).not.toBe(base);
    else await expect(request).rejects.toThrow("preserve poses, dyes, depth");
  }
});

it("keeps four-tone material normalization bound to its source design at map density", async () => {
  const material = { reference: 0.25 };
  const { base, look } = await fixture("four-tone-map", material);
  const detail = await loadCharacterMapCatalog(
    base,
    look,
    32,
    new AbortController().signal,
  );
  const sheet = spriteLayerSheets(detail, look, look.layers[0]!, "travel")[0]!;
  expect(sheet.fourTone).toEqual(material);
  expect(sheet.offhand?.fourTone).toEqual(material);

  const changed = await fixture("four-tone-map-mismatch", material);
  const manifest = changed.manifests[32]!;
  const catalog = unpackCharacterCatalog(manifest.catalog);
  for (const sheets of Object.values(catalog.entries))
    for (const sheet of sheets) sheet.travel!.fourTone = { reference: 0.5 };
  manifest.catalog = packCharacterCatalog(catalog);
  await expect(
    loadCharacterMapCatalog(
      changed.base,
      changed.look,
      32,
      new AbortController().signal,
    ),
  ).rejects.toThrow("preserve poses, dyes, depth");
});

it("loads only the requested map tier, preserving colours and both hands without changing full-detail art", async () => {
  const { base, look, fetcher } = await fixture("density-coat");
  const c = await loadCharacterMapCatalog(base, look, 32, new AbortController().signal);
  const s = spriteLayerSheets(c, look, look.layers[0]!, "travel")[0]!;
  expect(c.layouts[s.layout]?.pixelsPerUnit).toBe(32);
  expect(s.image).toBe(url("density-coat0.25-skin"));
  expect(s.offhand?.image).toBe(url("density-coat0.25left-skin"));
  expect(
    base.layouts[spriteLayerSheets(base, look, look.layers[0]!, "all")[0]!.layout]
      ?.pixelsPerUnit,
  ).toBe(128);
  expect(fetcher).toHaveBeenCalledTimes(1);
  expect(String(fetcher.mock.calls[0]![0])).toBe(url("density-coat32"));
});
it("reuses immutable map definitions across gender and colour changes, requesting another tier only when needed", async () => {
  const { base, look, fetcher } = await fixture("density-reuse");
  const a = await loadCharacterMapCatalog(base, look, 64, new AbortController().signal);
  const b = await loadCharacterMapCatalog(
    base,
    { ...look, body: "male", layers: [{ ...look.layers[0]!, color: "red" }] },
    64,
    new AbortController().signal,
  );
  expect(b).toBe(a);
  expect(fetcher).toHaveBeenCalledTimes(1);
  await loadCharacterMapCatalog(base, look, 32, new AbortController().signal);
  expect(fetcher).toHaveBeenCalledTimes(2);
});
it("keeps full art without fetching when a staff edit no longer matches the published map tier", async () => {
  const { base, look, fetcher } = await fixture("density-stale");
  base.designs["density-stale"]!.map!.source = "0".repeat(64);
  expect(
    await loadCharacterMapCatalog(base, look, 32, new AbortController().signal),
  ).toBe(base);
  expect(fetcher).not.toHaveBeenCalled();
});
it("rejects mismatched density, geometry and source bindings without retaining failed results", async () => {
  for (const mode of ["density", "scale", "source"]) {
    const { base, look, manifests, fetcher } = await fixture("density-invalid-" + mode);
    const invalid = structuredClone(manifests[32]!);
    if (mode === "density") invalid.density = 64;
    if (mode === "source") invalid.source = "0".repeat(64);
    if (mode === "scale") invalid.catalog.layouts[0]!.pixelsPerUnit = 200;
    fetcher.mockImplementationOnce(async () => new Response(JSON.stringify(invalid)));
    await expect(
      loadCharacterMapCatalog(base, look, 32, new AbortController().signal),
    ).rejects.toThrow("Map character media");
    const restored = await loadCharacterMapCatalog(
      base,
      look,
      32,
      new AbortController().signal,
    );
    expect(restored).not.toBe(base);
    expect(fetcher).toHaveBeenCalledTimes(2);
    vi.restoreAllMocks();
  }
});

it("shares one download, validation and combined catalog across a cold crowd", async () => {
  const { base, look, fetcher } = await fixture("density-crowd");
  const parse = vi.spyOn(characterMapManifestValidator, "parse");
  const values = await Promise.all(
    Array.from({ length: 32 }, () =>
      loadCharacterMapCatalog(base, look, 64, new AbortController().signal),
    ),
  );
  expect(fetcher).toHaveBeenCalledTimes(1);
  expect(parse).toHaveBeenCalledTimes(1);
  expect(values.every((value) => value === values[0])).toBe(true);
});
it("rejects a reused cached URL when a different design revision claims that media", async () => {
  const { base, look } = await fixture("density-cached-source");
  await loadCharacterMapCatalog(base, look, 32, new AbortController().signal);
  const edited = structuredClone(base);
  edited.entries["density-cached-source/female/gray/blue"]![0]!.image =
    url("edited-color");
  edited.designs["density-cached-source"]!.map!.source =
    await characterArtworkFingerprint(edited, "density-cached-source");
  await expect(
    loadCharacterMapCatalog(edited, look, 32, new AbortController().signal),
  ).rejects.toThrow("another design");
});
