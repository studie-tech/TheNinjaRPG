import { z } from "zod";
import {
  characterConfigValidator,
  characterIntensityTintValidator,
  characterMediaUrlValidator,
} from "@/validators/characterAsset";
import { characterCatalogIndexValidator } from "@/validators/characterManifest";

const resource = z.object({
  url: characterMediaUrlValidator,
  sha256: z.string().regex(/^[a-f0-9]{64}$/),
  bytes: z
    .number()
    .int()
    .positive()
    .max(8 * 1024 * 1024),
});

const texture = resource.extend({
  width: z.number().int().min(1).max(2048),
  height: z.number().int().min(1).max(2048),
});

/** Model geometry and declared image dependencies are immutable raw media resources. */
export const characterModelMediaValidator = resource.extend({
  decodedBytes: z
    .number()
    .int()
    .min(20)
    .max(32 * 1024 * 1024),
  textures: z
    .array(texture)
    .max(16)
    .optional()
    .refine(
      (textures) =>
        !textures ||
        new Set(textures.map((entry) => entry.sha256)).size === textures.length,
      "Declare each shared model image only once.",
    ),
});

const variant = z.object({
  media: characterModelMediaValidator,
  parts: z
    .array(
      z.object({
        node: z.string().min(1).max(128),
        part: z.string().min(1).max(64).optional(),
        skinned: z.boolean(),
      }),
    )
    .min(1)
    .max(64),
  attachments: z
    .array(
      z.object({
        node: z.string().min(1).max(128),
        bone: z.string().min(1).max(64),
      }),
    )
    .max(32),
});

const body = z.object({
  main: z.array(variant).min(1).max(4),
  offhand: z.array(variant).min(1).max(4).optional(),
});
const {
  category,
  replacementSlots,
  replacesBodyParts,
  defaultColor,
  defaultEyes,
  materialLabels,
  materialPalette,
  twoHandedAnimations,
} = characterConfigValidator.shape;

/** Small profile definitions preserve appearance semantics without downloading sprite pose tables. */
export const characterModelProfileValidator = z.object({
  version: z.literal(1),
  format: z.literal("model"),
  profile: z.string().min(1).max(32),
  metadata: z
    .object({
      category,
      replacementSlots,
      replacesBodyParts,
      defaultColor,
      defaultEyes,
      materialLabels,
      materialPalette,
      twoHandedAnimations,
    })
    .refine(
      (metadata) =>
        !metadata.twoHandedAnimations?.length ||
        (metadata.category === "equipment" &&
          new Set(metadata.twoHandedAnimations).size ===
            metadata.twoHandedAnimations.length),
      "Two-handed poses belong to equipment and must be unique.",
    ),
  identity: z.partialRecord(
    z.enum(["skin", "hair", "eyes"]),
    z
      .record(z.string().min(1).max(32), characterIntensityTintValidator)
      .refine(
        (colors) => Object.keys(colors).length <= 32,
        "Provide at most 32 identity colours.",
      ),
  ),
  variants: z.object({ male: body, female: body }),
});

export type CharacterModelProfile = z.infer<typeof characterModelProfileValidator>;

/** The baseline catalog carries display identities and compressed profile references only. */
export const characterModelIndexValidator = characterCatalogIndexValidator.extend({
  format: z.literal("model"),
});
export type CharacterModelIndex = z.infer<typeof characterModelIndexValidator>;
