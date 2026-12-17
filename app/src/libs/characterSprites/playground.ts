import {
  defaultCharacterHead,
  resolveSpriteAppearance,
} from "@/libs/characterSprites/appearance";
import {
  type CharacterCatalog,
  characterFrameDuration,
  spriteLayerSheets,
  visibleSpriteLayers,
} from "@/libs/characterSprites/catalog";
import {
  type CharacterDesignConfig,
  characterDesignColors,
  characterDesignEyes,
} from "@/libs/characterSprites/designs";
import {
  type CharacterPlaygroundRecipe,
  characterPlaygroundRecipeValidator,
} from "@/validators/characterPlayground";
import type { SpriteAppearance } from "@/validators/characterSprites";

/** Wardrobe destinations follow authored replacement masks and hand sockets, not asset names. */
export const characterWardrobeCategory = (config: CharacterDesignConfig) => {
  if (["body", "head", "hair", "beard"].includes(config.category))
    return config.category as "body" | "head" | "hair" | "beard";
  if (config.category === "headgear") return "headwear";
  if (config.category === "accessory") return "accessories";
  const held =
    "format" in config
      ? config.held
      : Object.values(config.variants).some((sheets) =>
          sheets.some((sheet) => sheet.offhand),
        );
  // An explicit two-hand weapon can also replace the wearer's hands and forearms.
  if (held && config.twoHandedAnimations?.length) return "weapons";
  const parts = config.replacesBodyParts ?? [];
  if (parts.includes("torso") && (parts.includes("legs") || parts.includes("hips")))
    return "outfits";
  if (parts.includes("torso") || config.replacementSlots.includes("shirt"))
    return "tops";
  if (
    parts.includes("hips") ||
    parts.includes("legs") ||
    config.replacementSlots.includes("legs")
  )
    return "bottoms";
  if (parts.includes("feet") || config.replacementSlots.includes("feet"))
    return "footwear";
  if (parts.length) return "arms";
  if (held) return "weapons";
  return "accessories";
};

/** Dress a logical slot in one click while retaining skin/hair palettes and the uncovered base outfit. */
export const wearCharacterDesign = (
  recipe: CharacterPlaygroundRecipe,
  design: { id: string; characterConfig: CharacterDesignConfig },
  configs: ReadonlyMap<string, CharacterDesignConfig>,
  hand: "right" | "left" = "right",
  extraSlot?: string,
): CharacterPlaygroundRecipe => {
  const config = design.characterConfig;
  const category = characterWardrobeCategory(config);
  const natural = ["body", "head", "hair", "beard"].includes(category);
  const occupied = new Set(recipe.layers.map((layer) => layer.slot));
  const accessorySlot =
    recipe.layers.find((layer) => layer.profile === design.id)?.slot ??
    Array.from({ length: 33 }, (_, index) => `accessory-${index + 1}`).find(
      (candidate) => !occupied.has(candidate),
    )!;
  const slot =
    extraSlot ??
    (natural
      ? category
      : category === "weapons"
        ? `weapon-${hand}`
        : category === "accessories"
          ? accessorySlot
          : category === "arms"
            ? `wardrobe-arms-${config.replacesBodyParts?.includes("hands") ? "hands" : config.replacesBodyParts?.includes("upper-arms") ? "upper" : "lower"}`
            : category === "bottoms"
              ? `wardrobe-bottoms-${bottomBodyPart(config)}`
              : `wardrobe-${category}`);
  const previous = recipe.layers.find((layer) => layer.slot === slot);
  const linked = recipe.layers.find(
    (layer) => layer.slot === (category === "beard" ? "hair" : "body"),
  );
  const preferred = previous?.color ?? (natural ? linked?.color : undefined);
  const color =
    preferred &&
    characterDesignColors(config, [recipe.body]).includes(
      preferred === "blonde" ? "yellow" : preferred,
    )
      ? preferred
      : config.defaultColor;
  const preferredEyes =
    previous?.eyes ?? recipe.layers.find((layer) => layer.slot === "head")?.eyes;
  const eyes =
    preferredEyes &&
    characterDesignEyes(config, recipe.body, color).includes(preferredEyes)
      ? preferredEyes
      : config.defaultEyes;
  const layers = recipe.layers.filter((layer) => {
    if (layer.slot === slot) return false;
    if (extraSlot) return true;
    const other = configs.get(layer.profile);
    if (!other) return true;
    const otherCategory = characterWardrobeCategory(other);
    if (natural) return otherCategory !== category;
    if (category === "weapons" && otherCategory === "weapons")
      return !!layer.mirror !== (hand === "left");
    if (["shirt", "legs", "feet"].includes(layer.slot)) return true;
    if (category === "arms" && otherCategory === "arms")
      return !(other.replacesBodyParts ?? []).some((part) =>
        config.replacesBodyParts?.includes(part),
      );
    if (category === "bottoms" && otherCategory === "bottoms")
      return bottomBodyPart(config) !== bottomBodyPart(other);
    if (category !== "accessories" && otherCategory === category) return false;
    return (
      !(
        category === "outfits" &&
        ["tops", "bottoms", "footwear", "arms", "outfits"].includes(otherCategory)
      ) &&
      !(
        (category === "tops" ||
          (category === "bottoms" && bottomBodyPart(config) === "hips")) &&
        otherCategory === "outfits"
      )
    );
  });
  if (layers.length >= 32) return recipe;
  return {
    ...recipe,
    layers: [
      ...layers,
      {
        slot,
        profile: design.id,
        color,
        eyes,
        enabled: true,
        ...(category === "weapons" ? { mirror: hand === "left" } : {}),
      },
    ],
  };
};

