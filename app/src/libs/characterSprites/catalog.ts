import { characterDyeMask } from "@/libs/characterSprites/dyeMasks";
import { characterAtlasFrame } from "@/libs/characterSprites/frames";
import type {
  CharacterAssetSheet,
  CharacterConfig,
  CharacterLayout,
} from "@/validators/characterAsset";
import { characterBodyParts } from "@/validators/characterAsset";
import type {
  CharacterAnimationName,
  CharacterDirection,
  CharacterMaterial,
  SpriteAppearance,
  SpriteLayer,
} from "@/validators/characterSprites";
import {
  characterDyeRegions,
  characterDyeZones,
  characterMaterials,
} from "@/validators/characterSprites";

/** Authored attack columns share one clock across weapons, bodies and clothing. */
export const CHARACTER_ATTACK_FRAME_MS = 80;

/** Authored idle holds are sampled together across every visible layer of an actor. */
export const CHARACTER_IDLE_FRAME_MS = 200;

/** A layer's full poses and its optional movement-only atlas share the same visual selection. */
export type CharacterSheet = {
  image: string;
  intensityTint?: [number, number, number];
  fourTone?: CharacterAssetSheet["fourTone"];
  depth?: string;
  bodyRegions?: boolean;
  /** Runtime-only cloth selection; source geometry and shared atlases stay immutable. */
  dyeRegions?: readonly number[];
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
  /** Scene-local hydration loads definitions only when a visible character uses them. */
  ensureProfiles?: (profiles: readonly string[]) => Promise<void>;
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

/** Missing colours resolve to the design's authored default palette. */
export const spriteLayerSheets = (
  characterCatalog: CharacterCatalog,
  appearance: SpriteAppearance,
  layer: SpriteLayer,
  mode: "all" | "travel" = "all",
): CharacterSheet[] => {
  const design = characterCatalog.designs[layer.profile];
  const sheets = resolveCharacterVariantSheets(
    (color, eyes) =>
      characterCatalog.entries[`${layer.profile}/${appearance.body}/${color}/${eyes}`],
    design,
    layer,
  );
  if (!sheets)
    throw new Error(
      `Sprite selection is unavailable: ${layer.profile}/${appearance.body}/${layer.color}/${layer.eyes ?? design?.defaultEyes ?? "blue"}`,
    );
  const selected =
    mode === "travel"
      ? sheets.flatMap((sheet) =>
          sheet.travel
            ? [
                {
                  ...sheet.travel,
                  ...(sheet.part ? { part: sheet.part } : {}),
                  ...(sheet.material ? { material: sheet.material } : {}),
                  ...(sheet.component ? { component: sheet.component } : {}),
                  ...(sheet.dyeRegions ? { dyeRegions: sheet.dyeRegions } : {}),
                },
              ]
            : [],
        )
      : sheets;
  const characterPalette = {
    skin:
      (
        appearance.layers.find(
          (entry) => characterCatalog.designs[entry.profile]?.category === "body",
        ) ??
        appearance.layers.find(
          (entry) => characterCatalog.designs[entry.profile]?.category === "head",
        )
      )?.color ?? "light",
    hair:
      appearance.layers.find((entry) =>
        ["hair", "beard"].includes(
          characterCatalog.designs[entry.profile]?.category ?? "",
        ),
      )?.color ?? "black",
    eyes:
      appearance.layers.find(
        (entry) => characterCatalog.designs[entry.profile]?.category === "head",
      )?.eyes ?? "blue",
  };
  const resolvePalette = (sheet: CharacterSheet): CharacterSheet => {
    const palette =
      sheet.palette !== undefined
        ? characterCatalog.palettes?.[sheet.palette]
        : undefined;
    return {
      ...sheet,
      image: palette?.images[characterPalette[palette.channel]] ?? sheet.image,
      ...(palette?.intensityTints?.[characterPalette[palette.channel]]
        ? { intensityTint: palette.intensityTints[characterPalette[palette.channel]] }
        : {}),
      ...(sheet.offhand ? { offhand: resolvePalette(sheet.offhand) } : {}),
    };
  };
  return selected.map(resolvePalette);
};

/** Resolve base and material palettes together, retaining the eyes of the selected base. */
export const resolveCharacterVariantSheets = <
  T extends Pick<CharacterSheet, "part" | "material" | "bodyRegions"> & DyeAtlas,
>(
  sheetsFor: (color: string, eyes: string) => T[] | undefined,
  defaults:
    | Pick<CharacterConfig, "defaultColor" | "defaultEyes" | "materialPalette">
    | undefined,
  selection: Pick<SpriteLayer, "color" | "eyes" | "materialColors">,
): (T & { dyeRegions?: readonly number[] })[] | undefined => {
  const defaultEyes = defaults?.defaultEyes ?? "blue";
  const eyes = selection.eyes ?? defaultEyes;
  const color = selection.color === "blonde" ? "yellow" : selection.color;
  const requested = sheetsFor(color, eyes);
  const base = requested ?? sheetsFor(defaults?.defaultColor ?? "gray", defaultEyes);
  const baseEyes = requested ? eyes : defaultEyes;
  // Resolve only the small colour table; each atlas still shades in one pixel pass.
  const dyeAtlas = (atlas: DyeAtlas, clothColor?: string): DyeAtlas => {
    if (!defaults?.materialPalette || (!clothColor && !selection.materialColors))
      return atlas;
    const fourTone = atlas.fourTone;
    const tints = { ...fourTone?.tints };
    for (const code of new Set(characterDyeMask(fourTone?.channels))) {
      const channel = characterMaterials[Number(code) - 1];
      if (!channel) continue;
      const color =
        (channel === "cloth" && clothColor) || selection.materialColors?.[channel];
      const tint = color && defaults?.materialPalette?.[color];
      if (tint) tints[channel] = tint;
    }
    return {
      ...atlas,
      ...(fourTone?.channels && Object.keys(tints).length
        ? { fourTone: { ...fourTone, tints } }
        : {}),
      ...(atlas.offhand ? { offhand: dyeAtlas(atlas.offhand, clothColor) } : {}),
      ...(atlas.travel ? { travel: dyeAtlas(atlas.travel, clothColor) } : {}),
    };
  };
  return base?.flatMap((sheet) => {
    const paletteSheet = (color: string) =>
      sheetsFor(color, baseEyes)?.find(
        (candidate) =>
          candidate.part === sheet.part && candidate.material === sheet.material,
      );
    const materialColor = sheet.material && selection.materialColors?.[sheet.material];
    const mapped = !!sheet.fourTone?.channels;
    const selected = mapped
      ? { ...sheet, ...dyeAtlas(sheet) }
      : (materialColor && sheet.part && paletteSheet(materialColor)) || sheet;
    if (sheet.material !== "cloth" || !sheet.bodyRegions || !sheet.part)
      return [selected];
    // Region masks split only cloth: exposed skin and fixed details keep their own palettes.
    const palettes = new Map<string, { sheet: T; regions: number[] }>();
    for (const zone of characterDyeZones) {
      const color = selection.materialColors?.[zone];
      if (mapped && color === selection.materialColors?.cloth) continue;
      const candidate =
        color &&
        (mapped
          ? defaults?.materialPalette?.[color] && {
              ...sheet,
              ...dyeAtlas(sheet, color),
            }
          : paletteSheet(color));
      if (!color || !candidate || candidate === selected) continue;
      const group = palettes.get(color) ?? { sheet: candidate, regions: [] };
      group.regions.push(...characterDyeRegions[zone]);
      palettes.set(color, group);
    }
    const zones = [...palettes.values()].map(({ sheet, regions }) => ({
      ...sheet,
      dyeRegions: regions,
    }));
    if (!zones.length) return [selected];
    const dyed = new Set<number>(zones.flatMap((zone) => [...zone.dyeRegions]));
    return [
      {
        ...selected,
        dyeRegions: Array.from({ length: 16 }, (_, i) => i).filter(
          (region) => !dyed.has(region),
        ),
      },
      ...zones,
    ];
  });
};

/** Atlas geometry is opaque to dye selection, which also serves editable and packed layouts. */
type DyeAtlas = {
  fourTone?: CharacterAssetSheet["fourTone"];
  travel?: DyeAtlas;
  offhand?: DyeAtlas;
};

/** Authored pose duration shared by sampling and retained actor updates. */
export const characterFrameDuration = (
  state: CharacterAnimationName,
  layout?: CharacterLayout,
) =>
  layout?.frameMs?.[state] ??
  (state === "walk"
    ? 180
    : state === "idle" || state === "combat"
      ? CHARACTER_IDLE_FRAME_MS
      : CHARACTER_ATTACK_FRAME_MS);

/**
 * Sample elapsed milliseconds: resting/walking cycles loop, attacks clamp, and reduced motion holds the first pose.
 * Missing clips use the neutral held pose; scene code owns cue expiry.
 */
export const characterFrame = (
  characterCatalog: CharacterCatalog,
  sheet: CharacterSheet,
  state: CharacterAnimationName,
  direction: CharacterDirection,
  elapsed: number,
  reducedMotion = false,
) => {
  const layout = characterCatalog.layouts[sheet.layout];
  if (!layout) throw new Error("Missing sprite layout");
  const facing = layout.facings?.[direction];
  const row = facing?.row ?? (direction === 4 ? 1 : direction === 5 ? 3 : direction);
  const animation = ([state, "stand", "idle", "walk"] as const).find(
    (name) => layout.clips[name]?.[row]?.length,
  );
  const frames = animation ? layout.clips[animation]?.[row] : undefined;
  if (!frames?.length) return null;
  const duration = characterFrameDuration(state, layout);
  const step = reducedMotion ? 0 : Math.floor(Math.max(0, elapsed) / duration);
  const index =
    state === "idle" || state === "combat" || state === "walk"
      ? step % frames.length
      : Math.min(step, frames.length - 1);
  const frame = frames[index] ?? frames[0];
  if (frame === undefined) return null;
  return {
    ...characterAtlasFrame(layout, animation ?? state, frame),
    ...(facing?.mirror ? { mirror: true } : {}),
  };
};

/** Reflect a facing when sampling the opposite hand's mirrored equipment. */
export const characterOppositeFacing = (
  direction: CharacterDirection,
): CharacterDirection => ([0, 3, 2, 1, 5, 4] as const)[direction];

/** World coordinates use Y-up; six equal sectors align movement with the hex neighbours. */
export const characterFacing = (
  dx: number,
  dy: number,
  fallback: CharacterDirection = 2,
): CharacterDirection =>
  Math.hypot(dx, dy) < 0.001
    ? fallback
    : Math.abs(dx) <= Math.abs(dy) / Math.sqrt(3)
      ? dy > 0
        ? 0
        : 2
      : dy > 0
        ? dx < 0
          ? 4
          : 5
        : dx < 0
          ? 1
          : 3;
