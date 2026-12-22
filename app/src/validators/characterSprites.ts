import { z } from "zod";

/** Equipment palettes supported by the bundled atlas selections and staff editors. */
export const characterColors = [
  "black",
  "blue",
  "brown",
  "gray",
  "green",
  "orange",
  "purple",
  "red",
  "white",
  "yellow",
  "gold",
  "silver",
] as const;
/** Atlas body keys selected by the player's gender or a staff preview recipe. */
export const characterBodyStyles = ["male", "female"] as const;
/** Stable atlas channel order: append materials without renumbering published colour masks. */
export const characterMaterials = [
  "cloth",
  "metal",
  "wood",
  "trim",
  "secondary",
  "leather",
  "gem",
  "fur",
] as const;
export const characterColorValidator = z
  .string()
  .min(1)
  .max(32)
  .regex(/^[a-z0-9_-]+$/);
/** Cloth zones refer to the natural region IDs encoded in the lossless depth atlases. */
export const characterDyeZones = ["top", "trousers", "wraps", "footwear"] as const;
export const characterDyeRegions = {
  top: [1, 2],
  trousers: [5, 6],
  wraps: [3, 4],
  footwear: [7],
} as const;
export type CharacterDyeZone = (typeof characterDyeZones)[number];
export const characterMaterialColorsValidator = z.partialRecord(
  z.enum([...characterMaterials, ...characterDyeZones]),
  characterColorValidator.nullable(),
);
export type CharacterMaterial = (typeof characterMaterials)[number];
export type CharacterMaterialColors = z.infer<typeof characterMaterialColorsValidator>;
/** Nullable variant fields inherit the item; unconfigured items have no equipment layer. */
export const characterItemFields = z.object({
  characterProfile: z
    .string()
    .min(1)
    .max(32)
    .regex(/^[a-zA-Z0-9_-]+$/)
    .nullable()
    .default(null),
  characterColor: characterColorValidator.nullable().default(null),
  characterMaterialColors: characterMaterialColorsValidator.nullable().default(null),
});
export type CharacterEquipmentProfile = string;
export type CharacterColor = string;
export type CharacterBody = (typeof characterBodyStyles)[number];
/** Shared clip names for authored layouts, renderer playback and editor choices. */
export const characterAnimationNames = [
  "stand",
  "idle",
  "combat",
  "walk",
  "slash",
  "thrust",
  "spellcast",
  "shoot",
  "hurt",
  "punch",
  "throw",
  "crossbow",
  "block",
  "die",
] as const;
export type CharacterAnimationName = (typeof characterAnimationNames)[number];
/** Explicit previews expose every supported motion without substituting action families. */
export const characterPreviewAnimationNames = characterAnimationNames;
/** North, lower-left, south, lower-right, upper-left and upper-right facings. */
export type CharacterDirection = 0 | 1 | 2 | 3 | 4 | 5;
/** A visual layer; slot replaces base clothing and mirror flips off-hand equipment. */
type CharacterLayer = {
  profile: string;
  color: string;
  eyes?: string;
  mirror?: boolean;
  slot?: string;
  materialColors?: CharacterMaterialColors;
};
export type SpriteLayer = CharacterLayer & {
  /** An NPC override can replace an authored garment before the model directory is available. */
  baseGarment?: CharacterLayer;
};
/** Serializable public artwork recipe without raw inventory IDs, stats or content URLs. */
export type SpriteAppearance = {
  /** A fitted NPC costume may dress an original summon independently of its caster. */
  npcOutfit?: true;
  version: 1;
  body: CharacterBody;
  layers: SpriteLayer[];
};
/** An opaque cue ID retriggers repeated attacks without revealing the underlying action ID. */
export type SpriteAction = {
  id: string;
  animation: CharacterAnimationName;
  longitude: number;
  latitude: number;
};
