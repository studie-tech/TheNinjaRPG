import type { CharacterModelProfile } from "@/validators/characterModel";
import { nativeCharacterDesign } from "./nativeCharacterDesign";

/** A bounded native definition for authoring and transport regressions; no artwork download is needed. */
export const nativeCharacterModel = (profile = "shirt"): CharacterModelProfile => {
  const design = nativeCharacterDesign();
  const body = () => ({
    main: [
      {
        media: {
          url: "https://uploadthing.b-cdn.net/f/native-model-fixture",
          sha256: "a".repeat(64),
          bytes: 100,
          decodedBytes: 200,
        },
        parts: [{ node: "Outfit", skinned: true }],
        attachments: [],
      },
    ],
  });
  return {
    version: 1,
    format: "model",
    profile,
    metadata: {
      category: design.category,
      replacementSlots: design.replacementSlots,
      replacesBodyParts: design.replacesBodyParts,
      defaultColor: design.defaultColor,
      defaultEyes: design.defaultEyes,
      materialPalette: design.materialPalette,
    },
    identity: {},
    variants: { male: body(), female: body() },
    presentation: { surfaces: design.surfaces, thumbnails: design.thumbnails },
  };
};
