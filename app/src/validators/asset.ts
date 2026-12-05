import { z } from "zod";
import { GameAssetTypes } from "@/drizzle/constants";
import { characterConfigValidator } from "@/validators/characterAsset";
import { characterManifestReferenceValidator } from "@/validators/characterManifest";

/** Asset edit payload shared by content forms and server mutation validation. */
const gameAssetFields = z.object({
  characterConfig: characterConfigValidator.nullable().optional(),
  characterManifest: characterManifestReferenceValidator
    .extend({ format: z.literal("model") })
    .nullable()
    .optional(),
  name: z.string().min(1).max(191),
  image: z.url(),
  frames: z.coerce.number().int().min(1).max(100),
  speed: z.coerce.number().int().min(1).max(100),
  type: z.enum(GameAssetTypes),
  licenseDetails: z.string().max(512),
  onInitialBattleField: z.boolean(),
  hidden: z.coerce.boolean().optional(),
  url: z.union([z.url(), z.literal("")]).optional(),
  folder: z
    .string()
    .max(191)
    .regex(/^[a-zA-Z0-9]*$/, "Folder name can only contain letters and numbers")
    .optional(),
});

/** Named asset creation shares only its editable library identity fields. */
export const gameAssetCreationValidator = gameAssetFields.pick({
  name: true,
  type: true,
  folder: true,
});

/** Character designs omit credit metadata; other media retain their licence requirements. */
export const gameAssetValidator = gameAssetFields.superRefine((asset, ctx) => {
  if (asset.type === "CHARACTER") {
    if (!asset.characterConfig && !asset.characterManifest)
      ctx.addIssue({
        code: "custom",
        path: ["characterManifest"],
        message: "Prepare a native model before saving this design.",
      });
    return;
  }
  if (!asset.licenseDetails)
    ctx.addIssue({
      code: "custom",
      path: ["licenseDetails"],
      message: "License details are required.",
    });
  if (asset.url === "")
    ctx.addIssue({ code: "custom", path: ["url"], message: "Invalid URL" });
});

export type ZodGameAssetType = z.output<typeof gameAssetValidator>;
export type ZodGameAssetInput = z.input<typeof gameAssetValidator>;
