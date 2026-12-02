import {
  type CharacterCatalog,
  expandCharacterDesignVariants,
  mergeCharacterCatalogs,
  selectCharacterCatalog,
  visibleSpriteLayers,
} from "@/libs/characterSprites/catalog";
import {
  characterArtworkFingerprint,
  readCharacterMediaJson,
} from "@/libs/characterSprites/media";
import { unpackCharacterCatalog } from "@/libs/characterSprites/transport";
import { canonicalJson } from "@/utils/canonicalJson";
import { characterConfigValidator } from "@/validators/characterAsset";
import {
  type CharacterPreviewIndex,
  type CharacterPreviewManifest,
  characterPreviewIndexValidator,
  characterPreviewManifestValidator,
} from "@/validators/characterPreview";
import type {
  CharacterAnimationName,
  SpriteAppearance,
} from "@/validators/characterSprites";

const previews = new WeakMap<CharacterCatalog, Map<string, CharacterCatalog>>();
// This browser cache contains immutable media only; errors and in-flight aborted requests are not retained.
const manifests = new Map<
  string,
  { manifest: CharacterPreviewManifest; catalog: CharacterCatalog; bytes: number }
>();
const MANIFEST_CACHE_BYTES = 8 * 1024 * 1024;
let manifestBytes = 0;
const indexes = new Map<string, CharacterPreviewIndex>();

/** Fetch only the visible designs' requested preview clip; gameplay scenes never call this loader. */
export const loadCharacterPreviewCatalog = async (
  base: CharacterCatalog,
  appearance: SpriteAppearance,
  animation: CharacterAnimationName,
  signal: AbortSignal,
): Promise<CharacterCatalog> => {
  await base.ensureProfiles?.(appearance.layers.map((layer) => layer.profile));
  signal.throwIfAborted();
  const profiles = [
    ...new Set(visibleSpriteLayers(base, appearance).map((layer) => layer.profile)),
  ];
  // Palettes and gender select existing entries; they do not change the immutable clip definitions.
  const selectedProfiles = [
    ...new Set(appearance.layers.map((layer) => layer.profile)),
  ].sort();
  const selection = JSON.stringify([animation, selectedProfiles, [...profiles].sort()]);
  const cached = previews.get(base)?.get(selection);
  if (cached) return cached;
  const detailed = await Promise.all(
    profiles.map(async (profile) => {
      const descriptor = base.designs[profile]?.preview;
      if (
        !descriptor ||
        descriptor.source !== (await characterArtworkFingerprint(base, profile))
      )
        return null;
      const index =
        indexes.get(descriptor.index) ??
        characterPreviewIndexValidator.parse(
          await readCharacterMediaJson(descriptor.index, signal),
        );
      if (index.source !== descriptor.source)
        throw new Error("Character preview index does not match the selected design.");
      signal.throwIfAborted();
      indexes.set(descriptor.index, index);
      if (indexes.size > 32) indexes.delete(indexes.keys().next().value!);
      const url = index.clips[animation];
      if (!url) return null;
      let held = manifests.get(url);
      if (!held) {
        const raw = await readCharacterMediaJson(url, signal);
        held = manifests.get(url);
        if (!held) {
          const manifest = characterPreviewManifestValidator.parse(raw);
          if (
            manifest.profile !== index.profile ||
            manifest.revision !== index.revision
          )
            throw new Error("Character preview clip does not match its index.");
          if (manifest.animation !== animation || manifest.source !== descriptor.source)
            throw new Error("Character preview does not match the selected design.");
          const catalog = unpackCharacterCatalog(manifest.catalog);
          if (
            Object.keys(catalog.designs)[0] !== manifest.profile ||
            Object.keys(catalog.entries).some(
              (key) => !key.startsWith(`${manifest.profile}/`),
            )
          )
            throw new Error("Character preview contains another design.");
          const metadata = base.designs[profile]!;
          const { preview: _preview, map: _map, ...expected } = metadata;
          if (
            canonicalJson(catalog.designs[manifest.profile]) !== canonicalJson(expected)
          )
            throw new Error("Character preview changes the outfit definition.");
          const variants = characterConfigValidator.shape.variants.parse(
            expandCharacterDesignVariants(catalog, manifest.profile),
          );
          const expectedVariants = Object.keys(base.entries)
            .filter((key) => key.startsWith(`${profile}/`))
            .map((key) => key.slice(profile.length + 1))
            .sort();
          if (
            canonicalJson(Object.keys(variants).sort()) !==
            canonicalJson(expectedVariants)
          )
            throw new Error(
              "Character preview does not preserve every appearance choice.",
            );
          if (
            catalog.layouts.some(
              (layout) =>
                !layout.clips[animation] ||
                Object.keys(layout.clips).some((clip) => clip !== animation),
            )
          )
            throw new Error("Character preview contains another animation.");
          if (
            ["male", "female"].some(
              (body) =>
                !variants[`${body}/${expected.defaultColor}/${expected.defaultEyes}`],
            ) ||
            Object.values(variants)
              .flat()
              .some(
                (sheet) =>
                  Object.keys(sheet.layout.clips).some((clip) => clip !== animation) ||
                  !sheet.layout.clips[animation],
              )
          )
            throw new Error(
              "Character preview must supply only the requested animation for both bodies.",
            );
          // Movement-mode previews select companions; accepting a missing one would hide that piece.
          if (
            ["stand", "idle", "walk"].includes(animation) &&
            Object.values(variants)
              .flat()
              .some((sheet) => !sheet.travel?.layout.clips[animation])
          )
            throw new Error("Movement previews require matching movement artwork.");
          signal.throwIfAborted();
          const bytes = JSON.stringify(manifest).length;
          held = { manifest, catalog, bytes };
          if (bytes <= MANIFEST_CACHE_BYTES) {
            const previous = manifests.get(url);
            if (previous) manifestBytes -= previous.bytes;
            manifests.set(url, held);
            manifestBytes += bytes;
            while (manifestBytes > MANIFEST_CACHE_BYTES || manifests.size > 32) {
              const oldest = manifests.keys().next().value!;
              manifestBytes -= manifests.get(oldest)!.bytes;
              manifests.delete(oldest);
            }
          }
        }
      }
      const { manifest, catalog } = held;
      if (manifest.profile !== index.profile || manifest.revision !== index.revision)
        throw new Error("Character preview clip does not match its index.");
      if (manifest.animation !== animation || manifest.source !== descriptor.source)
        throw new Error("Character preview does not match the selected design.");
      signal.throwIfAborted();
      // Standalone editor/thumbnail catalogs can alias the same immutable source design.
      return {
        ...catalog,
        designs: { [profile]: catalog.designs[manifest.profile]! },
        entries: Object.fromEntries(
          Object.entries(catalog.entries).map(([key, sheets]) => [
            `${profile}/${key.slice(manifest.profile.length + 1)}`,
            sheets,
          ]),
        ),
      };
    }),
  );
  signal.throwIfAborted();
  const prepared = previews.get(base)?.get(selection);
  if (prepared) return prepared;
  const result = detailed.some(Boolean)
    ? mergeCharacterCatalogs([
        selectCharacterCatalog(base, selectedProfiles),
        ...detailed.filter((catalog) => catalog !== null),
      ])
    : base;
  if (result !== base) {
    const held = previews.get(base) ?? new Map<string, CharacterCatalog>();
    held.set(selection, result);
    if (held.size > 8) held.delete(held.keys().next().value!);
    previews.set(base, held);
  }
  return result;
};
