import { afterEach, expect, it, vi } from "bun:test";
import { createHash } from "node:crypto";
import { gzipSync } from "node:zlib";
import { buildCharacterCatalog } from "@/libs/characterSprites/catalog";
import { readCharacterManifest } from "@/libs/characterSprites/manifest";
import { packCharacterCatalog } from "@/libs/characterSprites/transport";
import type { CharacterManifestReference } from "@/validators/characterManifest";
import { loadCharacterSceneSources } from "../../setup/characterSceneSources";
import { customCharacterConfig } from "../../setup/customCharacters";
import { deferred } from "../../setup/deferred";

let serial = 0;
afterEach(() => vi.restoreAllMocks());
const fixture = (paddingBytes = 0) => {
  const { variants, ...source } = customCharacterConfig("katana");
  const metadata = { ...source, twoHandedAnimations: ["slash" as const] };
  const catalog = packCharacterCatalog(
    buildCharacterCatalog([
      { id: "katana", characterConfig: { ...metadata, variants } },
    ]),
  );
  catalog.images = catalog.images.map(
    (_, index) => `https://uploadthing.b-cdn.net/f/fixture-sheet-${index}.png`,
  );
  const bytes = gzipSync(
    JSON.stringify({
      version: 1,
      profile: "katana",
      metadata,
      catalog,
      ...(paddingBytes ? { padding: "x".repeat(paddingBytes) } : {}),
    }),
  );
  const reference: CharacterManifestReference = {
    url: `https://uploadthing.b-cdn.net/f/character-manifest-test-${++serial}.bin`,
    sha256: createHash("sha256").update(bytes).digest("hex"),
    bytes: bytes.length,
    category: metadata.category,
  };
  return { bytes, reference };
};
it("shares verified gzip manifests and scene identities without mutating inline data", async () => {
  const { bytes, reference } = fixture();
  const fetcher = vi
    .spyOn(globalThis, "fetch")
    .mockImplementation(async () => new Response(bytes));
  const inline = packCharacterCatalog(buildCharacterCatalog([]));
  const source = {
    catalog: inline,
    manifests: [{ id: "katana", manifest: reference }],
  };
  const [first, second] = await Promise.all([
    loadCharacterSceneSources(source),
    loadCharacterSceneSources(source),
  ]);
  expect(first).toBe(second);
  expect(first.designs.katana?.category).toBe("equipment");
  expect(first.designs.katana?.twoHandedAnimations).toEqual(["slash"]);
  expect(Object.keys(first.entries).length).toBeGreaterThan(0);
  expect(inline.entries).toEqual({});
  expect(fetcher).toHaveBeenCalledTimes(1);
});
it.each(["digest", "length"] as const)(
  "rejects a published %s mismatch and retries a failed manifest",
  async (kind) => {
    const { bytes, reference } = fixture();
    const broken =
      kind === "digest"
        ? { ...reference, sha256: "0".repeat(64) }
        : { ...reference, bytes: reference.bytes + 1 };
    vi.spyOn(globalThis, "fetch").mockImplementation(async () => new Response(bytes));
    await expect(readCharacterManifest("katana", broken)).rejects.toThrow(
      "published revision",
    );
    expect(
      (await readCharacterManifest("katana", reference)).catalog.designs.katana,
    ).toBeDefined();
  },
);
it("rejects another design even when its compressed bytes match", async () => {
  const { bytes, reference } = fixture();
  vi.spyOn(globalThis, "fetch").mockImplementation(async () => new Response(bytes));
  await expect(readCharacterManifest("shirt", reference)).rejects.toThrow(
    "another design",
  );
});
it("rejects a category mismatch after the matching manifest has warmed the cache", async () => {
  const { bytes, reference } = fixture();
  vi.spyOn(globalThis, "fetch").mockImplementation(async () => new Response(bytes));
  const valid = await readCharacterManifest("katana", reference);
  expect(valid.metadata.category).toBe("equipment");
  await expect(
    readCharacterManifest("katana", { ...reference, category: "body" }),
  ).rejects.toThrow("another design");
  expect(await readCharacterManifest("katana", reference)).toBe(valid);
});
it("bounds gzip expansion before parsing", async () => {
  const bytes = gzipSync(JSON.stringify({ padding: "x".repeat(2 * 1024 * 1024) }));
  const reference: CharacterManifestReference = {
    url: `https://uploadthing.b-cdn.net/f/manifest-limit-${++serial}.bin`,
    sha256: createHash("sha256").update(bytes).digest("hex"),
    bytes: bytes.length,
    category: "equipment",
  };
  vi.spyOn(globalThis, "fetch").mockImplementation(async () => new Response(bytes));
  await expect(readCharacterManifest("katana", reference)).rejects.toThrow(
    "size limit",
  );
});
it("uses the lazy gzip fallback when native decompression is unavailable", async () => {
  const { bytes, reference } = fixture();
  const previous = globalThis.DecompressionStream;
  vi.spyOn(globalThis, "fetch").mockImplementation(async () => new Response(bytes));
  Object.defineProperty(globalThis, "DecompressionStream", {
    configurable: true,
    writable: true,
    value: undefined,
  });
  try {
    expect(
      (await readCharacterManifest("katana", reference)).catalog.designs.katana,
    ).toBeDefined();
  } finally {
    Object.defineProperty(globalThis, "DecompressionStream", {
      configurable: true,
      writable: true,
      value: previous,
    });
  }
});

it("keeps later manifests reusable when an evicted pending download finishes after its replacement", async () => {
  const small = fixture(),
    large = fixture(2_080_000),
    probe = fixture(195_000);
  const responses = new Map<string, () => Promise<Response>>();
  const fresh = (source: ReturnType<typeof fixture>) => {
    const reference = {
      ...source.reference,
      url: `https://uploadthing.b-cdn.net/f/cache-pressure-${++serial}.bin`,
    };
    responses.set(reference.url, async () => new Response(source.bytes));
    return reference;
  };
  const fetcher = vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
    const response = responses.get(String(input));
    if (!response) throw new Error("Unexpected manifest request");
    return response();
  });
  // Force pending-entry eviction, then let both subscribers finish the same shared download.
  for (let cycle = 0; cycle < 6; cycle++) {
    const reference = fresh(large),
      waiting = deferred();
    responses.set(reference.url, async () => {
      await waiting.promise;
      return new Response(large.bytes);
    });
    const first = readCharacterManifest("katana", reference);
    await Promise.all(
      Array.from({ length: 129 }, () => readCharacterManifest("katana", fresh(small))),
    );
    const replacement = readCharacterManifest("katana", reference);
    waiting.resolve();
    await Promise.all([first, replacement]);
  }
  const reference = fresh(probe);
  const first = await readCharacterManifest("katana", reference);
  expect(await readCharacterManifest("katana", reference)).toBe(first);
  expect(
    fetcher.mock.calls.filter(([input]) => String(input) === reference.url),
  ).toHaveLength(1);
});
