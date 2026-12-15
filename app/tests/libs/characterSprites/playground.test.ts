import { expect, it } from "bun:test";
import { buildCharacterCatalog } from "@/libs/characterSprites/catalog";
import {
  changePlaygroundBody,
  characterPlaygroundAppearance,
  characterPlaygroundCoverage,
  characterWardrobeCategory,
  defaultCharacterPlaygroundRecipe,
  parseCharacterPlaygroundRecipe,
  wearCharacterDesign,
} from "@/libs/characterSprites/playground";
import { characterAssets } from "../../setup/characterSprites";

const catalog = buildCharacterCatalog(characterAssets);
it("pairs starter faces with both bodies and preserves custom face selections", () => {
  const recipe = defaultCharacterPlaygroundRecipe();
  const head = recipe.layers.find((layer) => layer.slot === "head")!;
  head.eyes = "blue";
  const female = changePlaygroundBody(recipe, "female");
  expect(female.layers.find((layer) => layer.slot === "head")).toEqual({
    ...head,
    profile: "head-soft",
  });
  expect(changePlaygroundBody(female, "male")).toEqual(recipe);
  expect(head.profile).toBe("head-hard");
  head.profile = "custom-face";
  expect(changePlaygroundBody(recipe, "female").layers).toEqual(recipe.layers);
});
it("imports independent material palettes while requiring a real base colour variant", () => {
  const current = new Map(
    [...configs].map(([id, config]) => [id, structuredClone(config)]),
  );
  const recipe = defaultCharacterPlaygroundRecipe();
  const layer = recipe.layers.find((layer) => layer.profile === "hair-short")!;
  current.get(layer.profile)!.materialPalette = { gold: [0.8, 0.5, 0.1] };
  layer.materialColors = { cloth: "gold" };
  expect(parseCharacterPlaygroundRecipe(JSON.stringify(recipe), current)).toEqual(
    recipe,
  );
  layer.color = "gold";
  expect(() =>
    parseCharacterPlaygroundRecipe(JSON.stringify(recipe), current),
  ).toThrow();
});
it("round-trips a layered recipe with dyes, disabled equipment and left-hand attachments", () => {
  const recipe = defaultCharacterPlaygroundRecipe();
  recipe.layers.push({
    slot: "offhand",
    profile: "katana",
    color: "blue",
    mirror: true,
    materialColors: { metal: "silver", top: "purple" },
    enabled: false,
  });
  const restored = parseCharacterPlaygroundRecipe(JSON.stringify(recipe), configs);
  expect(restored).toEqual(recipe);
  expect(
    characterPlaygroundAppearance(restored).layers.some(
      (layer) => layer.slot === "offhand",
    ),
  ).toBe(false);
  expect(
    characterPlaygroundAppearance(restored).layers.every(
      (layer) => !("enabled" in layer),
    ),
  ).toBe(true);
});
it("preserves explicit thrust requests when importing recipes", () => {
  const recipe = {
    ...defaultCharacterPlaygroundRecipe(),
    animation: "thrust" as const,
  };
  expect(parseCharacterPlaygroundRecipe(JSON.stringify(recipe), configs)).toEqual(
    recipe,
  );
});
it("rejects unknown references, duplicate slots and oversized imported recipes", () => {
  const recipe = defaultCharacterPlaygroundRecipe();
  expect(() =>
    parseCharacterPlaygroundRecipe(
      JSON.stringify({
        ...recipe,
        layers: [{ ...recipe.layers[0], profile: "missing" }],
      }),
      configs,
    ),
  ).toThrow("Unknown character designs");
  expect(() =>
    parseCharacterPlaygroundRecipe(
      JSON.stringify({ ...recipe, layers: [recipe.layers[0], recipe.layers[0]] }),
      configs,
    ),
  ).toThrow("valid layers");
  expect(() => parseCharacterPlaygroundRecipe(" ".repeat(65537), configs)).toThrow(
    "64 KB",
  );
});
it("reports exact frame counts and layers replaced by equipment", () => {
  const recipe = defaultCharacterPlaygroundRecipe();
  recipe.layers.push({
    slot: "outfit",
    profile: "outfit-shinobi",
    color: "black",
    enabled: true,
  });
  const coverage = characterPlaygroundCoverage(catalog, recipe);
  expect(coverage.frames).toBe(8);
  expect(coverage.coveredSlots).toContain("shirt");
  expect(coverage.missingAnimations).toEqual([]);
});

