import type {
  CharacterAssetSheet,
  CharacterConfig,
  CharacterLayout,
} from "@/validators/characterAsset";
import { characterBodyParts } from "@/validators/characterAsset";
import type {
  CharacterMaterial,
  SpriteAppearance,
  SpriteLayer,
} from "@/validators/characterSprites";
/** A layer's full poses and its optional movement-only atlas share the same visual selection. */
export type CharacterSheet = {
  image: string;
  intensityTint?: [number, number, number];
  fourTone?: CharacterAssetSheet["fourTone"];
  depth?: string;
  bodyRegions?: boolean;
  palette?: number;
  z: number;
  layout: number;
  travel?: CharacterSheet;
  offhand?: CharacterSheet;
  part?: string;
  material?: CharacterMaterial;
  component?: string;
};
/** A scene owns one resolved database snapshot, keeping all its actors on the same artwork. */
export type CharacterCatalog = {
  entries: Record<string, CharacterSheet[]>;
  layouts: CharacterLayout[];
  palettes?: NonNullable<CharacterAssetSheet["palette"]>[];
  designs: Record<
    string,
    Pick<
      CharacterConfig,
      | "category"
      | "replacementSlots"
      | "replacesBodyParts"
      | "defaultColor"
      | "defaultEyes"
      | "twoHandedAnimations"
      | "materialLabels"
      | "materialPalette"
      | "preview"
      | "map"
    >
  >;
};

/** Compile saved design variants into the renderer's compact shared-layout lookup. */
export const buildCharacterCatalog = (
  assets: { id: string; characterConfig: CharacterConfig | null }[],
): CharacterCatalog => {
  const catalog: CharacterCatalog = {
    entries: {},
    layouts: [],
    palettes: [],
    designs: {},
  };
  const layouts = new Map<string, number>();
  const palettes = new Map<string, number>();
  const paletteId = (palette: NonNullable<CharacterAssetSheet["palette"]>) => {
    const key = JSON.stringify(palette);
    let id = palettes.get(key);
    if (id === undefined) {
      id = catalog.palettes!.length;
      palettes.set(key, id);
      catalog.palettes!.push(palette);
    }
    return id;
  };
  /** Reuse frame-layout indices across the snapshot's body, colour and eye variants. */
  const layoutId = (layout: CharacterLayout) => {
    const key = JSON.stringify(layout);
    let id = layouts.get(key);
    if (id === undefined) {
      id = catalog.layouts.length;
      layouts.set(key, id);
      catalog.layouts.push(layout);
    }
    return id;
  };
  const compileAtlas = (
    atlas: Pick<
      CharacterAssetSheet,
      | "image"
      | "intensityTint"
      | "fourTone"
      | "depth"
      | "bodyRegions"
      | "palette"
      | "z"
      | "layout"
      | "offhand"
    >,
  ): CharacterSheet => ({
    image: atlas.image,
    ...(atlas.intensityTint ? { intensityTint: atlas.intensityTint } : {}),
    ...(atlas.fourTone ? { fourTone: atlas.fourTone } : {}),
    z: atlas.z,
    layout: layoutId(atlas.layout),
    ...(atlas.depth ? { depth: atlas.depth } : {}),
    ...(atlas.bodyRegions ? { bodyRegions: true } : {}),
    ...(atlas.palette ? { palette: paletteId(atlas.palette) } : {}),
    ...(atlas.offhand ? { offhand: compileAtlas(atlas.offhand) } : {}),
  });
  for (const asset of assets) {
    const config = asset.characterConfig;
    // Newly created character assets can remain unfinished drafts until their first valid save.
    if (!config) continue;
    catalog.designs[asset.id] = {
      category: config.category,
      replacementSlots: config.replacementSlots,
      ...(config.replacesBodyParts
        ? { replacesBodyParts: config.replacesBodyParts }
        : {}),
      defaultColor: config.defaultColor,
      defaultEyes: config.defaultEyes,
      ...(config.materialLabels ? { materialLabels: config.materialLabels } : {}),
      ...(config.materialPalette ? { materialPalette: config.materialPalette } : {}),
      ...(config.twoHandedAnimations
        ? { twoHandedAnimations: config.twoHandedAnimations }
        : {}),
      ...(config.preview ? { preview: config.preview } : {}),
      ...(config.map ? { map: config.map } : {}),
    };
    for (const [key, sheets] of Object.entries(config.variants))
      catalog.entries[`${asset.id}/${key}`] = sheets.map((sheet) => ({
        ...compileAtlas(sheet),
        ...(sheet.part ? { part: sheet.part } : {}),
        ...(sheet.material ? { material: sheet.material } : {}),
        ...(sheet.component ? { component: sheet.component } : {}),
        ...(sheet.travel
          ? {
              travel: compileAtlas(sheet.travel),
            }
          : {}),
      }));
  }
  return catalog;
};

