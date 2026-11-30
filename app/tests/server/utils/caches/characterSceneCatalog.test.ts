import { afterEach, beforeEach, expect, it, vi } from "bun:test";
import { createHash } from "node:crypto";
import { buildCharacterCatalog } from "@/libs/characterSprites/catalog";
import {
  packCharacterCatalog,
  unpackCharacterCatalog,
} from "@/libs/characterSprites/transport";
import * as assetQueries from "@/queries/asset";
import type { DrizzleClient } from "@/server/db";
import {
  fetchCharacterSceneSources,
  invalidateCharacterSceneCatalog,
} from "@/server/utils/caches/characterSceneCatalog";
import type { CharacterConfig } from "@/validators/characterAsset";
import type { CharacterManifestReference } from "@/validators/characterManifest";
import { characterAssets } from "../../../setup/characterSprites";

afterEach(() => vi.restoreAllMocks());
beforeEach(() => invalidateCharacterSceneCatalog());

// Cache coordination needs distinct definitions; the item-size check covers the full library.
const cacheAssets = characterAssets.filter((asset) =>
  ["body", "shirt", "katana"].includes(asset.id),
);
const profiles = cacheAssets.map((asset) => asset.id);

/** Definition hashes change on content writes even when a timestamp is left untouched. */
const database = () => {
  type Asset = Omit<
    (typeof cacheAssets)[number],
    "characterConfig" | "characterManifest"
  > & {
    characterConfig: CharacterConfig | null;
    characterManifest: CharacterManifestReference | null;
  };
  let assets: Asset[] = structuredClone(cacheAssets);
  const rows = () =>
    [...assets]
      .sort((a, b) => a.id.localeCompare(b.id))
      .map((asset) => ({
        ...asset,
        revision:
          asset.characterManifest?.sha256 ??
          createHash("sha256")
            .update(JSON.stringify(asset.characterConfig))
            .digest("hex"),
      }));
  const findMany = vi.fn(async () => rows());
  const client = { query: { gameAsset: { findMany } } } as unknown as DrizzleClient;
  const revisions = vi
    .spyOn(assetQueries, "selectCharacterSceneRevisions")
    .mockImplementation(
      () =>
        Promise.resolve(
          rows().map(({ id, revision, characterManifest }) => ({
            id,
            revision,
            characterManifest,
          })),
        ) as never,
    );
  const definitions = vi
    .spyOn(assetQueries, "selectCharacterSceneDefinitions")
    .mockImplementation(
      (_client, ids) =>
        Promise.resolve(rows().filter((row) => ids.includes(row.id))) as never,
    );
  return {
    client,
    findMany,
    revisions,
    definitions,
    rows,
    set: (value: typeof assets) => {
      assets = value;
    },
  };
};

it("compiles the library once for concurrent and later scenes", async () => {
  const { client, revisions, definitions, rows } = database();
  const [first, second] = await Promise.all([
    fetchCharacterSceneSources(client, profiles),
    fetchCharacterSceneSources(client, profiles),
  ]);
  expect(unpackCharacterCatalog(first.catalog)).toEqual(buildCharacterCatalog(rows()));
  expect(second.catalog).toBe(first.catalog);
  expect((await fetchCharacterSceneSources(client, profiles)).catalog).toBe(
    first.catalog,
  );
  expect(revisions).toHaveBeenCalledTimes(3);
  expect(definitions).toHaveBeenCalledTimes(1);
});

it("compiles saved artwork after a character write", async () => {
  const { client, definitions, rows, set } = database();
  await fetchCharacterSceneSources(client, profiles);
  const edited = [{ ...cacheAssets[0]!, id: "saved-artwork" }];
  set(edited);
  await invalidateCharacterSceneCatalog();
  expect(
    unpackCharacterCatalog(
      (
        await fetchCharacterSceneSources(
          client,
          rows().map((row) => row.id),
        )
      ).catalog,
    ),
  ).toEqual(buildCharacterCatalog(rows()));
  expect(definitions).toHaveBeenCalledTimes(2);
});

