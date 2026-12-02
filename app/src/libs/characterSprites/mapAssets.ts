import {
  type CharacterCatalog,
  expandCharacterDesignVariants,
  mergeCharacterCatalogs,
  selectCharacterCatalog,
  visibleSpriteLayers,
} from "@/libs/characterSprites/catalog";
import { characterDyeMask } from "@/libs/characterSprites/dyeMasks";
import {
  characterArtworkFingerprint,
  readCharacterMediaJson,
} from "@/libs/characterSprites/media";
import { unpackCharacterCatalog } from "@/libs/characterSprites/transport";
import { canonicalJson } from "@/utils/canonicalJson";
import type { CharacterAssetSheet } from "@/validators/characterAsset";
import { characterConfigValidator } from "@/validators/characterAsset";
import { characterMapManifestValidator } from "@/validators/characterMap";
import type { SpriteAppearance } from "@/validators/characterSprites";

const manifests = new Map<
  string,
  { catalog: CharacterCatalog; bytes: number; source: string; density: 32 | 64 }
>();
const combined = new WeakMap<CharacterCatalog, Map<string, CharacterCatalog>>();
const MAX_BYTES = 8 * 1024 * 1024;
let cachedBytes = 0;

/** Resolve only visible designs at map density; combat and portraits retain their full-detail catalog. */
export const loadCharacterMapCatalog = async (
  base: CharacterCatalog,
  appearance: SpriteAppearance,
  density: 32 | 64,
  signal: AbortSignal,
): Promise<CharacterCatalog> => {
  signal.throwIfAborted();
  const selected = [...new Set(appearance.layers.map((layer) => layer.profile))].sort();
  const profiles = [
    ...new Set(visibleSpriteLayers(base, appearance).map((layer) => layer.profile)),
  ].sort();
  const key = JSON.stringify([density, selected, profiles]);
  const cached = combined.get(base)?.get(key);
  if (cached) return cached;
  const catalogs = await Promise.all(
    profiles.map(async (profile) => {
      const design = base.designs[profile];
      const descriptor = design?.map;
      if (
        !descriptor ||
        descriptor.source !== (await characterArtworkFingerprint(base, profile))
      )
        return null;
      const url = descriptor.tiers[String(density) as "32" | "64"];
      let held = manifests.get(url);
      if (!held) {
        const raw = await readCharacterMediaJson(url, signal);
        // A concurrent actor may have validated the shared download while this reader awaited it.
        held = manifests.get(url);
        if (!held) {
          const manifest = characterMapManifestValidator.parse(raw);
          if (
            manifest.profile !== profile ||
            manifest.source !== descriptor.source ||
            manifest.density !== density
          )
            throw new Error(
              "Map character media does not match its design and density.",
            );
          const catalog = unpackCharacterCatalog(manifest.catalog);
          const { preview: _preview, map: _map, ...expected } = design;
          if (
            Object.keys(catalog.designs).length !== 1 ||
            canonicalJson(catalog.designs[profile]) !== canonicalJson(expected) ||
            Object.keys(catalog.entries).some(
              (entry) => !entry.startsWith(`${profile}/`),
            )
          )
            throw new Error("Map character media changes its outfit definition.");
          const original = expandCharacterDesignVariants(base, profile);
          const variants = characterConfigValidator.shape.variants.parse(
            expandCharacterDesignVariants(catalog, profile),
          );
          if (
            canonicalJson(Object.keys(variants).sort()) !==
            canonicalJson(Object.keys(original).sort())
          )
            throw new Error(
              "Map character media must preserve every appearance choice.",
            );
          for (const [variant, sheets] of Object.entries(original)) {
            const source = sheets.filter((sheet) => sheet.travel);
            const target = variants[variant]!;
            if (
              source.length !== target.length ||
              source.some((sheet, index) => {
                const map = target[index]!;
                return (
                  !map.travel ||
                  sheet.part !== map.part ||
                  sheet.material !== map.material ||
                  sheet.component !== map.component ||
                  !matchingAtlas(sheet.travel!, map.travel, density / 128) ||
                  Boolean(sheet.travel!.offhand) !== Boolean(map.travel.offhand) ||
                  Boolean(
                    sheet.travel!.offhand &&
                      map.travel.offhand &&
                      !matchingAtlas(
                        sheet.travel!.offhand,
                        map.travel.offhand,
                        density / 128,
                      ),
                  )
                );
              })
            )
              throw new Error(
                "Map character media must preserve poses, dyes, depth, grounding and both hands.",
              );
          }
          signal.throwIfAborted();
          const bytes = new TextEncoder().encode(JSON.stringify(manifest)).byteLength;
          held = { catalog, bytes, source: manifest.source, density: manifest.density };
          if (bytes <= MAX_BYTES) {
            const previous = manifests.get(url);
            if (previous) cachedBytes -= previous.bytes;
            manifests.set(url, held);
            cachedBytes += bytes;
            while (cachedBytes > MAX_BYTES || manifests.size > 256) {
              const oldest = manifests.keys().next().value!;
              cachedBytes -= manifests.get(oldest)!.bytes;
              manifests.delete(oldest);
            }
          }
        }
      }
      if (
        !held.catalog.designs[profile] ||
        held.source !== descriptor.source ||
        held.density !== density
      )
        throw new Error("Map character media contains another design.");
      return { ...held.catalog, designs: { [profile]: design } };
    }),
  );
  signal.throwIfAborted();
  const prepared = combined.get(base)?.get(key);
  if (prepared) return prepared;
  const detail = catalogs.filter((catalog) => catalog !== null);
  if (!detail.length) return base;
  const result = mergeCharacterCatalogs([
    selectCharacterCatalog(base, selected),
    ...detail,
  ]);
  const held = combined.get(base) ?? new Map<string, CharacterCatalog>();
  held.set(key, result);
  if (held.size > 8) held.delete(held.keys().next().value!);
  combined.set(base, held);
  return result;
};

