import type {
  CharacterModelAnimations,
  CharacterModelProfile,
} from "@/validators/characterModel";
import { characterAnimationNames } from "@/validators/characterSprites";
import { nativeCharacterDesign } from "./nativeCharacterDesign";

/** Complete immutable motion references for custom-rig loading and ownership regressions. */
export const nativeCharacterAnimations = (): CharacterModelAnimations =>
  Object.fromEntries(
    characterAnimationNames
      .filter((name) => name !== "stand")
      .map((name) => [
        name,
        {
          url: `https://uploadthing.b-cdn.net/f/custom-motion-${name}`,
          sha256: "e".repeat(64),
          bytes: 100,
          decodedBytes: 200,
        },
      ]),
  ) as CharacterModelAnimations;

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
