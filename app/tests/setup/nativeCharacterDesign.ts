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

/** A small model directory for browsing and editing the starter outfit. */
export const nativeCharacterLibrary = () => {
  const row = (id: string, overrides: Partial<CharacterModelDesign> = {}) => ({
    id,
    name: `Character ${id}`,
    hidden: false,
    characterManifest: null,
    characterConfig: { ...nativeCharacterDesign(), ...overrides },
  });
  const natural = {
    replacementSlots: [],
    replacesBodyParts: [],
    defaultColor: "light",
  };
  const hair = {
    ...natural,
    category: "hair",
    defaultColor: "black",
    identity: { hair: ["black", "red"] },
  } satisfies Partial<CharacterModelDesign>;
  const weapon = { held: true, replacementSlots: [], replacesBodyParts: [] };
  return [
    row("body", { ...natural, category: "body" }),
    row("head-hard", { ...natural, category: "head" }),
    row("head-soft", { ...natural, category: "head" }),
    row("hair-short", hair),
    row("hair-long", hair),
    row("shirt", {
      defaultColor: "blue",
      materialPalette: {
        ...nativeCharacterDesign().materialPalette,
        black: [0.01, 0.01, 0.01],
        gray: [0.3, 0.3, 0.3],
      },
    }),
    row("pants", {
      defaultColor: "black",
      replacementSlots: ["legs"],
      replacesBodyParts: ["hips", "legs"],
    }),
    row("sandals", {
      defaultColor: "brown",
      replacementSlots: ["feet"],
      replacesBodyParts: ["feet"],
    }),
    row("legarmour", { replacementSlots: [], replacesBodyParts: ["legs"] }),
    row("leggings", { replacementSlots: [], replacesBodyParts: ["hips"] }),
    row("leather"),
    row("robe"),
    row("plate", {
      surfaces: {
        male: { materials: ["metal", "trim"], regions: [] },
        female: { materials: ["metal"], regions: [] },
      },
      materialLabels: { metal: "Plate" },
      materialPalette: {
        ...nativeCharacterDesign().materialPalette,
        silver: [0.8, 0.8, 0.8],
      },
    }),
    row("katana", weapon),
    row("great-katana", weapon),
  ];
};
