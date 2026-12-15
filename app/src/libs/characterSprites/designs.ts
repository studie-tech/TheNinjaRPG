import { resolveCharacterVariantSheets } from "@/libs/characterSprites/catalog";
import { characterDyeMask } from "@/libs/characterSprites/dyeMasks";
import type { CharacterConfig } from "@/validators/characterAsset";
import { characterBodyParts } from "@/validators/characterAsset";
import type { CharacterModelDesign } from "@/validators/characterModel";
import type {
  CharacterBody,
  CharacterMaterial,
  CharacterMaterialColors,
} from "@/validators/characterSprites";
import {
  characterAnimationNames,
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
  bodies: readonly CharacterBody[] = ["male", "female"],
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

/** Display authored poses separately from the renderer's neutral-pose substitutions. */
export const characterDesignCoverage = (
  config: CharacterConfig,
  body: CharacterBody,
  color = config.defaultColor,
  eyes = config.defaultEyes,
  materialColors?: CharacterMaterialColors,
) => {
  const sheets =
    resolveCharacterVariantSheets(
      (palette, selectedEyes) => config.variants[`${body}/${palette}/${selectedEyes}`],
      config,
      { color, eyes, materialColors },
    ) ?? [];
  const components = [...new Set(sheets.map((sheet) => sheet.component))];
  return characterAnimationNames.map((animation) => ({
    animation,
    supplied:
      components.length > 0 &&
      components.every((component) =>
        sheets.some(
          (sheet) => sheet.component === component && !!sheet.layout.clips[animation],
        ),
      ),
  }));
};

/** Offer cloth zones only when both builds carry depth masks and the design owns those body sections. */
export const characterDesignDyeZones = (config: CharacterDesignConfig) =>
  "format" in config
    ? characterDyeZones.filter((zone) =>
        (["male", "female"] as const).every((body) =>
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
          (["male", "female"] as const).every((body) =>
            config.variants[
              `${body}/${config.defaultColor}/${config.defaultEyes}`
            ]?.some((sheet) => sheet.material === "cloth" && sheet.bodyRegions),
          ),
      );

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
