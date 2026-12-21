import { z } from "zod";
import { characterColors } from "@/validators/characterSprites";

/** Uncovered clothing and removable accessories; equipped designs retain their own appearance. */
export const starterClothingValidator = z.strictObject({
  top: z.enum(characterColors),
  trousers: z.enum(characterColors),
  footwear: z.enum(characterColors),
});
export const spriteAccessoriesValidator = z.strictObject({
  eyeWrap: z.boolean(),
  glasses: z.boolean(),
  piercing: z.boolean(),
});
export const spriteWardrobeValidator = z.strictObject({
  clothing: starterClothingValidator,
  accessories: spriteAccessoriesValidator,
  /** Authored base for an AI copy whose portrait alone is ambiguous. */
  npcBase: z.enum(["shipwright", "zombie-villager"]).optional(),
});
export type StarterClothing = z.infer<typeof starterClothingValidator>;
export type SpriteAccessories = z.infer<typeof spriteAccessoriesValidator>;
export type SpriteWardrobe = z.infer<typeof spriteWardrobeValidator>;
export const defaultStarterClothing: StarterClothing = {
  top: "black",
  trousers: "black",
  footwear: "brown",
};
export const defaultSpriteAccessories: SpriteAccessories = {
  eyeWrap: false,
  glasses: false,
  piercing: false,
};
export const defaultSpriteWardrobe: SpriteWardrobe = {
  clothing: defaultStarterClothing,
  accessories: defaultSpriteAccessories,
};

/** Coordinated starting outfits use the same independent palettes as later appearance editing. */
export const starterClothingPalettes = [
  { name: "Ink", clothing: defaultStarterClothing },
  { name: "Indigo", clothing: { top: "blue", trousers: "black", footwear: "brown" } },
  { name: "Forest", clothing: { top: "green", trousers: "gray", footwear: "brown" } },
  { name: "Wine", clothing: { top: "red", trousers: "black", footwear: "brown" } },
  { name: "Ivory", clothing: { top: "white", trousers: "black", footwear: "black" } },
  { name: "Violet", clothing: { top: "purple", trousers: "gray", footwear: "black" } },
] as const satisfies readonly { name: string; clothing: StarterClothing }[];

/** Swatches describe the artist-authored palettes rather than applying a CSS tint to artwork. */
export const clothingSwatches: Record<(typeof characterColors)[number], string> = {
  black: "#232b35",
  blue: "#365d99",
  brown: "#79563c",
  gray: "#7d8690",
  green: "#3c755b",
  orange: "#c97236",
  purple: "#79538b",
  red: "#963d4c",
  white: "#e9e5d7",
  yellow: "#d6b448",
  gold: "#ac8c3b",
  silver: "#b1b8c1",
};
