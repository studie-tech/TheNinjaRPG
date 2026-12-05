import { z } from "zod";
import {
  CHARACTER_CONFIG_MAX_BYTES,
  characterCategories,
  characterConfigValidator,
  characterMediaUrlValidator,
} from "@/validators/characterAsset";
import { characterMediaCatalogValidator } from "@/validators/characterMedia";

/** Immutable compressed design identity; the digest covers the delivered gzip bytes. */
export const characterManifestReferenceValidator = z.object({
  format: z.literal("model").optional(),
  url: characterMediaUrlValidator,
  sha256: z.string().regex(/^[a-f0-9]{64}$/),
  bytes: z.number().int().positive().max(CHARACTER_CONFIG_MAX_BYTES),
  category: z.enum(characterCategories),
});

const { variants: _variants, ...metadata } = characterConfigValidator.shape;

/** A design shares its atlas tables between gameplay and the staff editor. */
export const characterManifestValidator = z.object({
  version: z.literal(1),
  profile: z.string().min(1).max(32),
  metadata: z.object(metadata),
  catalog: characterMediaCatalogValidator,
});

export type CharacterManifestReference = z.infer<
  typeof characterManifestReferenceValidator
>;
export type CharacterManifest = z.infer<typeof characterManifestValidator>;

/** Small seed index contains display identities and immutable files, never expanded pose tables. */
export const characterCatalogIndexValidator = z.object({
  version: z.literal(1),
  revision: z.string().regex(/^[a-f0-9]{64}$/),
  profiles: z.record(
    z.string().min(1).max(32),
    z.object({
      name: z.string().min(1).max(191),
      image: characterMediaUrlValidator,
      hidden: z.boolean(),
      manifest: characterManifestReferenceValidator,
    }),
  ),
});
export type CharacterCatalogIndex = z.infer<typeof characterCatalogIndexValidator>;
