import { expect, it } from "bun:test";
import {
  resolveItemSprite,
  resolveSpriteAppearance,
} from "@/libs/characterSprites/appearance";
import {
  buildCharacterCatalog,
  spriteLayerSheets,
} from "@/libs/characterSprites/catalog";
import { characterDesignColors } from "@/libs/characterSprites/designs";
import { customCharacterConfig } from "../../setup/customCharacters";

const layeredDesign = () => {
  const source = customCharacterConfig("shirt");
  source.replacementSlots = ["shirt", "legs", "hair"];
  for (const [key, sheets] of Object.entries(source.variants)) {
    const sheet = sheets[0]!;
    source.variants[key] = [
      { ...sheet, part: "fabric", material: "cloth" },
      {
        ...sheet,
        image: `${sheet.image}trim`,
        part: "trim",
        material: "trim",
      },
    ];
  }
  return source;
};

it("inherits material channels independently, retaining explicit variant palettes", () => {
  const item = {
    characterProfile: "coat",
    characterColor: "red",
    characterMaterialColors: { cloth: "blue", metal: "gold" },
  };
  expect(
    resolveItemSprite(item, {
      characterMaterialColors: { cloth: null, metal: "silver", wood: "brown" },
    }),
  ).toEqual({
    profile: "coat",
    color: "red",
    materialColors: { cloth: "blue", metal: "silver", wood: "brown" },
  });
  expect(
    resolveSpriteAppearance({
      items: [
        {
          equipped: "CHEST",
          item,
          activeVariant: { characterMaterialColors: { metal: "silver" } },
        },
      ],
    }).layers.find((layer) => layer.profile === "coat")?.materialColors,
  ).toEqual({ cloth: "blue", metal: "silver" });
});

it("selects each material's exact matching sheet part and preserves its movement companion on both bodies", () => {
  const config = layeredDesign();
  const catalog = buildCharacterCatalog([{ id: "coat", characterConfig: config }]);
  for (const body of ["male", "female"] as const) {
    const appearance = { version: 1 as const, body, layers: [] };
    const layer = {
      profile: "coat",
      color: "red",
      materialColors: { cloth: "blue", trim: "gold" },
    };
    const full = spriteLayerSheets(catalog, appearance, layer);
    expect(full[0]!.image).toBe(config.variants[`${body}/blue/blue`]![0]!.image);
    expect(full[1]!.image).toBe(config.variants[`${body}/gold/blue`]![1]!.image);
    expect(spriteLayerSheets(catalog, appearance, layer, "travel")).toEqual(
      full.map((sheet) => ({
        ...sheet.travel!,
        part: sheet.part,
        material: sheet.material,
      })),
    );
  }
});

it("keeps an authored palette untinted while changing an individual material on either body", () => {
  const config = layeredDesign();
  config.defaultColor = "original";
  for (const body of ["male", "female"] as const)
    config.variants[`${body}/original/blue`] = config.variants[
      `${body}/gray/blue`
    ]!.map((sheet) => ({ ...sheet, fourTone: { reference: 0.5 } }));
  const catalog = buildCharacterCatalog([{ id: "coat", characterConfig: config }]);
  expect(characterDesignColors(config)).toContain("original");
  for (const body of ["male", "female"] as const) {
    const appearance = { version: 1 as const, body, layers: [] };
    const original = spriteLayerSheets(catalog, appearance, {
      profile: "coat",
      color: "original",
    });
    const dyed = spriteLayerSheets(catalog, appearance, {
      profile: "coat",
      color: "original",
      materialColors: { cloth: "blue" },
    });
    expect(original.every((sheet) => !sheet.intensityTint)).toBe(true);
    expect(dyed[0]!.image).toBe(config.variants[`${body}/blue/blue`]![0]!.image);
    expect(dyed[1]).toEqual(original[1]);
  }
});

it("offers only palettes available for both builds", () => {
  const config = layeredDesign();
  delete config.variants["female/red/blue"];
  expect(characterDesignColors(config)).not.toContain("red");
  expect(characterDesignColors(config, ["male"])).toContain("red");
  config.variants["female/gold/blue"]!.pop();
  expect(characterDesignColors(config)).not.toContain("gold");
  expect(characterDesignColors(config, ["male", "female"], "cloth")).toContain("gold");
  expect(characterDesignColors(config, ["male", "female"], "trim")).not.toContain(
    "gold",
  );
});

it("checks the material palettes rendered after base-eye fallback and retains exact requested eyes", () => {
  const config = layeredDesign();
  config.defaultColor = "blue";
  for (const body of ["male", "female"] as const) {
    const catalog = buildCharacterCatalog([{ id: "coat", characterConfig: config }]);
    const appearance = { version: 1 as const, body, layers: [] };
    const layer = {
      profile: "coat",
      color: "gray",
      eyes: "green",
      materialColors: { cloth: "gold", trim: "gold" },
    };
    const fallback = spriteLayerSheets(catalog, appearance, layer);
    expect(fallback.map((sheet) => sheet.image)).toEqual(
      config.variants[`${body}/gold/blue`]!.map((sheet) => sheet.image),
    );
    expect(
      spriteLayerSheets(catalog, appearance, layer, "travel").map(
        (sheet) => sheet.image,
      ),
    ).toEqual(fallback.map((sheet) => sheet.travel!.image));

    config.variants[`${body}/gray/green`] = structuredClone(
      config.variants[`${body}/gray/blue`]!,
    );
    config.variants[`${body}/gold/green`] = config.variants[`${body}/gold/blue`]!.map(
      (sheet) => ({ ...sheet, image: `${sheet.image}-green-eyes` }),
    );
    const exactCatalog = buildCharacterCatalog([
      { id: "coat", characterConfig: config },
    ]);
    expect(
      spriteLayerSheets(exactCatalog, appearance, layer).map((sheet) => sheet.image),
    ).toEqual(config.variants[`${body}/gold/green`]!.map((sheet) => sheet.image));
  }
});

it("keeps outfit components separate on full and movement sheets", () => {
  const config = layeredDesign();
  for (const sheets of Object.values(config.variants)) {
    sheets[0]!.component = "coat";
    sheets[1]!.component = "trim";
  }
  const catalog = buildCharacterCatalog([{ id: "outfit", characterConfig: config }]);
  for (const mode of ["all", "travel"] as const) {
    const sheets = spriteLayerSheets(
      catalog,
      { version: 1, body: "female", layers: [] },
      { profile: "outfit", color: "gray" },
      mode,
    );
    expect(sheets.map((sheet) => sheet.component)).toEqual(["coat", "trim"]);
  }
});
