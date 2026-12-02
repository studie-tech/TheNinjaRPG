import {
  buildCharacterCatalog,
  type CharacterCatalog,
  type CharacterSheet,
  expandCharacterDesignVariants,
} from "@/libs/characterSprites/catalog";
import type { CharacterAssetSheet, CharacterConfig } from "@/validators/characterAsset";

type PackedFourTone = Omit<NonNullable<CharacterSheet["fourTone"]>, "channels"> & {
  channels?: number;
};
type PackedSheet = Omit<
  CharacterSheet,
  "image" | "depth" | "travel" | "offhand" | "fourTone" | "intensityTint"
> & {
  fourTone?: PackedFourTone | number;
  intensityTint?: CharacterSheet["intensityTint"] | number;
  image: number;
  depth?: number;
  travel?: number;
  offhand?: number;
};

/** Shared tables keep complete character libraries below function response limits. */
export type PackedCharacterCatalog = Omit<
  CharacterCatalog,
  "entries" | "palettes" | "ensureProfiles"
> & {
  version: 1 | 2;
  entries: Record<string, number[]>;
  palettes: {
    channel: "skin" | "hair" | "eyes";
    images: Record<string, number>;
    intensityTints?: NonNullable<CharacterAssetSheet["palette"]>["intensityTints"];
  }[];
  images: string[];
  sheets: PackedSheet[];
  masks?: string[];
  fourTones?: PackedFourTone[];
  intensityTints?: NonNullable<CharacterSheet["intensityTint"]>[];
};

/** Intern repeated image URLs and atlas descriptions without changing authored poses. */
export const packCharacterCatalog = (
  catalog: CharacterCatalog,
): PackedCharacterCatalog => {
  const images: string[] = [];
  const sheets: PackedSheet[] = [];
  const masks: string[] = [];
  const fourTones: PackedFourTone[] = [];
  const intensityTints: NonNullable<CharacterSheet["intensityTint"]>[] = [];
  const image = internTable(images),
    mask = internTable(masks),
    tone = internTable(fourTones),
    tint = internTable(intensityTints),
    atlas = internTable(sheets);
  const sheet = (source: CharacterSheet): number => {
    const {
      image: url,
      depth,
      travel,
      offhand,
      fourTone,
      intensityTint,
      ...metadata
    } = source;
    const { channels, ...lighting } = fourTone ?? { reference: 0 };
    const packed: PackedSheet = {
      ...metadata,
      image: image(url),
      ...(fourTone
        ? {
            fourTone: tone({
              ...lighting,
              ...(channels !== undefined ? { channels: mask(channels) } : {}),
            }),
          }
        : {}),
      ...(intensityTint ? { intensityTint: tint(intensityTint) } : {}),
      ...(depth ? { depth: image(depth) } : {}),
      ...(offhand ? { offhand: sheet(offhand) } : {}),
      ...(travel ? { travel: sheet(travel) } : {}),
    };
    return atlas(packed);
  };
  const entries = Object.fromEntries(
    Object.entries(catalog.entries).map(([key, parts]) => [key, parts.map(sheet)]),
  );
  return {
    version: fourTones.length || intensityTints.length ? 2 : 1,
    entries,
    layouts: catalog.layouts,
    designs: catalog.designs,
    palettes: (catalog.palettes ?? []).map((palette) => ({
      channel: palette.channel,
      ...(palette.intensityTints ? { intensityTints: palette.intensityTints } : {}),
      images: Object.fromEntries(
        Object.entries(palette.images).map(([color, url]) => [color, image(url)]),
      ),
    })),
    images,
    sheets,
    ...(masks.length ? { masks } : {}),
    ...(fourTones.length ? { fourTones } : {}),
    ...(intensityTints.length ? { intensityTints } : {}),
  };
};

const decodedCatalogs = new WeakMap<PackedCharacterCatalog, CharacterCatalog>();

