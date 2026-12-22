import { ItemSlots } from "@/drizzle/constants";
import type { SpriteAppearance } from "@/validators/characterSprites";
import {
  faceShapeProfiles,
  faceShapes,
  facialHairStyleProfiles,
  facialHairStyles,
  hairStyleProfiles,
  hairstyles,
} from "@/validators/register";

const featureProfiles: Record<string, string> = {
  ...faceShapeProfiles,
  ...hairStyleProfiles,
  ...facialHairStyleProfiles,
  Scar: "scar",
  Tattoo: "tattoo",
};

/** Natural traits are selectable only when their authored design is published. */
export const characterFeatureProfiles = Object.values(featureProfiles);

/** Resolve trait artwork independently of colour attributes and choices without artwork. */
export const characterFeatureProfile = (trait: string) => featureProfiles[trait];

/** Keep core choices usable while discovery loads; a completed discovery uses its exact published IDs. */
export const characterFeatureOptions = (
  profiles: readonly string[] = ["head-hard", "head-soft", "hair-short"],
) => {
  const published = new Set(profiles);
  const available = (trait: string) => {
    const profile = characterFeatureProfile(trait);
    return !profile || published.has(profile);
  };
  return {
    face: faceShapes.filter(available),
    hairstyle: hairstyles.filter(available),
    facialHair: facialHairStyles.filter(available),
    scar: published.has("scar"),
    tattoo: published.has("tattoo"),
  };
};

const hairProfiles = new Set<string>(Object.values(hairStyleProfiles));
const headProfiles = new Set<string>(Object.values(faceShapeProfiles));
const beardProfiles = new Set<string>(Object.values(facialHairStyleProfiles));

/** Omit unsupported equipment and substitute traits only in the rendered view. Required designs still pass through source validation. */
export const resolveCharacterFeatures = (
  saved: SpriteAppearance,
  available: (id: string) => boolean,
  awaitingModel?: (id: string) => boolean,
): SpriteAppearance => {
  if (saved.layers.every(({ profile }) => available(profile))) return saved;
  const layers = saved.layers.flatMap((layer) => {
    const { profile } = layer;
    if (available(profile)) return [layer];
    // A listed item without a native model must not hide the rest of the outfit.
    if (awaitingModel?.(profile)) {
      if (layer.baseGarment) return [layer.baseGarment];
      if (ItemSlots.some((slot) => slot !== "NONE" && slot === layer.slot)) return [];
    }
    if (hairProfiles.has(profile)) return [{ ...layer, profile: "hair-short" }];
    if (headProfiles.has(profile)) return [{ ...layer, profile: "head-hard" }];
    if (beardProfiles.has(profile) || profile === "scar" || profile === "tattoo")
      return [];
    return [layer];
  });
  return { ...saved, layers };
};
