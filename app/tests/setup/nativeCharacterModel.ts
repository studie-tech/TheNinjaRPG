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

/** Physical hand fixtures bind equipment motion to a separate body without borrowing its geometry. */
export const nativeCharacterEquipment = (
  rig: CharacterModelProfile,
  profile = "weapon",
): CharacterModelProfile => {
  const model = nativeCharacterModel(profile);
  model.metadata.replacementSlots = [];
  model.metadata.replacesBodyParts = [];
  for (const body of ["male", "female"] as const) {
    const source = model.variants[body],
      main = source.main[0]!;
    main.media = { ...main.media, url: `${main.media.url}-${profile}-right` };
    main.parts[0]!.skinned = false;
    main.attachments = [{ node: "Outfit", bone: "hand_r" }];
    const left = structuredClone(main);
    left.media = { ...main.media, url: `${main.media.url}-left` };
    left.attachments[0]!.bone = "hand_l";
    source.offhand = [left];
    const bodyRig = rig.variants[body].main[0]!;
    const motions = () => ({
      rig: { media: bodyRig.media, parts: bodyRig.parts },
      animations: nativeCharacterAnimations(),
    });
    source.motionSets = { main: motions(), offhand: motions() };
  }
  return model;
};
