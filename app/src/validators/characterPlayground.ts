import { z } from "zod";
import { characterPreviewAnimation } from "@/libs/characterSprites/actions";
import {
  characterAnimationNames,
  characterBodyStyles,
  characterColorValidator,
  characterMaterialColorsValidator,
} from "@/validators/characterSprites";

/** Share an appearance recipe without embedding source art, inventory data or external URLs. */
export const characterPlaygroundRecipeValidator = z.strictObject({
  version: z.literal(1),
  body: z.enum(characterBodyStyles),
  layers: z
    .array(
      z.strictObject({
        profile: z
          .string()
          .min(1)
          .max(32)
          .regex(/^[a-zA-Z0-9_-]+$/),
        color: characterColorValidator,
        eyes: characterColorValidator.optional(),
        slot: z
          .string()
          .min(1)
          .max(32)
          .regex(/^[a-zA-Z0-9_-]+$/),
        mirror: z.boolean().optional(),
        materialColors: characterMaterialColorsValidator.optional(),
        enabled: z.boolean(),
      }),
    )
    .min(1)
    .max(32)
    .refine(
      (layers) => new Set(layers.map((layer) => layer.slot)).size === layers.length,
      "Each layer needs its own slot.",
    ),
  animation: z.enum(characterAnimationNames).transform(characterPreviewAnimation),
  direction: z.union([
    z.literal(0),
    z.literal(1),
    z.literal(2),
    z.literal(3),
    z.literal(4),
    z.literal(5),
  ]),
});
export type CharacterPlaygroundRecipe = z.infer<
  typeof characterPlaygroundRecipeValidator
>;
export type CharacterPreviewInspection = {
  direction: CharacterPlaygroundRecipe["direction"];
  playing: boolean;
  /** Seconds into the selected motion; independent of sprite sampling and display density. */
  time: number;
  origin?: number;
};
