import type { SpriteAppearance } from "@/validators/characterSprites";

/** Lemu shares a single appearance across story scenes and Academy battles. */
export const LEMU_APPEARANCE: SpriteAppearance = {
  version: 1,
  body: "female",
  layers: [
    { slot: "body", profile: "body", color: "light" },
    { slot: "shirt", profile: "leather", color: "purple" },
    { slot: "legs", profile: "leggings", color: "black" },
    { slot: "feet", profile: "boots", color: "black" },
    { slot: "head", profile: "head-soft", color: "light", eyes: "blue" },
    { slot: "hair", profile: "hair-long", color: "purple" },
    { slot: "gloves", profile: "gloves", color: "red" },
    { slot: "armarmour", profile: "armarmour", color: "red" },
    { slot: "belt", profile: "belt", color: "red" },
    { slot: "mask", profile: "mask", color: "black" },
  ],
};
