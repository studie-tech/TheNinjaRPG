import type { SpriteAppearance } from "@/validators/characterSprites";

/** Lemu shares a single appearance across story scenes and Academy battles. */
export const LEMU_APPEARANCE: SpriteAppearance = {
  version: 1,
  body: "female",
  layers: [
    { slot: "body", profile: "body", color: "light" },
    {
      slot: "CHEST",
      profile: "tactical-cuirass",
      color: "black",
      materialColors: {
        cloth: "black",
        metal: "red",
        leather: "black",
        trim: "black",
        secondary: "red",
      },
    },
    { slot: "legs", profile: "pants", color: "black" },
    { slot: "feet", profile: "boots", color: "black" },
    { slot: "head", profile: "head-soft", color: "light", eyes: "blue" },
    { slot: "hair", profile: "hair-long", color: "purple" },
    {
      slot: "gloves",
      profile: "gloves",
      color: "black",
      materialColors: {
        cloth: "black",
        leather: "black",
        metal: "black",
        secondary: "red",
      },
    },
    {
      slot: "belt",
      profile: "belt",
      color: "red",
      materialColors: { cloth: "red", leather: "red", metal: "gray", trim: "black" },
    },
    { slot: "mask", profile: "mask", color: "black" },
  ],
};
