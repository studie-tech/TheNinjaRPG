import { z } from "zod";
import {
  characterConfigValidator,
  characterLayoutValidator,
  characterMediaUrlValidator,
  characterSheetValidator,
} from "@/validators/characterAsset";

const index = z.number().int().min(0).max(65535);
const sheet = characterSheetValidator
  .omit({
    image: true,
    depth: true,
    palette: true,
    layout: true,
    travel: true,
    offhand: true,
  })
  .extend({
    image: index,
    depth: index.optional(),
    palette: index.optional(),
    layout: index,
    travel: index.optional(),
    offhand: index.optional(),
  });
const metadata = characterConfigValidator.shape;

/** Bounded shared tables for immutable character media on the CDN. */
export const characterMediaCatalogValidator = z.object({
  version: z.literal(1),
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
      }),
    )
    .refine((designs) => Object.keys(designs).length === 1),
});