/** Restore one immutable network snapshot; repeated scene reads share its decoded tables. */
export const unpackCharacterCatalog = (
  packed: PackedCharacterCatalog,
): CharacterCatalog => {
  const cached = decodedCatalogs.get(packed);
  if (cached) return cached;
  if (packed.version !== 1 && packed.version !== 2)
    throw new Error("Unsupported character catalog format");
  const images = (index: number) => {
    const url = packed.images[index];
    if (url === undefined) throw new Error("Missing character image reference");
    return url;
  };
  const sheets: CharacterSheet[] = [];
  const sheet = (index: number) => {
    const value = sheets[index];
    if (!value) throw new Error("Missing character atlas reference");
    return value;
  };
  for (const source of packed.sheets) {
    const { image, depth, travel, offhand, fourTone, intensityTint, ...metadata } =
      source;
    const lighting =
      typeof fourTone === "number" ? packed.fourTones?.[fourTone] : fourTone;
    const tint =
      typeof intensityTint === "number"
        ? packed.intensityTints?.[intensityTint]
        : intensityTint;
    if (fourTone !== undefined && !lighting)
      throw new Error("Missing character lighting reference");
    if (intensityTint !== undefined && !tint)
      throw new Error("Missing character tint reference");
    const channels =
      lighting?.channels === undefined ? undefined : packed.masks?.[lighting.channels];
    if (lighting?.channels !== undefined && channels === undefined)
      throw new Error("Missing character dye mask reference");
    if (!packed.layouts[metadata.layout])
      throw new Error("Missing character layout reference");
    sheets.push({
      ...metadata,
      image: images(image),
      ...(lighting ? { fourTone: { ...lighting, channels } } : {}),
      ...(tint ? { intensityTint: tint } : {}),
      ...(depth !== undefined ? { depth: images(depth) } : {}),
      ...(offhand !== undefined ? { offhand: sheet(offhand) } : {}),
      ...(travel !== undefined ? { travel: sheet(travel) } : {}),
    });
  }
  const catalog: CharacterCatalog = {
    entries: Object.fromEntries(
      Object.entries(packed.entries).map(([key, parts]) => [key, parts.map(sheet)]),
    ),
    layouts: packed.layouts,
    designs: packed.designs,
    palettes: packed.palettes.map((palette) => ({
      channel: palette.channel,
      ...(palette.intensityTints ? { intensityTints: palette.intensityTints } : {}),
      images: Object.fromEntries(
        Object.entries(palette.images).map(([color, index]) => [color, images(index)]),
      ),
    })),
  };
  decodedCatalogs.set(packed, catalog);
  return catalog;
};

/** Use shared values for repeated image, atlas and colour metadata without changing their order. */
const internTable = <T>(values: T[]) => {
  const indexes = new Map<string, number>();
  return (value: T) => {
    const key = JSON.stringify(value);
    let index = indexes.get(key);
    if (index === undefined) {
      index = values.length;
      indexes.set(key, index);
      values.push(value);
    }
    return index;
  };
};

/** Pack editor definitions through the same atlas tables as scene delivery. */
export const packCharacterDesigns = <
  T extends { id: string; characterConfig: CharacterConfig | null },
>(
  assets: T[],
) => ({
  assets: assets.map(({ characterConfig, ...asset }) => {
    if (!characterConfig) return { ...asset, characterConfig: null };
    const { variants: _variants, ...metadata } = characterConfig;
    return { ...asset, characterConfig: metadata };
  }),
  catalog: packCharacterCatalog(buildCharacterCatalog(assets)),
});

/** Reconstruct editable settings, retaining drafts and all non-artwork row metadata. */
export const unpackCharacterDesigns = <
  T extends { id: string; characterConfig: Omit<CharacterConfig, "variants"> | null },
>(packed: {
  assets: T[];
  catalog: PackedCharacterCatalog;
}) => {
  const catalog = unpackCharacterCatalog(packed.catalog);
  return packed.assets.map(({ characterConfig, ...asset }) => ({
    ...asset,
    characterConfig: characterConfig
      ? {
          ...characterConfig,
          variants: expandCharacterDesignVariants(catalog, asset.id),
        }
      : null,
  }));
};
