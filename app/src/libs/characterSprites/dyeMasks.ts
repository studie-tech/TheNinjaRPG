import { characterMaterials } from "@/validators/characterSprites";

/** Expand bounded palette masks; runs keep detailed painted atlases within the design-size limit. */
export const characterDyeMask = (encoded?: string) => {
  if (!encoded) return "";
  if (encoded.length > 65535) throw new Error("Character dye mask is too large");
  if (!encoded.startsWith("~")) {
    if (!/^[0-8]+$/.test(encoded)) throw new Error("Invalid character dye mask");
    return encoded;
  }
  const runs: string[] = [];
  let length = 0;
  for (const run of encoded.slice(1).split(",")) {
    if (!/^[0-8]:[1-9]\d{0,4}$/.test(run))
      throw new Error("Invalid character dye mask run");
    const count = Number(run.slice(2));
    length += count;
    if (length > 65535) throw new Error("Character dye mask is too large");
    runs.push(run.charAt(0).repeat(count));
  }
  return runs.join("");
};

/** Enforce the same bounded painted-surface contract before publication and browser recolouring. */
export const readCharacterModelDyeMask = (metadata: CharacterModelDyeMask) => {
  const { width, height, surface, region, reference, channels } = metadata;
  if (
    metadata.version !== 1 ||
    !Number.isInteger(width) ||
    !Number.isInteger(height) ||
    width < 1 ||
    height < 1 ||
    width * height > 2048 * 2048 ||
    !Number.isInteger(surface) ||
    surface < 1 ||
    surface > 8 ||
    !Number.isInteger(region) ||
    region < 0 ||
    region > 7 ||
    !Number.isFinite(reference) ||
    (metadata.fixedZero !== undefined && typeof metadata.fixedZero !== "boolean") ||
    (metadata.references !== undefined &&
      (!Array.isArray(metadata.references) ||
        metadata.references.length > characterMaterials.length ||
        metadata.references.some((value) => !Number.isFinite(value) || value <= 0))) ||
    (metadata.identityChannels !== undefined &&
      (!Array.isArray(metadata.identityChannels) ||
        metadata.identityChannels.length > characterMaterials.length ||
        metadata.identityChannels.some(
          (value) => value !== "skin" && value !== "eyes" && value !== "hair",
        ))) ||
    !Array.isArray(channels) ||
    channels.length > 256
  )
    throw new Error("Character model texture labels are invalid");
  let length = 0;
  const masks = channels.map((encoded) => {
    const mask = characterDyeMask(encoded);
    length += mask.length;
    if (length > width * height)
      throw new Error("Character model dye mask is too long");
    return mask;
  });
  if (length !== width * height)
    throw new Error("Character model dye mask does not match its texture");
  const decoded = masks.join("");
  if (metadata.identityChannels) {
    for (let i = 0; i < decoded.length; i++)
      if (decoded.charCodeAt(i) - 48 > metadata.identityChannels.length)
        throw new Error("Missing character identity channel");
  }
  return decoded;
};

export type CharacterModelDyeMask = {
  version: 1;
  width: number;
  height: number;
  surface: number;
  region: number;
  reference: number;
  original?: boolean;
  /** Unpainted emblems retain their authored colour even when the garment's base colour changes. */
  fixedZero?: boolean;
  /** Painted surfaces keep their individual shading range when one texture carries several materials. */
  references?: number[];
  /** A painted face can tint skin, brows and irises separately while keeping highlights fixed. */
  identityChannels?: ("skin" | "hair" | "eyes")[];
  channels: string[];
};