it("rejects unavailable palettes and reports unsupported builds without crashing the workbench", () => {
  const recipe = defaultCharacterPlaygroundRecipe();
  recipe.layers[0]!.color = "missing-palette";
  expect(() => parseCharacterPlaygroundRecipe(JSON.stringify(recipe), configs)).toThrow(
    "palette is unavailable",
  );
  const partial = buildCharacterCatalog(
    characterAssets.filter((asset) => asset.id !== "body"),
  );
  expect(
    characterPlaygroundCoverage(partial, defaultCharacterPlaygroundRecipe())
      .missingDesigns,
  ).toContain("body");
});

const configs = new Map(
  characterAssets.flatMap((asset) =>
    asset.characterConfig ? [[asset.id, asset.characterConfig] as const] : [],
  ),
);
const wear = (
  recipe: ReturnType<typeof defaultCharacterPlaygroundRecipe>,
  id: string,
  hand: "left" | "right" = "right",
) =>
  wearCharacterDesign(recipe, { id, characterConfig: configs.get(id)! }, configs, hand);

it("replaces a garment in one click, preserves base clothing and clears a conflicting full outfit", () => {
  const tops = characterAssets.filter(
    (asset) =>
      asset.characterConfig &&
      characterWardrobeCategory(asset.characterConfig) === "tops" &&
      asset.id !== "shirt",
  );
  expect(tops.length).toBeGreaterThan(1);
  let recipe = wear(defaultCharacterPlaygroundRecipe(), tops[0]!.id);
  recipe = wear(recipe, tops[1]!.id);
  expect(recipe.layers.filter((layer) => layer.slot === "wardrobe-tops")).toHaveLength(
    1,
  );
  expect(recipe.layers.some((layer) => layer.profile === tops[0]!.id)).toBe(false);
  expect(recipe.layers.some((layer) => layer.slot === "shirt")).toBe(true);
  recipe = wear(recipe, "outfit-shinobi");
  expect(recipe.layers.some((layer) => layer.slot === "wardrobe-tops")).toBe(false);
  expect(characterPlaygroundCoverage(catalog, recipe).coveredSlots).toContain("shirt");
  recipe = wear(recipe, tops[0]!.id);
  expect(recipe.layers.some((layer) => layer.profile === "outfit-shinobi")).toBe(false);
  expect(parseCharacterPlaygroundRecipe(JSON.stringify(recipe), configs)).toEqual(
    recipe,
  );
});

it("replaces leg garments in the same clothing destination even without skin coverage masks", () => {
  const config = {
    ...configs.get("pants")!,
    replacesBodyParts: [],
  };
  expect(characterWardrobeCategory(config)).toBe("bottoms");
  const library = new Map([...configs, ["shorts", config], ["skirt", config]]);
  let recipe = wearCharacterDesign(
    defaultCharacterPlaygroundRecipe(),
    { id: "shorts", characterConfig: config },
    library,
  );
  recipe = wearCharacterDesign(
    recipe,
    { id: "skirt", characterConfig: config },
    library,
  );
  expect(recipe.layers.some((layer) => layer.profile === "shorts")).toBe(false);
  expect(recipe.layers.find((layer) => layer.profile === "skirt")?.slot).toBe(
    "wardrobe-bottoms-hips",
  );
  expect(recipe.layers.some((layer) => layer.slot === "legs")).toBe(true);
});

