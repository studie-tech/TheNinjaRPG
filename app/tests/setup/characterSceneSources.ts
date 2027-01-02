import {
  type CharacterCatalog,
  mergeCharacterCatalogs,
} from "@/libs/characterSprites/catalog";
import {
  type CharacterSceneSources,
  readCharacterManifest,
} from "@/libs/characterSprites/manifest";
import { unpackCharacterCatalog } from "@/libs/characterSprites/transport";

const scenes = new WeakMap<CharacterSceneSources, Promise<CharacterCatalog>>();

/** Decode the public catalog response as a client consuming the published manifests. */
export const loadCharacterSceneSources = (
  sources: CharacterSceneSources,
): Promise<CharacterCatalog> => {
  const previous = scenes.get(sources);
  if (previous) return previous;
  const value = Promise.all(
    sources.manifests.map(
      async ({ id, manifest }) => (await readCharacterManifest(id, manifest)).catalog,
    ),
  ).then((manifests) =>
    mergeCharacterCatalogs([unpackCharacterCatalog(sources.catalog), ...manifests]),
  );
  scenes.set(sources, value);
  void value.catch(() => scenes.delete(sources));
  return value;
};
