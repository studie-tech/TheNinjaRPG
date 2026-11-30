import {
  buildCharacterCatalog,
  type CharacterCatalog,
  mergeCharacterCatalogs,
} from "@/libs/characterSprites/catalog";
import {
  type CharacterSceneSources,
  resolveCharacterAsset,
} from "@/libs/characterSprites/manifest";
import {
  type PackedCharacterCatalog,
  packCharacterCatalog,
  unpackCharacterCatalog,
} from "@/libs/characterSprites/transport";
import {
  listCharacterAssets,
  selectCharacterSceneDefinitions,
  selectCharacterSceneRevisions,
} from "@/queries/asset";
import type { DrizzleClient } from "@/server/db";
import { createRuntimeEntryCache } from "@/server/utils/caches/runtimeCache";

// Complete scenes exceed the Runtime Cache item limit. Compiled individual designs share
// layouts and omit editor metadata, reducing cache reads relative to the full JSON rows.
const characterSceneCatalog = createRuntimeEntryCache<{
  revision: string;
  catalog: PackedCharacterCatalog;
}>({
  name: "character-scene-catalog",
  ttlSeconds: 24 * 60 * 60,
  scope: "deployment",
  memoryLimit: 128,
});
let held: { signature: string; catalog: CharacterCatalog } | undefined;
let generation = 0;
const pending = new Map<string, Promise<CharacterCatalog>>();
const packed = new WeakMap<CharacterCatalog, PackedCharacterCatalog>();

/** Published designs transfer only immutable CDN references; edited designs share the packed server cache. */
export const fetchCharacterSceneSources = async (
  client: DrizzleClient,
  profiles: readonly string[],
): Promise<CharacterSceneSources> => {
  const revisions = await selectCharacterSceneRevisions(client, profiles);
  const inline = revisions.filter((row) => !row.characterManifest);
  const catalog = await compileCharacterSceneCatalog(
    client,
    inline,
    inline.map((row) => row.id),
  );
  let wire = packed.get(catalog);
  if (!wire) {
    wire = packCharacterCatalog(catalog);
    packed.set(catalog, wire);
  }
  return {
    catalog: wire,
    manifests: revisions.flatMap((row) =>
      row.characterManifest ? [{ id: row.id, manifest: row.characterManifest }] : [],
    ),
  };
};

const compileCharacterSceneCatalog = async (
  client: DrizzleClient,
  revisions: Awaited<ReturnType<typeof selectCharacterSceneRevisions>>,
  profiles?: readonly string[],
): Promise<CharacterCatalog> => {
  const signature = JSON.stringify(revisions);
  if (held?.signature === signature) return held.catalog;
  const key = `${generation}:${signature}`;
  const current = pending.get(key);
  if (current) return current;
  const started = generation;
  const compile = async () => {
    const entryKey = (row: { id: string; revision: string }) =>
      `${row.id}:${row.revision}:packed`;
    const stored = await characterSceneCatalog.read(revisions.map(entryKey));
    const missing = revisions.filter(
      (row) => stored.get(entryKey(row))?.revision !== row.revision,
    );
    if (missing.length) {
      const rows = await selectCharacterSceneDefinitions(
        client,
        missing.map((row) => row.id),
      );
      const expected = new Set(missing.map(entryKey));
      // An edit or deletion between the revision and definition reads needs one fresh snapshot.
      if (
        rows.length !== missing.length ||
        rows.some((row) => !expected.has(entryKey(row)))
      )
        return buildCharacterCatalog(
          await Promise.all(
            (await listCharacterAssets(client, profiles)).map(resolveCharacterAsset),
          ),
        );
      await Promise.all(
        rows.map(async (row) => {
          const value = {
            revision: row.revision,
            catalog: packCharacterCatalog(buildCharacterCatalog([row])),
          };
          stored.set(entryKey(row), value);
          await characterSceneCatalog.write(entryKey(row), value);
        }),
      );
    }
    const catalog = mergeCharacterCatalogs(
      revisions.map((row) => {
        const definition = stored.get(entryKey(row));
        if (!definition)
          throw new Error("Missing character design after revision hydration");
        return unpackCharacterCatalog(definition.catalog);
      }),
    );
    if (generation === started) held = { signature, catalog };
    return catalog;
  };
  const request = compile().finally(() => pending.delete(key));
  pending.set(key, request);
  return request;
};

/** Reclaim held definitions after staff writes; fresh revision reads also detect external edits. */
export const invalidateCharacterSceneCatalog = async () => {
  generation++;
  held = undefined;
  await characterSceneCatalog.clear();
};