it("detects external edits and deletions without invalidation and reloads only changed definitions", async () => {
  const { client, definitions, rows, set } = database();
  await fetchCharacterSceneSources(client, profiles);
  const edited = rows().slice(0, 2);
  edited[0]!.characterConfig!.variants[
    Object.keys(edited[0]!.characterConfig!.variants)[0]!
  ]![0]!.image = "https://example.com/edited.webp";
  set(edited);
  const result = await fetchCharacterSceneSources(client, profiles);
  expect(unpackCharacterCatalog(result.catalog)).toEqual(buildCharacterCatalog(rows()));
  expect(definitions.mock.calls.at(-1)?.[1]).toEqual([edited[0]!.id]);
  expect(Object.keys(result.catalog.designs)).toHaveLength(2);
});

it("uses a fresh snapshot when a definition changes between its revision and payload reads", async () => {
  const { client, definitions, findMany, rows, set } = database();
  const edited = rows().slice(0, 1);
  edited[0]!.characterConfig!.variants[
    Object.keys(edited[0]!.characterConfig!.variants)[0]!
  ]![0]!.image = "https://example.com/racing-edit.webp";
  definitions.mockImplementationOnce(() => {
    set(edited);
    return Promise.resolve(rows()) as never;
  });
  expect(
    unpackCharacterCatalog(
      (
        await fetchCharacterSceneSources(
          client,
          rows().map((row) => row.id),
        )
      ).catalog,
    ),
  ).toEqual(buildCharacterCatalog(rows()));
  expect(findMany).toHaveBeenCalledTimes(1);
});

it("keeps each compiled design below the shared cache item limit", () => {
  for (const asset of characterAssets)
    expect(
      Buffer.byteLength(
        JSON.stringify({
          revision: "f".repeat(64),
          catalog: packCharacterCatalog(buildCharacterCatalog([asset])),
        }),
      ),
    ).toBeLessThan(2 * 1024 * 1024);
});

it("reuses packed snapshots while checking authoritative revisions and replaces them after an edit", async () => {
  const { client, revisions, set } = database();
  const first = await fetchCharacterSceneSources(client, profiles);
  expect((await fetchCharacterSceneSources(client, profiles)).catalog).toBe(
    first.catalog,
  );
  expect(revisions).toHaveBeenCalledTimes(2);
  set([cacheAssets[0]!]);
  const edited = await fetchCharacterSceneSources(client, profiles);
  expect(edited.catalog).not.toBe(first.catalog);
  expect(Object.keys(edited.catalog.designs)).toHaveLength(1);
});

it("returns immutable published references without loading or compiling their definitions", async () => {
  const { client, definitions, findMany, set } = database();
  const asset = cacheAssets.find((entry) => entry.id === "shirt")!;
  const reference: CharacterManifestReference = {
    url: "https://uploadthing.b-cdn.net/f/cache-published-character-manifest",
    sha256: "a".repeat(64),
    bytes: 128,
    category: asset.characterConfig.category,
  };
  set([{ ...asset, characterConfig: null, characterManifest: reference }]);
  const result = await fetchCharacterSceneSources(client, [asset.id]);
  expect(result.manifests).toEqual([{ id: asset.id, manifest: reference }]);
  expect(result.catalog.designs).toEqual({});
  expect(result.catalog.images).toEqual([]);
  expect(definitions).not.toHaveBeenCalled();
  expect(findMany).not.toHaveBeenCalled();
});

it("combines inline staff edits with published references and observes changed publication identities", async () => {
  const { client, definitions, set } = database();
  const inline = cacheAssets.find((entry) => entry.id === "body")!;
  const published = cacheAssets.find((entry) => entry.id === "shirt")!;
  const reference: CharacterManifestReference = {
    url: "https://uploadthing.b-cdn.net/f/cache-mixed-character-manifest",
    sha256: "a".repeat(64),
    bytes: 128,
    category: published.characterConfig.category,
  };
  set([inline, { ...published, characterConfig: null, characterManifest: reference }]);
  const first = await fetchCharacterSceneSources(client, [inline.id, published.id]);
  expect(Object.keys(first.catalog.designs)).toEqual([inline.id]);
  expect(first.manifests).toEqual([{ id: published.id, manifest: reference }]);
  expect(definitions.mock.calls[0]?.[1]).toEqual([inline.id]);
  const changed = { ...reference, sha256: "b".repeat(64) };
  set([inline, { ...published, characterConfig: null, characterManifest: changed }]);
  const second = await fetchCharacterSceneSources(client, [inline.id, published.id]);
  expect(second.manifests).toEqual([{ id: published.id, manifest: changed }]);
  expect(definitions).toHaveBeenCalledTimes(1);
});
