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