it("equips independent hands without stacking weapons on one hand", () => {
  let recipe = wear(defaultCharacterPlaygroundRecipe(), "katana");
  recipe = wear(recipe, "axe", "left");
  recipe = wear(recipe, "sword");
  expect(
    recipe.layers.filter((layer) => layer.slot.startsWith("weapon-")),
  ).toHaveLength(2);
  expect(recipe.layers.find((layer) => layer.slot === "weapon-right")?.profile).toBe(
    "sword",
  );
  expect(recipe.layers.find((layer) => layer.slot === "weapon-left")).toMatchObject({
    profile: "axe",
    mirror: true,
  });
  expect(recipe.layers.some((layer) => layer.profile === "katana")).toBe(false);
});

it.each([
  ["pants", "legarmour"],
  ["legarmour", "pants"],
] as const)(
  "keeps trousers and calf guards when wearing %s before %s",
  (first, next) => {
    let recipe = wear(defaultCharacterPlaygroundRecipe(), first);
    const saved = recipe.layers.at(-1)!;
    saved.materialColors = { metal: "blue", leather: "brown" };
    recipe = wear(recipe, next);
    expect(recipe.layers).toContainEqual(saved);
    expect(recipe.layers.some((layer) => layer.profile === next)).toBe(true);
    recipe = wear(recipe, "leggings");
    expect(recipe.layers.some((layer) => layer.profile === "legarmour")).toBe(true);
    expect(recipe.layers.some((layer) => layer.profile === "leggings")).toBe(true);
    const alternate = {
      id: "fitted-greaves",
      characterConfig: configs.get("legarmour")!,
    };
    const library = new Map([...configs, [alternate.id, alternate.characterConfig]]);
    recipe = wearCharacterDesign(recipe, alternate, library);
    expect(recipe.layers.some((layer) => layer.profile === "legarmour")).toBe(false);
    expect(recipe.layers.some((layer) => layer.profile === "leggings")).toBe(true);
    expect(recipe.layers.some((layer) => layer.profile === alternate.id)).toBe(true);
    expect(parseCharacterPlaygroundRecipe(JSON.stringify(recipe), library)).toEqual(
      recipe,
    );
  },
);

it.each([
  ["pants", "legarmour"],
  ["legarmour", "pants"],
] as const)("retains imported %s while adding %s", (first, next) => {
  const recipe = defaultCharacterPlaygroundRecipe();
  const imported = {
    profile: first,
    slot: "wardrobe-bottoms",
    color: "blue",
    enabled: true,
  };
  recipe.layers.push(imported);
  const changed = wear(recipe, next);
  expect(changed.layers).toContainEqual(imported);
  expect(changed.layers.some((layer) => layer.profile === next)).toBe(true);
  expect(parseCharacterPlaygroundRecipe(JSON.stringify(changed), configs)).toEqual(
    changed,
  );
});

it("keeps a full outfit under calf armour and clears it when selecting trousers", () => {
  let recipe = wear(defaultCharacterPlaygroundRecipe(), "outfit-shinobi");
  recipe = wear(recipe, "legarmour");
  expect(recipe.layers.some((layer) => layer.profile === "outfit-shinobi")).toBe(true);
  recipe = wear(recipe, "leggings");
  expect(recipe.layers.some((layer) => layer.profile === "outfit-shinobi")).toBe(false);
  expect(recipe.layers.some((layer) => layer.profile === "legarmour")).toBe(true);
});

