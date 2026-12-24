import { expect, it } from "bun:test";
import {
  resolveItemSprite,
  resolveSpriteAppearance,
} from "@/libs/characterSprites/appearance";
import {
  buildCharacterCatalog,
  expandCharacterDesignVariants,
} from "@/libs/characterSprites/catalog";
import {
  characterDesignColors,
  characterDesignDyeChannels,
} from "@/libs/characterSprites/designs";
import { customCharacterConfig } from "../../setup/customCharacters";
import { nativeCharacterDesign } from "../../setup/nativeCharacterDesign";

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

it("offers the authored palette and individual material colors on both bodies", () => {
  const config = layeredDesign();
  config.defaultColor = "original";
  for (const body of ["male", "female"] as const)
    config.variants[`${body}/original/blue`] = config.variants[
      `${body}/gray/blue`
    ]!.map((sheet) => ({ ...sheet, fourTone: { reference: 0.5 } }));
  expect(characterDesignColors(config)).toContain("original");
  expect(characterDesignColors(config, ["male", "female"], "cloth")).toContain("blue");
});

it("keeps the original main colour separate from cloth dyes for each preview body", () => {
  const config = nativeCharacterDesign();
  expect(characterDesignColors(config)).toContain("original");
  const shared = characterDesignDyeChannels(config);
  const male = characterDesignDyeChannels(config, ["male"]);
  expect(shared.map(({ channel }) => channel)).toEqual(["cloth", "top"]);
  expect(male.map(({ channel }) => channel)).toEqual(["cloth", "trim", "top"]);
  for (const channels of [shared, male]) {
    expect(channels.find(({ channel }) => channel === "top")?.colors).toEqual([
      "blue",
      "red",
    ]);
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

it("keeps outfit components separate on full and movement sheets", () => {
  const config = layeredDesign();
  for (const sheets of Object.values(config.variants)) {
    sheets[0]!.component = "coat";
    sheets[1]!.component = "trim";
  }
  const catalog = buildCharacterCatalog([{ id: "outfit", characterConfig: config }]);
  expect(expandCharacterDesignVariants(catalog, "outfit")).toEqual(config.variants);
});
