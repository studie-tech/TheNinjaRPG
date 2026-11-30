import {
  buildCharacterCatalog,
  type CharacterCatalog,
  type CharacterSheet,
  expandCharacterDesignVariants,
} from "@/libs/characterSprites/catalog";
import type { CharacterAssetSheet, CharacterConfig } from "@/validators/characterAsset";

type PackedSheet = Omit<CharacterSheet, "image" | "depth" | "travel" | "offhand"> & {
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
  version: 1;
  entries: Record<string, number[]>;
  palettes: {
    channel: "skin" | "hair" | "eyes";
    images: Record<string, number>;
    intensityTints?: NonNullable<CharacterAssetSheet["palette"]>["intensityTints"];
  }[];
  images: string[];
  sheets: PackedSheet[];
};

/** Intern repeated image URLs and atlas descriptions without changing authored poses. */
export const packCharacterCatalog = (
  catalog: CharacterCatalog,
): PackedCharacterCatalog => {
  const images: string[] = [];
  const sheets: PackedSheet[] = [];
  const imageIds = new Map<string, number>();
  const sheetIds = new Map<string, number>();
  const image = (url: string) => {
    let index = imageIds.get(url);
    if (index === undefined) {
      index = images.length;
      imageIds.set(url, index);
      images.push(url);
    }
    return index;
  };
  const sheet = (source: CharacterSheet): number => {
    const { image: url, depth, travel, offhand, ...metadata } = source;
    const packed: PackedSheet = {
      ...metadata,
      image: image(url),
      ...(depth ? { depth: image(depth) } : {}),
      ...(offhand ? { offhand: sheet(offhand) } : {}),
      ...(travel ? { travel: sheet(travel) } : {}),
    };
    const key = JSON.stringify(packed);
    let index = sheetIds.get(key);
    if (index === undefined) {
      index = sheets.length;
      sheetIds.set(key, index);
      sheets.push(packed);
    }
    return index;
  };
  return {
    version: 1,
    entries: Object.fromEntries(
      Object.entries(catalog.entries).map(([key, parts]) => [key, parts.map(sheet)]),
    ),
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
  };
};

const decodedCatalogs = new WeakMap<PackedCharacterCatalog, CharacterCatalog>();

/** Restore one immutable network snapshot; repeated scene reads share its decoded tables. */
export const unpackCharacterCatalog = (
  packed: PackedCharacterCatalog,
): CharacterCatalog => {
  const cached = decodedCatalogs.get(packed);
  if (cached) return cached;
  if (packed.version !== 1) throw new Error("Unsupported character catalog format");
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
    const { image, depth, travel, offhand, ...metadata } = source;
    if (!packed.layouts[metadata.layout])
      throw new Error("Missing character layout reference");
    sheets.push({
      ...metadata,
      image: images(image),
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
