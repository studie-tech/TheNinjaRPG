import type { CharacterModelDesign } from "@/validators/characterModel";

/** Small native discovery fixture with deliberately asymmetric body surfaces. */
export const nativeCharacterDesign = (): CharacterModelDesign => ({
  format: "model",
  category: "equipment",
  replacementSlots: ["shirt"],
  replacesBodyParts: ["torso", "upper-arms"],
  defaultColor: "original",
  defaultEyes: "blue",
  materialPalette: { red: [0.6, 0.1, 0.1], blue: [0.1, 0.1, 0.6] },
  identity: {},
  surfaces: {
    male: { materials: ["cloth", "trim"], regions: [1, 2] },
    female: { materials: ["cloth"], regions: [1] },
  },
  held: false,
  thumbnails: {
    male: {
      image: "https://uploadthing.b-cdn.net/f/native-design-fixture",
      x: 128,
      y: 0,
    },
    female: {
      image: "https://uploadthing.b-cdn.net/f/native-design-fixture",
      x: 256,
      y: 0,
    },
  },
});
