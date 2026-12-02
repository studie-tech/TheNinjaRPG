import { z } from "zod";
import {
  characterConfigValidator,
  characterLayoutValidator,
  characterMediaUrlValidator,
  characterSheetValidator,
} from "@/validators/characterAsset";

const index = z.number().int().min(0).max(65535);
const fourTone = characterSheetValidator.shape.fourTone
  .unwrap()
  .omit({ channels: true })
  .extend({ channels: index.optional() });
const sheet = characterSheetValidator
  .omit({
    image: true,
    depth: true,
    palette: true,
    layout: true,
    travel: true,
    offhand: true,
    fourTone: true,
    intensityTint: true,
  })
  .extend({
    image: index,
    depth: index.optional(),
    palette: index.optional(),
    layout: index,
    travel: index.optional(),
    offhand: index.optional(),
    fourTone: z.union([index, fourTone]).optional(),
    intensityTint: z
      .union([index, characterSheetValidator.shape.intensityTint.unwrap()])
      .optional(),
  });
const metadata = characterConfigValidator.shape;

/** Bounded shared tables for immutable character media on the CDN. */
export const characterMediaCatalogValidator = z.object({
  version: z.union([z.literal(1), z.literal(2)]),
  entries: z
    .record(z.string().max(191), z.array(index).min(1).max(16))
    .refine((entries) => Object.keys(entries).length <= 256),
  layouts: z.array(characterLayoutValidator).min(1).max(64),
  palettes: z
    .array(
      characterSheetValidator.shape.palette.unwrap().extend({
        images: z
          .record(z.string().max(32), index)
          .refine((images) => Object.keys(images).length <= 32),
      }),
    )
    .max(32),
  images: z.array(characterMediaUrlValidator).min(1).max(256),
  sheets: z.array(sheet).min(1).max(2048),
  masks: z
    .array(characterSheetValidator.shape.fourTone.unwrap().shape.channels.unwrap())
    .max(2048)
    .optional(),
  fourTones: z.array(fourTone).max(2048).optional(),
  intensityTints: z
    .array(characterSheetValidator.shape.intensityTint.unwrap())
    .max(2048)
    .optional(),
  designs: z
    .record(
      z.string().max(32),
      z.object({
        category: metadata.category,
        replacementSlots: metadata.replacementSlots,
        replacesBodyParts: metadata.replacesBodyParts,
        defaultColor: metadata.defaultColor,
        defaultEyes: metadata.defaultEyes,
        twoHandedAnimations: metadata.twoHandedAnimations,
        materialLabels: metadata.materialLabels,
        materialPalette: metadata.materialPalette,
      }),
    )
    .refine((designs) => Object.keys(designs).length === 1),
});
