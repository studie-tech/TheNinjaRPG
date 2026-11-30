import { z } from "zod";
import { characterMediaUrlValidator } from "@/validators/characterAsset";
import { characterMediaCatalogValidator } from "@/validators/characterMedia";
import { characterAnimationNames } from "@/validators/characterSprites";

/** A clip is an immutable CDN media manifest; application design records remain in tRPC. */
export const characterPreviewManifestValidator = z.object({
  version: z.literal(1),
  profile: z.string().min(1).max(32),
  source: z.string().regex(/^[a-f0-9]{64}$/),
  revision: z.string().regex(/^[a-f0-9]{64}$/),
  animation: z.enum(characterAnimationNames),
  catalog: characterMediaCatalogValidator,
});

export type CharacterPreviewManifest = z.infer<
  typeof characterPreviewManifestValidator
>;

/** A small per-design index keeps animation URLs out of gameplay and editor catalog payloads. */
export const characterPreviewIndexValidator = z.object({
  version: z.literal(1),
  profile: z.string().min(1).max(32),
  source: z.string().regex(/^[a-f0-9]{64}$/),
  revision: z.string().regex(/^[a-f0-9]{64}$/),
  clips: z.partialRecord(z.enum(characterAnimationNames), characterMediaUrlValidator),
});
export type CharacterPreviewIndex = z.infer<typeof characterPreviewIndexValidator>;
