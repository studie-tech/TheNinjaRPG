import {
  type CharacterCatalog,
  expandCharacterDesignVariants,
  mergeCharacterCatalogs,
} from "@/libs/characterSprites/catalog";
import { readCharacterMediaJson } from "@/libs/characterSprites/media";
import {
  type PackedCharacterCatalog,
  unpackCharacterCatalog,
} from "@/libs/characterSprites/transport";
import { canonicalJson } from "@/utils/canonicalJson";
import type { CharacterConfig } from "@/validators/characterAsset";
import {
  type CharacterManifestReference,
  characterManifestValidator,
} from "@/validators/characterManifest";

export type CharacterSceneSources = {
  catalog: PackedCharacterCatalog;
  manifests: { id: string; manifest: CharacterManifestReference }[];
};

type LoadedManifest = {
  metadata: ReturnType<typeof characterManifestValidator.parse>["metadata"];
  catalog: CharacterCatalog;
};
const loaded = new Map<string, { value: Promise<LoadedManifest>; bytes: number }>();
let heldBytes = 0;
const MAX_BYTES = 8 * 1024 * 1024;

/** Share verified immutable definitions across scenes and editors with bounded retained metadata. */
export const readCharacterManifest = (
  id: string,
  reference: CharacterManifestReference,
) => {
  const key = `${id}:${reference.url}:${reference.sha256}:${reference.bytes}:${reference.category}`;
  const previous = loaded.get(key);
  if (previous) return previous.value;
  const value = readCharacterMediaJson(
    reference.url,
    new AbortController().signal,
    reference,
  ).then((raw) => {
    const result = decodeCharacterManifest(id, reference, raw);
    const entry = loaded.get(key);
    // A replaced request must not charge the new owner's retained bytes.
    if (entry?.value === value) {
      entry.bytes = new TextEncoder().encode(JSON.stringify(raw)).length;
      heldBytes += entry.bytes;
      while (heldBytes > MAX_BYTES || loaded.size > 128) {
        const oldest = loaded.keys().next().value!;
        heldBytes -= loaded.get(oldest)!.bytes;
        loaded.delete(oldest);
      }
    }
    return result;
  });
  loaded.set(key, { value, bytes: 0 });
  void value.catch(() => {
    if (loaded.get(key)?.value === value) loaded.delete(key);
  });
  return value;
};

/** Validate a decoded publication before exposing its shared tables to a renderer. */
export const decodeCharacterManifest = (
  id: string,
  reference: CharacterManifestReference,
  raw: unknown,
): LoadedManifest => {
  const parsed = characterManifestValidator.parse(raw);
  if (
    parsed.profile !== id ||
    parsed.metadata.category !== reference.category ||
    Object.keys(parsed.catalog.designs).length !== 1 ||
    !parsed.catalog.designs[id] ||
    Object.keys(parsed.catalog.entries).some((name) => !name.startsWith(`${id}/`))
  )
    throw new Error("Character manifest belongs to another design.");
  const catalog = unpackCharacterCatalog(parsed.catalog);
  const {
    category,
    replacementSlots,
    replacesBodyParts,
    defaultColor,
    defaultEyes,
    twoHandedAnimations,
    materialLabels,
    materialPalette,
  } = parsed.metadata;
  const metadata = {
    category,
    replacementSlots,
    ...(replacesBodyParts ? { replacesBodyParts } : {}),
    defaultColor,
    defaultEyes,
    ...(materialLabels ? { materialLabels } : {}),
    ...(materialPalette ? { materialPalette } : {}),
    ...(twoHandedAnimations ? { twoHandedAnimations } : {}),
  };
  if (canonicalJson(catalog.designs[id]) !== canonicalJson(metadata))
    throw new Error("Character manifest metadata does not match its artwork.");
  catalog.designs[id] = {
    ...metadata,
    ...(parsed.metadata.preview ? { preview: parsed.metadata.preview } : {}),
    ...(parsed.metadata.map ? { map: parsed.metadata.map } : {}),
  };
  return { metadata: parsed.metadata, catalog };
};

/** Resolve only published designs referenced by a scene; artwork bytes stay on the media CDN. */
const scenes = new WeakMap<CharacterSceneSources, Promise<CharacterCatalog>>();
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

/** Expand one selected design only when an editor or validation flow needs editable variants. */
export const resolveCharacterAsset = async <
  T extends {
    id: string;
    characterConfig: CharacterConfig | null;
    characterManifest?: CharacterManifestReference | null;
  },
>(
  asset: T,
): Promise<T> => {
  if (
    !asset.characterManifest ||
    asset.characterManifest.format === "model" ||
    asset.characterConfig
  )
    return asset;
  const { metadata, catalog } = await readCharacterManifest(
    asset.id,
    asset.characterManifest,
  );
  return {
    ...asset,
    characterConfig: {
      ...metadata,
      variants: expandCharacterDesignVariants(catalog, asset.id),
    },
  };
};