it("retains natural colors when changing a face or hairstyle and permits bounded extra pieces", () => {
  let recipe = defaultCharacterPlaygroundRecipe();
  recipe.layers = recipe.layers.map((layer) =>
    layer.slot === "hair"
      ? { ...layer, color: "red" }
      : layer.slot === "head"
        ? { ...layer, color: "olive", eyes: "green" }
        : layer,
  );
  recipe = wear(recipe, "hair-long");
  recipe = wear(recipe, "head-soft");
  expect(recipe.layers.find((layer) => layer.slot === "hair")?.color).toBe("red");
  expect(recipe.layers.find((layer) => layer.slot === "head")).toMatchObject({
    color: "olive",
    eyes: "green",
  });
  const design = { id: "katana", characterConfig: configs.get("katana")! };
  while (recipe.layers.length < 32)
    recipe = wearCharacterDesign(
      recipe,
      design,
      configs,
      "right",
      `extra-${recipe.layers.length}`,
    );
  expect(wearCharacterDesign(recipe, design, configs, "right", "extra-limit")).toBe(
    recipe,
  );
});

it("replaces imported equipment slots by authored role while preserving the other hand", () => {
  const recipe = defaultCharacterPlaygroundRecipe();
  recipe.layers.push({
    slot: "custom-katana",
    profile: "katana",
    color: "gray",
    enabled: true,
  });
  recipe.layers.push({
    slot: "custom-axe",
    profile: "axe",
    color: "gray",
    enabled: true,
    mirror: true,
  });
  const changed = wear(recipe, "sword");
  expect(changed.layers.some((layer) => layer.profile === "katana")).toBe(false);
  expect(changed.layers.some((layer) => layer.profile === "axe" && layer.mirror)).toBe(
    true,
  );
});

it("keeps accessory destinations within the recipe slot bound for long design IDs", () => {
  const base = characterAssets.find(
    (asset) =>
      asset.characterConfig &&
      characterWardrobeCategory(asset.characterConfig) === "accessories",
  )!;
  const id = "a".repeat(32);
  const changed = wearCharacterDesign(
    defaultCharacterPlaygroundRecipe(),
    { id, characterConfig: base.characterConfig! },
    configs,
  );
  expect(changed.layers.at(-1)!.slot.length).toBeLessThanOrEqual(32);
  const repeated = wearCharacterDesign(
    changed,
    { id, characterConfig: base.characterConfig! },
    configs,
  );
  expect(repeated.layers.filter((layer) => layer.profile === id)).toHaveLength(1);
});

it("wears gloves and arm guards together while replacing another pair of gloves", () => {
  const gloves = characterAssets.filter(
    (asset) =>
      asset.characterConfig &&
      characterWardrobeCategory(asset.characterConfig) === "arms" &&
      asset.characterConfig.replacesBodyParts?.includes("hands"),
  );
  expect(gloves.length).toBeGreaterThan(1);
  let recipe = wear(defaultCharacterPlaygroundRecipe(), gloves[0]!.id);
  recipe = wear(recipe, "armarmour");
  recipe = wear(recipe, gloves[1]!.id);
  expect(recipe.layers.some((layer) => layer.profile === gloves[0]!.id)).toBe(false);
  expect(recipe.layers.some((layer) => layer.profile === gloves[1]!.id)).toBe(true);
  expect(recipe.layers.some((layer) => layer.profile === "armarmour")).toBe(true);
  expect(parseCharacterPlaygroundRecipe(JSON.stringify(recipe), configs)).toEqual(
    recipe,
  );
});

it.each(["ring", "bracelet"])(
  "keeps %s in accessories without replacing either weapon hand",
  (id) => {
    const config = configs.get(id)!;
    expect(config.category).toBe("accessory");
    expect(characterWardrobeCategory(config)).toBe("accessories");
    let recipe = wear(defaultCharacterPlaygroundRecipe(), "katana");
    recipe = wear(recipe, "shield", "left");
    recipe = wear(recipe, id);
    expect(recipe.layers.find((layer) => layer.profile === id)?.slot).toStartWith(
      "accessory-",
    );
    expect(
      recipe.layers.filter((layer) => layer.slot.startsWith("weapon-")),
    ).toHaveLength(2);
  },
);
