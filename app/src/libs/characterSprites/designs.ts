import { resolveCharacterVariantSheets } from "@/libs/characterSprites/catalog";
import { characterDyeMask } from "@/libs/characterSprites/dyeMasks";
import type { CharacterConfig } from "@/validators/characterAsset";
import { characterBodyParts } from "@/validators/characterAsset";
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

/** Display authored design names consistently in wardrobe cards and equipment editors. */
export const characterDesignName = (name: string) =>
  name
    .replace(/^Character\s+/i, "")
    .replace(/[-_]/g, " ")
    .replace(/\b\w/g, (letter) => letter.toUpperCase());

/** Offer palettes only when the chosen artwork provides them on every requested body. */
export const characterDesignColors = (
  config: CharacterConfig,
  bodies: readonly CharacterBody[] = ["male", "female"],
  material?: CharacterMaterial,
) => {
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
  config: CharacterConfig,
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
export const characterDesignDyeZones = (config: CharacterConfig) =>
  characterDyeZones.filter(
    (zone) =>
      characterDyeRegions[zone].some((region) =>
        config.replacesBodyParts?.includes(characterBodyParts[region - 1]!),
      ) &&
      (["male", "female"] as const).every((body) =>
        config.variants[`${body}/${config.defaultColor}/${config.defaultEyes}`]?.some(
          (sheet) => sheet.material === "cloth" && sheet.bodyRegions,
        ),
      ),
  );