/** Combine revision-checked design entries while sharing frame layouts across the scene. */
export const mergeCharacterCatalogs = (
  sources: CharacterCatalog[],
): CharacterCatalog => {
  const result: CharacterCatalog = {
    entries: {},
    layouts: [],
    palettes: [],
    designs: {},
  };
  const indices = new Map<string, number>();
  const palettes = new Map<string, number>();
  for (const source of sources) {
    const sheet = (entry: CharacterSheet): CharacterSheet => {
      const layout = source.layouts[entry.layout];
      if (!layout) throw new Error("Missing sprite layout in cached design");
      const key = JSON.stringify(layout);
      let index = indices.get(key);
      if (index === undefined) {
        index = result.layouts.length;
        indices.set(key, index);
        result.layouts.push(layout);
      }
      let paletteId: number | undefined;
      if (entry.palette !== undefined) {
        const palette = source.palettes?.[entry.palette];
        if (!palette) throw new Error("Missing character palette in cached design");
        const key = JSON.stringify(palette);
        paletteId = palettes.get(key);
        if (paletteId === undefined) {
          paletteId = result.palettes!.length;
          palettes.set(key, paletteId);
          result.palettes!.push(palette);
        }
      }
      return {
        ...entry,
        layout: index,
        ...(paletteId !== undefined ? { palette: paletteId } : {}),
        ...(entry.offhand ? { offhand: sheet(entry.offhand) } : {}),
        ...(entry.travel ? { travel: sheet(entry.travel) } : {}),
      };
    };
    Object.assign(result.designs, source.designs);
    for (const [key, entries] of Object.entries(source.entries))
      result.entries[key] = entries.map(sheet);
  }
  return result;
};

/** Retain selected designs and their referenced layouts/palettes without copying a staff library into each portrait. */
export const selectCharacterCatalog = (
  catalog: CharacterCatalog,
  profiles: readonly string[],
) => {
  const selected = new Set(profiles);
  return mergeCharacterCatalogs([
    {
      ...catalog,
      designs: Object.fromEntries(
        Object.entries(catalog.designs).filter(([id]) => selected.has(id)),
      ),
      entries: Object.fromEntries(
        Object.entries(catalog.entries).filter(([key]) =>
          selected.has(key.slice(0, key.indexOf("/"))),
        ),
      ),
    },
  ]);
};

/** Keep each natural mesh section from the outermost, most specific visible garment. */
export const spriteBodyPartMasks = (
  catalog: Pick<CharacterCatalog, "designs">,
  layers: SpriteLayer[],
) => {
  const owners = new Map<
    string,
    { layer: SpriteLayer; priority: number; sections: number }
  >();
  for (const layer of layers) {
    const design = catalog.designs[layer.profile];
    const sections = design?.replacesBodyParts ?? [];
    const priority =
      design?.category === "body"
        ? 0
        : ["shirt", "legs", "feet"].includes(layer.slot ?? "")
          ? 1
          : 2;
    for (const part of sections) {
      const previous = owners.get(part);
      if (
        !previous ||
        priority > previous.priority ||
        (priority === previous.priority && sections.length <= previous.sections)
      )
        owners.set(part, { layer, priority, sections: sections.length });
    }
  }
  return new Map(
    layers.map((layer) => [
      layer,
      new Set(
        characterBodyParts.flatMap((part, index) => {
          const owner = owners.get(part);
          return owner && owner.layer !== layer ? [index + 1] : [];
        }),
      ),
    ]),
  );
};

// Starter garments can also be explicitly equipped in inventory or wardrobe slots.
// A garment replacing the starter slot must cover both copies, never itself.
const starterGarments = new Map([
  ["shirt", "shirt"],
  ["legs", "pants"],
  ["feet", "sandals"],
]);

/** Apply outfit replacement slots consistently before rendering, framing or loading preview media. */
export const visibleSpriteLayers = (
  catalog: Pick<CharacterCatalog, "designs">,
  appearance: SpriteAppearance,
) => {
  const replaced = new Set<string>();
  const coveredGarments = new Set<string>();
  for (const layer of appearance.layers) {
    for (const slot of catalog.designs[layer.profile]?.replacementSlots ?? []) {
      if (slot === layer.slot) continue;
      replaced.add(slot);
      const garment = starterGarments.get(slot);
      if (garment && garment !== layer.profile) coveredGarments.add(garment);
    }
  }
  return appearance.layers.filter(
    (layer) =>
      (!layer.slot || !replaced.has(layer.slot)) && !coveredGarments.has(layer.profile),
  );
};

/** Restore editable variants from shared tables for editor delivery and bundled asset seeds. */
export const expandCharacterDesignVariants = (
  catalog: CharacterCatalog,
  id: string,
): CharacterConfig["variants"] => {
  const expand = (sheet: CharacterSheet): CharacterAssetSheet => {
    const { layout: index, palette: paletteIndex, travel, offhand, ...atlas } = sheet;
    const layout = catalog.layouts[index];
    if (!layout) throw new Error("Missing character layout reference");
    const palette =
      paletteIndex === undefined ? undefined : catalog.palettes?.[paletteIndex];
    if (paletteIndex !== undefined && !palette)
      throw new Error("Missing character palette reference");
    return {
      ...atlas,
      layout,
      ...(palette ? { palette } : {}),
      ...(travel ? { travel: expand(travel) } : {}),
      ...(offhand ? { offhand: expand(offhand) } : {}),
    };
  };
  return Object.fromEntries(
    Object.entries(catalog.entries)
      .filter(([key]) => key.startsWith(`${id}/`))
      .map(([key, sheets]) => [key.slice(id.length + 1), sheets.map(expand)]),
  );
};
