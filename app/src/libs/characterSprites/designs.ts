import { characterDyeMask } from "@/libs/characterSprites/dyeMasks";
import type { CharacterConfig } from "@/validators/characterAsset";
import { characterBodyParts } from "@/validators/characterAsset";
import type { CharacterModelDesign } from "@/validators/characterModel";
import type { CharacterBody, CharacterMaterial } from "@/validators/characterSprites";
import {
  characterBodyStyles,
  characterDyeRegions,
  characterDyeZones,
  characterMaterials,
} from "@/validators/characterSprites";

/** Metadata shared by native discovery and explicit sheet authoring. */
export type CharacterDesignConfig = CharacterConfig | CharacterModelDesign;

/** Display authored design names consistently in wardrobe cards and equipment editors. */
export const characterDesignName = (name: string) =>
  name
    .replace(/^Character\s+/i, "")
    .replace(/[-_]/g, " ")
    .replace(/\b\w/g, (letter) => letter.toUpperCase());

/** Offer palettes only when the chosen artwork provides them on every requested body. */
export const characterDesignColors = (
  config: CharacterDesignConfig,
  bodies: readonly CharacterBody[] = characterBodyStyles,
  material?: CharacterMaterial,
) => {
  if ("format" in config) {
    if (material)
      return bodies.every((body) => config.surfaces[body].materials.includes(material))
        ? Object.keys(config.materialPalette ?? {}).sort()
        : [];
    const identity = ["body", "head"].includes(config.category)
      ? config.identity.skin
      : ["hair", "beard"].includes(config.category)
        ? config.identity.hair
        : undefined;
    return [
      ...new Set([
        config.defaultColor,
        ...(identity ?? []),
        // Sculpted faces can have a dyed surface in addition to the actor's skin tone.
        ...(!identity || config.category === "head"
          ? Object.keys(config.materialPalette ?? {})
          : []),
      ]),
    ].sort();
  }
  const colors = bodies.map((body) => {
    const sheets =
      config.variants[`${body}/${config.defaultColor}/${config.defaultEyes}`] ?? [];
    const mapped =
      material &&
      sheets.some((sheet) =>
        characterDyeMask(sheet.fourTone?.channels).includes(
          String(characterMaterials.indexOf(material) + 1),
        ),
      );
    const required = sheets.filter(
      (sheet) =>
        !material || (!sheet.fourTone?.channels && sheet.material === material),
    );
    const variantColors = Object.entries(config.variants)
      .filter(
        ([key, sheets]) =>
          key.startsWith(`${body}/`) &&
          key.endsWith(`/${config.defaultEyes}`) &&
          required.length > 0 &&
          required.every((part) =>
            sheets.some((sheet) =>
              part.part
                ? sheet.part === part.part && sheet.material === part.material
                : !material || sheet.material === material,
            ),
          ),
      )
      .map(([key]) => key.split("/")[1]!);
    return new Set(
      mapped
        ? Object.keys(config.materialPalette ?? {}).filter(
            (color) => !required.length || variantColors.includes(color),
          )
        : variantColors,
    );
  });
  return [...(colors[0] ?? [])]
    .filter((color) => colors.every((set) => set.has(color)))
    .sort();
};

/** Name physical surfaces consistently in item, variant and wardrobe colour controls. */
export const characterMaterialLabel = (
  config: CharacterDesignConfig,
  channel: CharacterMaterial | (typeof characterDyeZones)[number],
) =>
  config.materialLabels?.[channel as CharacterMaterial] ??
  ({ secondary: "Secondary fabric", leather: "Leather", gem: "Gemstone" }[
    channel as "secondary" | "leather" | "gem"
  ] ||
    channel.charAt(0).toUpperCase() + channel.slice(1));

/** Offer cloth zones only when both builds carry depth masks and the design owns those body sections. */
export const characterDesignDyeZones = (config: CharacterDesignConfig) =>
  "format" in config
    ? characterDyeZones.filter((zone) =>
        characterBodyStyles.every((body) =>
          characterDyeRegions[zone].some((region) =>
            config.surfaces[body].regions.includes(region),
          ),
        ),
      )
    : characterDyeZones.filter(
        (zone) =>
          characterDyeRegions[zone].some((region) =>
            config.replacesBodyParts?.includes(characterBodyParts[region - 1]!),
          ) &&
          characterBodyStyles.every((body) =>
            config.variants[
              `${body}/${config.defaultColor}/${config.defaultEyes}`
            ]?.some((sheet) => sheet.material === "cloth" && sheet.bodyRegions),
          ),
      );

/** Cloth zones override the fabric dye and accept only colours from its palette. */
export const characterDesignDyeChannels = (
  config: CharacterDesignConfig,
  bodies?: readonly CharacterBody[],
) => {
  const materials = characterMaterials
    .map((channel) => ({
      channel,
      colors: characterDesignColors(config, bodies, channel),
      isMaterial: true,
    }))
    .filter(({ colors }) => colors.length > 0);
  const cloth = materials.find(({ channel }) => channel === "cloth");
  if (!cloth) return materials;
  return [
    ...materials,
    ...characterDesignDyeZones(config).map((channel) => ({
      channel,
      colors: cloth.colors,
      isMaterial: false,
    })),
  ];
};

/** Eyes come from native identity palettes or the explicitly authored sheet variants. */
export const characterDesignEyes = (
  config: CharacterDesignConfig,
  body: CharacterBody,
  color: string,
) =>
  "format" in config
    ? (config.identity.eyes ?? [config.defaultEyes])
    : [
        ...new Set(
          Object.keys(config.variants)
            .filter((key) => key.startsWith(`${body}/${color}/`))
            .map((key) => key.split("/")[2]!),
        ),
      ];