/** Calf assemblies and complete leg clothing retain independent wardrobe destinations. */
const bottomBodyPart = (config: CharacterDesignConfig) =>
  config.replacementSlots.includes("legs") || config.replacesBodyParts?.includes("hips")
    ? "hips"
    : "legs";

/** Start with the game's uncovered outfit; playground drafts never change the staff character. */
export const defaultCharacterPlaygroundRecipe = (): CharacterPlaygroundRecipe => {
  const appearance = resolveSpriteAppearance({});
  return {
    ...appearance,
    animation: "walk",
    direction: 3,
    layers: appearance.layers.map((layer) => ({
      ...layer,
      slot: layer.slot!,
      enabled: true,
    })),
  };
};

/** Switch the starter face with the body while preserving custom faces, colours and layer order. */
export const changePlaygroundBody = (
  recipe: CharacterPlaygroundRecipe,
  body: CharacterPlaygroundRecipe["body"],
): CharacterPlaygroundRecipe => ({
  ...recipe,
  body,
  layers: recipe.layers.map((layer) =>
    layer.slot === "head" && layer.profile === defaultCharacterHead(recipe.body)
      ? { ...layer, profile: defaultCharacterHead(body) }
      : layer,
  ),
});

/** Preserve enabled layers and their physical replacement slots in the exact gameplay recipe. */
export const characterPlaygroundAppearance = (
  recipe: Pick<CharacterPlaygroundRecipe, "body" | "layers">,
): SpriteAppearance => ({
  version: 1,
  body: recipe.body,
  layers: recipe.layers
    .filter((layer) => layer.enabled)
    .map(({ enabled: _enabled, ...layer }) => layer),
});

export const characterRecipeByteLimit = 64 * 1024;

/** Reject unknown library references before mounting a renderer or importing an unbounded draft. */
export const parseCharacterPlaygroundRecipe = (
  text: string,
  configs: ReadonlyMap<string, CharacterDesignConfig>,
) => {
  if (new TextEncoder().encode(text).byteLength > characterRecipeByteLimit)
    throw new Error("Character recipes must be at most 64 KB.");
  const parsed = characterPlaygroundRecipeValidator.safeParse(JSON.parse(text));
  if (!parsed.success)
    throw new Error(
      "Use a character playground JSON recipe with valid layers and colours.",
    );
  const missing = parsed.data.layers
    .filter((layer) => !configs.has(layer.profile))
    .map((layer) => layer.profile);
  if (missing.length)
    throw new Error(`Unknown character designs: ${[...new Set(missing)].join(", ")}`);
  for (const layer of parsed.data.layers) {
    const design = configs.get(layer.profile)!;
    const eyes = layer.eyes ?? design.defaultEyes;
    if (
      !characterDesignColors(design, [parsed.data.body]).includes(
        layer.color === "blonde" ? "yellow" : layer.color,
      ) ||
      !characterDesignEyes(design, parsed.data.body, layer.color).includes(eyes) ||
      Object.values(layer.materialColors ?? {}).some(
        (color) =>
          color !== null &&
          !design.materialPalette?.[color] &&
          !characterDesignColors(design, [parsed.data.body]).includes(color),
      )
    )
      throw new Error(`This build or palette is unavailable for ${layer.profile}.`);
  }
  return parsed.data;
};

/** Report actual authored coverage and replacement rules instead of presenting neutral fallbacks as animations. */
export const characterPlaygroundCoverage = (
  catalog: CharacterCatalog,
  recipe: CharacterPlaygroundRecipe,
) => {
  if (!Object.keys(catalog.designs).length)
    return {
      frames: 1,
      frameMs: 80,
      missingDesigns: [],
      missingAnimations: [],
      coveredSlots: [],
    };
  const appearance = characterPlaygroundAppearance(recipe);
  const visible = visibleSpriteLayers(catalog, appearance);
  const selected = visible.map((layer) => {
    try {
      return {
        profile: layer.profile,
        sheets: spriteLayerSheets(catalog, appearance, layer),
      };
    } catch {
      return { profile: layer.profile, sheets: [] };
    }
  });
  const warnings = selected
    .filter(({ sheets }) => {
      const components = [...new Set(sheets.map((sheet) => sheet.component))];
      return components.some(
        (component) =>
          !sheets.some(
            (sheet) =>
              sheet.component === component &&
              catalog.layouts[sheet.layout]?.clips[recipe.animation],
          ),
      );
    })
    .map(({ profile }) => profile);
  const layouts = selected.flatMap((selection) =>
    selection.sheets.flatMap((sheet) => {
      const layout = catalog.layouts[sheet.layout];
      return layout?.clips[recipe.animation] ? [layout] : [];
    }),
  );
  const frames = Math.max(
    1,
    ...layouts.flatMap((layout) =>
      layout.clips[recipe.animation]!.map((row) => row.length),
    ),
  );
  const frameMs = layouts.length
    ? Math.min(
        ...layouts.map((layout) => characterFrameDuration(recipe.animation, layout)),
      )
    : characterFrameDuration(recipe.animation);
  return {
    frames,
    frameMs,
    missingDesigns: selected
      .filter((selection) => !selection.sheets.length)
      .map(({ profile }) => profile),
    missingAnimations: [...new Set(warnings)],
    coveredSlots: appearance.layers
      .filter((layer) => !visible.includes(layer))
      .map((layer) => layer.slot!),
  };
};