/** Screen-space resampling preserves temporal and spatial contracts independently of packed frame positions. */
const matchingAtlas = (
  source: CharacterAssetSheet,
  target: CharacterAssetSheet,
  scale: number,
) =>
  source.z === target.z &&
  source.bodyRegions === target.bodyRegions &&
  Boolean(source.depth) === Boolean(target.depth) &&
  source.fourTone?.reference === target.fourTone?.reference &&
  source.fourTone?.original === target.fourTone?.original &&
  canonicalJson(source.fourTone?.references ?? null) ===
    canonicalJson(target.fourTone?.references ?? null) &&
  Boolean(source.fourTone) === Boolean(target.fourTone) &&
  Boolean(source.fourTone?.channels) === Boolean(target.fourTone?.channels) &&
  // Resampling changes palette-entry order and can remove a subpixel surface, but cannot add a dye.
  matchingDyeMasks(source.fourTone?.channels, target.fourTone?.channels) &&
  canonicalJson(source.fourTone?.tints ?? null) ===
    canonicalJson(target.fourTone?.tints ?? null) &&
  canonicalJson(source.intensityTint ?? null) ===
    canonicalJson(target.intensityTint ?? null) &&
  source.palette?.channel === target.palette?.channel &&
  canonicalJson(Object.keys(source.palette?.images ?? {}).sort()) ===
    canonicalJson(Object.keys(target.palette?.images ?? {}).sort()) &&
  canonicalJson(source.palette?.intensityTints ?? null) ===
    canonicalJson(target.palette?.intensityTints ?? null) &&
  source.layout.cell * scale === target.layout.cell &&
  (source.layout.pixelsPerUnit ?? 64) * scale === (target.layout.pixelsPerUnit ?? 64) &&
  canonicalJson(source.layout.facings ?? null) ===
    canonicalJson(target.layout.facings ?? null) &&
  canonicalJson(source.layout.frameMs ?? null) ===
    canonicalJson(target.layout.frameMs ?? null) &&
  canonicalJson(
    Object.entries(source.layout.clips)
      .map(([name, rows]) => [name, rows.map((row) => row.length)])
      .sort(),
  ) ===
    canonicalJson(
      Object.entries(target.layout.clips)
        .map(([name, rows]) => [name, rows.map((row) => row.length)])
        .sort(),
    ) &&
  Object.keys(target.layout.clips).every((name) =>
    ["stand", "idle", "walk"].includes(name),
  ) &&
  (source.layout.ground
    ? Boolean(
        target.layout.ground &&
          source.layout.ground.x * scale === target.layout.ground.x &&
          source.layout.ground.y * scale === target.layout.ground.y,
      )
    : !target.layout.ground);

/** Density tiers may omit tiny surfaces while keeping every remaining material identity. */
const matchingDyeMasks = (source?: string, target?: string) => {
  if (Boolean(source) !== Boolean(target)) return false;
  const channels = new Set(characterDyeMask(source));
  return [...new Set(characterDyeMask(target))].every(
    (channel) => channel === "0" || channels.has(channel),
  );
};
