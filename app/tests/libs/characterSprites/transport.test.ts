import { expect, it } from "bun:test";
import superjson from "superjson";
import { buildCharacterCatalog } from "@/libs/characterSprites/catalog";
import { characterArtworkFingerprint } from "@/libs/characterSprites/media";
import {
  packCharacterCatalog,
  packCharacterDesigns,
  unpackCharacterCatalog,
  unpackCharacterDesigns,
} from "@/libs/characterSprites/transport";
import { characterConfigValidator } from "@/validators/characterAsset";
import { characterAssets } from "../../setup/characterSprites";

const layout = {
  cell: 128,
  columns: 1,
  pixelsPerUnit: 100,
  ground: { x: 64, y: 105 },
  clips: { stand: [[0], [0], [0], [0]], walk: [[0], [0], [0], [0]] },
  regions: {
    stand: {
      x: 16,
      y: 8,
      columns: 1,
      trim: { x: 30, y: 20, width: 40, height: 80 },
    },
    walk: {
      x: 16,
      y: 8,
      columns: 1,
      trim: { x: 30, y: 20, width: 40, height: 80 },
    },
  },
};
const atlas = (name: string) => ({
  image: `https://example.test/${name}.webp`,
  depth: `https://example.test/${name}.png`,
  z: 4,
  bodyRegions: true,
  layout,
  palette: {
    channel: "skin",
    images: { light: `https://example.test/${name}.webp` },
  },
});
const config = characterConfigValidator.parse({
  ...characterAssets[0]!.characterConfig,
  variants: {
    "male/gray/blue": [
      {
        ...atlas("right"),
        part: "sleeve",
        material: "cloth",
        component: "coat",
        offhand: atlas("left"),
        travel: { ...atlas("moving"), offhand: atlas("moving-left") },
      },
    ],
    "female/gray/blue": [{ ...atlas("female"), travel: atlas("moving-female") }],
  },
  defaultColor: "gray",
  defaultEyes: "blue",
});

it("round-trips regions, zero-valued palette indices, numerical masks and both-hand movement poses", () => {
  const catalog = buildCharacterCatalog([{ id: "coat", characterConfig: config }]);
  const packed = JSON.parse(JSON.stringify(packCharacterCatalog(catalog)));
  expect(unpackCharacterCatalog(packed)).toEqual(catalog);
  expect(unpackCharacterCatalog(packed)).toBe(unpackCharacterCatalog(packed));
  const sheet = unpackCharacterCatalog(packed).entries["coat/male/gray/blue"]![0]!;
  expect(sheet.palette).toBe(0);
  expect(sheet.travel?.offhand?.depth).toBe("https://example.test/moving-left.png");
});

it("retains drafts, row metadata and complete editable settings through tRPC serialization", () => {
  const rows = [
    { id: "coat", hidden: true, createdAt: new Date(0), characterConfig: config },
    { id: "draft", hidden: false, createdAt: new Date(10), characterConfig: null },
  ];
  const delivered = superjson.parse<ReturnType<typeof packCharacterDesigns>>(
    superjson.stringify(packCharacterDesigns(rows)),
  );
  expect(unpackCharacterDesigns(delivered)).toEqual(rows);
});

it("rejects missing images and cyclic atlas references before constructing a character", () => {
  const catalog = buildCharacterCatalog([{ id: "coat", characterConfig: config }]);
  const missing = packCharacterCatalog(catalog);
  missing.images = [];
  expect(() => unpackCharacterCatalog(missing)).toThrow("Missing character image");
  const cyclic = packCharacterCatalog(catalog);
  cyclic.sheets[0]!.offhand = 0;
  expect(() => unpackCharacterCatalog(cyclic)).toThrow("Missing character atlas");
});

it("keeps selected scene and paginated discovery responses within function payload headroom", () => {
  for (const pageSize of [16, 32]) {
    const batches = Array.from(
      { length: Math.ceil(characterAssets.length / pageSize) },
      (_, i) => characterAssets.slice(i * pageSize, (i + 1) * pageSize),
    );
    for (const selected of batches) {
      const designs = packCharacterDesigns(selected);
      expect(unpackCharacterDesigns(designs)).toEqual(selected);
      const payload =
        pageSize === 16
          ? packCharacterCatalog(buildCharacterCatalog(selected))
          : designs;
      // Leave room for tRPC and SuperJSON envelopes below the 4.5 MB response limit.
      expect(Buffer.byteLength(superjson.stringify(payload))).toBeLessThan(4_000_000);
    }
  }
}, 30_000);

it("keeps the heaviest arbitrary editor selection within function payload headroom", () => {
  const ranked = characterAssets
    .map((asset) => ({
      asset,
      bytes: Buffer.byteLength(superjson.stringify(packCharacterDesigns([asset]))),
    }))
    .sort((a, b) => b.bytes - a.bytes);
  const selected = ranked.slice(0, 32).map(({ asset }) => asset);
  const designs = packCharacterDesigns(selected);
  const body = JSON.stringify({ result: { data: superjson.serialize(designs) } });
  expect(unpackCharacterDesigns(designs)).toEqual(selected);
  expect(Buffer.byteLength(body)).toBeLessThan(4_000_000);
}, 30_000);

it("preserves the artwork fingerprint across transport and ignores preview pointers", async () => {
  const base = buildCharacterCatalog([
    characterAssets.find((asset) => asset.id === "body")!,
  ]);
  const restored = unpackCharacterCatalog(
    JSON.parse(JSON.stringify(packCharacterCatalog(base))),
  );
  delete restored.designs.body!.preview;
  expect(await characterArtworkFingerprint(restored, "body")).toBe(
    await characterArtworkFingerprint(base, "body"),
  );
});
