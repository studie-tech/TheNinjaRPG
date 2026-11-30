import type {
  CharacterAssetSheet,
  CharacterConfig,
  CharacterLayout,
} from "@/validators/characterAsset";

/** Enumerate immutable design files for validation and export, including palettes and handed poses. */
export const characterAtlasResources = (config?: CharacterConfig | null) => {
  const resources = new Map<
    string,
    {
      image: string;
      layout: CharacterLayout;
      numerical: boolean;
      fourTone?: CharacterAssetSheet["fourTone"];
    }
  >();
  const add = (
    image: string,
    layout: CharacterLayout,
    numerical = false,
    fourTone?: CharacterAssetSheet["fourTone"],
  ) => {
    resources.set(JSON.stringify([image, layout, numerical, fourTone]), {
      image,
      layout,
      numerical,
      ...(fourTone ? { fourTone } : {}),
    });
  };
  const visit = (
    atlas: Pick<
      CharacterAssetSheet,
      | "image"
      | "intensityTint"
      | "fourTone"
      | "depth"
      | "palette"
      | "layout"
      | "offhand"
    >,
  ) => {
    add(
      atlas.image,
      atlas.layout,
      !!atlas.intensityTint || !!atlas.fourTone,
      atlas.fourTone,
    );
    if (!atlas.fourTone) {
      if (atlas.depth) add(atlas.depth, atlas.layout, true);
      for (const image of Object.values(atlas.palette?.images ?? {}))
        add(image, atlas.layout, !!atlas.intensityTint);
    }
    if (atlas.offhand) visit(atlas.offhand);
  };
  for (const sheet of Object.values(config?.variants ?? {}).flat()) {
    visit(sheet);
    if (sheet.travel) visit(sheet.travel);
  }
  return [...resources.values()];
};
