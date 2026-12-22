import { describe, expect, it } from "bun:test";
import {
  anonymousSpriteAppearance,
  resolveItemSprite,
  resolveSpriteAppearance,
  resolveSpriteEquipment,
  withSpriteEquipment,
} from "@/libs/characterSprites/appearance";
import {
  buildCharacterCatalog,
  spriteLayerSheets,
  visibleSpriteLayers,
} from "@/libs/characterSprites/catalog";
import {
  characterDesignColors,
  characterDesignEyes,
} from "@/libs/characterSprites/designs";
import { characterSelectionError } from "@/libs/characterSprites/equipment";
import {
  characterPlaygroundAppearance,
  parseCharacterPlaygroundRecipe,
} from "@/libs/characterSprites/playground";
import { readFittedAppearance } from "@/libs/rendering/world3d/fittedAppearance";
import { readCharacterModelLibrary } from "@/libs/rendering/world3d/modelLibrary";
import { worldNpcAppearances } from "@/libs/rendering/world3d/npcAppearances";
import { characterConfigValidator } from "@/validators/characterAsset";
import { characterColors } from "@/validators/characterSprites";
import { attributes, colors, skin_colors } from "@/validators/register";
import { characterAssets, characterCatalog } from "../../setup/characterSprites";
import { customCharacterConfig } from "../../setup/customCharacters";

describe("character appearances", () => {
  it.each([
    ["Female", "female"],
    ["Male", "male"],
    ["Other", "male"],
    [undefined, "male"],
  ] as const)("derives the body from gender %s", (gender, body) => {
    expect(resolveSpriteAppearance({ gender }).body).toBe(body);
  });

  it("selects every imported hairstyle, outfit and equipment design for the chosen gender while retaining dye and attachment choices", () => {
    for (const asset of characterAssets) {
      const config = asset.characterConfig;
      for (const gender of ["Male", "Female"]) {
        const base = resolveSpriteAppearance({
          gender,
          attributes: ["Long Braids", "Red hair"],
        });
        const look = {
          ...base,
          layers: [
            {
              profile: asset.id,
              slot: "equipment",
              color: config.defaultColor,
              eyes: config.defaultEyes,
              materialColors: { cloth: config.defaultColor },
              mirror: true,
            },
          ],
        };
        const selected = spriteLayerSheets(
          characterCatalog,
          look,
          look.layers[0]!,
          "all",
        );
        expect(selected.length).toBeGreaterThan(0);
        expect(selected.every((sheet) => !!sheet.depth)).toBe(true);
        const authored =
          characterCatalog.entries[
            `${asset.id}/${look.body}/${config.defaultColor}/${config.defaultEyes}`
          ];
        expect(authored).toBeDefined();
        expect(look.layers[0]!.materialColors).toEqual({ cloth: config.defaultColor });
        expect(look.layers[0]!.mirror).toBe(true);
      }
    }
  });
  it("keeps natural features saved while enclosed headwear hides incompatible hair and beards", () => {
    const natural = resolveSpriteAppearance({
      attributes: ["Twin Buns", "Long Beard"],
    });
    const helmet = withSpriteEquipment(natural, [
      { profile: "headwear-97f223f1f8", color: "silver", slot: "equipment-head" },
    ]);
    const visible = visibleSpriteLayers(characterCatalog, helmet);
    expect(
      visible.some((layer) => layer.slot === "hair" || layer.slot === "beard"),
    ).toBe(false);
    expect(visible.some((layer) => layer.profile === "headwear-97f223f1f8")).toBe(true);
    const circlet = withSpriteEquipment(natural, [
      { profile: "headwear-ee61e12ea9", color: "silver", slot: "equipment-head" },
    ]);
    expect(
      visibleSpriteLayers(characterCatalog, circlet).filter(
        (layer) => layer.slot === "hair" || layer.slot === "beard",
      ),
    ).toHaveLength(2);
    expect(natural.layers.some((layer) => layer.slot === "hair")).toBe(true);
    expect(natural.layers.some((layer) => layer.slot === "beard")).toBe(true);
  });

  it("accepts new saved equipment designs and rejects hidden or invalid assignments", () => {
    const config = characterAssets.find(
      (asset) => asset.id === "shirt",
    )!.characterConfig;
    const asset = {
      id: "custom-design",
      type: "CHARACTER",
      hidden: false,
      characterConfig: config,
    };
    expect(characterSelectionError("custom-design", null, asset)).toBeNull();
    expect(characterSelectionError("missing", null, undefined)).toContain("existing");
    expect(
      characterSelectionError("custom-design", null, { ...asset, hidden: true }),
    ).toContain("visible");
    expect(
      characterSelectionError("custom-design", "custom-design", {
        ...asset,
        hidden: true,
      }),
    ).toBeNull();
  });

  it.each(["great-katana", "elemental-staff"])(
    "keeps %s on existing outfits but rejects new standalone hand assignments",
    (id) => {
      const asset = {
        id,
        type: "CHARACTER",
        hidden: false,
        characterConfig: null,
        characterManifest: { category: "equipment" as const },
      };
      expect(characterSelectionError(id, null, asset, "HAND")).toContain("either hand");
      expect(characterSelectionError(id, id, asset, "HAND")).toBeNull();
      expect(characterSelectionError(id, null, asset, "ITEM")).toBeNull();
      expect(
        characterSelectionError("katana", id, { ...asset, id: "katana" }, "HAND"),
      ).toBeNull();
      expect(
        characterSelectionError("gloves", id, { ...asset, id: "gloves" }, "HAND"),
      ).toBeNull();
      expect(characterSelectionError(null, id, undefined, "HAND")).toBeNull();
    },
  );

  it.each([
    { eyes: "black", defaultEyes: "blue", expectedEyes: "black" },
    { eyes: undefined, defaultEyes: "black", expectedEyes: "black" },
    { eyes: "blue", defaultEyes: "black", expectedEyes: "blue" },
  ])(
    "resolves equipment eyes $eyes with saved default $defaultEyes",
    ({ eyes, defaultEyes, expectedEyes }) => {
      const config = customCharacterConfig("shirt");
      config.defaultEyes = defaultEyes;
      for (const body of ["male", "female"])
        for (const color of ["gray", "red"])
          config.variants[`${body}/${color}/black`] =
            config.variants[`${body}/black/blue`]!;
      const catalog = buildCharacterCatalog([
        { id: "shirt", characterConfig: characterConfigValidator.parse(config) },
      ]);
      for (const body of ["male", "female"] as const)
        for (const color of ["gray", "red"]) {
          const appearance = { version: 1 as const, body, layers: [] };
          const layer = { profile: "shirt", color, eyes };
          const expected = config.variants[`${body}/${color}/${expectedEyes}`]![0]!;
          expect(spriteLayerSheets(catalog, appearance, layer)[0]!.image).toBe(
            expected.image,
          );
          expect(
            spriteLayerSheets(catalog, appearance, layer, "travel")[0]!.image,
          ).toBe(expected.travel!.image);
        }
    },
  );

  it("bundles every silhouette and palette offered by the equipment editors", () => {
    for (const profile of Object.keys(characterCatalog.designs).filter((id) =>
      ["equipment", "headgear", "accessory"].includes(
        characterCatalog.designs[id]!.category,
      ),
    )) {
      if (profile === "AUTO" || profile === "NONE") continue;
      for (const body of ["male", "female"] as const)
        for (const color of characterColors)
          expect(
            spriteLayerSheets(
              characterCatalog,
              { version: 1, body, layers: [] },
              { profile, color },
            ).length,
          ).toBeGreaterThan(0);
    }
  });
  it("keeps explicitly pending profiles but excludes omitted designs from fitted previews", async () => {
    const signal = AbortSignal.timeout(30000);
    const look = resolveSpriteAppearance({ gender: "Female" });
    const sources = Object.fromEntries(look.layers.map((x) => [x.profile, null]));
    const original = await readFittedAppearance(look, signal);
    expect(original?.body).toBe("female");
    expect(await readFittedAppearance(look, signal, async () => sources)).toEqual(
      original,
    );
    const missing = look.layers.find((layer) => layer.slot === "head");
    if (!missing) throw new Error("Missing head");
    const omitted = Object.fromEntries(
      Object.entries(sources).filter(([id]) => id !== missing.profile),
    );
    expect(
      await readFittedAppearance(look, signal, async () => omitted),
    ).toBeUndefined();
  });
  it("keeps the fitted body and colours when saved traits are missing from the scene", async () => {
    const signal = AbortSignal.timeout(30_000);
    const original = resolveSpriteAppearance({
      gender: "Male",
      attributes: ["Green Eyes", "Red Hair"],
    });
    const saved = resolveSpriteAppearance({
      gender: "Male",
      attributes: [
        "Green Eyes",
        "Red Hair",
        "Braided Hair",
        "Round features",
        "Full Beard",
        "Scar",
        "Tattoo",
      ],
    });
    const sources = Object.fromEntries(
      original.layers.map(({ profile }) => [profile, null]),
    );
    const fallback = await readFittedAppearance(original, signal);
    expect(fallback?.body).toBe("male");
    expect(await readFittedAppearance(saved, signal, async () => sources)).toEqual(
      fallback,
    );
  });

  it("round-trips authored NPC outfits through the staff wardrobe", async () => {
    const native = await readCharacterModelLibrary(AbortSignal.timeout(30_000));
    const configs = new Map(Object.entries(native.designs));
    for (const { appearance, files } of worldNpcAppearances) {
      const recipe = {
        version: 1,
        body: appearance.body,
        layers: appearance.layers.map((layer) => ({ ...layer, enabled: true })),
        animation: "walk",
        direction: 2,
      };
      const restored = parseCharacterPlaygroundRecipe(JSON.stringify(recipe), configs);
      expect(characterPlaygroundAppearance(restored), files[0]).toEqual(appearance);
    }
  });
  it("covers persisted creation traits and colours in native discovery and retained sheets", async () => {
    const native = await readCharacterModelLibrary(AbortSignal.timeout(30_000));
    for (const gender of ["Male", "Female"] as const)
      for (const trait of attributes)
        for (const color of colors)
          for (const skin of skin_colors) {
            const appearance = resolveSpriteAppearance({
              gender,
              attributes: [trait, `${color} Hair`, `${color} Eyes`, `${skin} Skin`],
            });
            for (const layer of appearance.layers) {
              const design = native.designs[layer.profile];
              if (!design) throw new Error(`Missing native design: ${layer.profile}`);
              // Fixed-colour marks do not expose identity or material palettes.
              if (Object.keys(design.identity).length || design.materialPalette)
                expect(characterDesignColors(design, [appearance.body])).toContain(
                  layer.color,
                );
              if (layer.eyes)
                expect(
                  characterDesignEyes(design, appearance.body, layer.color),
                ).toContain(layer.eyes);
              // Retained sheet fixtures cover published 2D designs; native-only styles have no atlas.
              if (characterCatalog.designs[layer.profile])
                expect(
                  spriteLayerSheets(characterCatalog, appearance, layer).length,
                ).toBeGreaterThan(0);
              if (
                layer.profile.startsWith("hair-") ||
                layer.profile.startsWith("beard-") ||
                layer.profile.startsWith("hairstyle-") ||
                layer.profile.startsWith("facial-hair-")
              )
                expect(layer.color).toBe(
                  color.toLowerCase().replace("blonde", "yellow"),
                );
            }
          }
  });
  it("resolves conflicting hair choices consistently for the gender-derived body", () => {
    const appearance = resolveSpriteAppearance({
      gender: "Other",
      attributes: ["Bald", "Long Hair", "Short Hair", "Long Beard", "Full Beard"],
    });
    expect(appearance.body).toBe("male");
    expect(appearance.layers.some((layer) => layer.profile.startsWith("hair-"))).toBe(
      false,
    );
    expect(
      appearance.layers
        .filter((layer) => layer.profile.startsWith("beard-"))
        .map((layer) => layer.profile),
    ).toEqual(["beard-long"]);
  });
  it("uses only saved appearance fields and inherits each variant field independently", () => {
    const item = {
      id: "unmapped",
      name: "Crimson Crown Katana",
      characterProfile: "katana",
      characterColor: "blue" as const,
    };
    expect(resolveItemSprite(item)).toEqual({ profile: "katana", color: "blue" });
    expect(resolveItemSprite(item, { name: "Emerald", characterColor: "red" })).toEqual(
      {
        profile: "katana",
        color: "red",
      },
    );
    expect(resolveItemSprite(item, { characterProfile: "sword" })).toEqual({
      profile: "sword",
      color: "blue",
    });
    expect(resolveItemSprite(item, { characterProfile: "AUTO" })).toEqual({
      profile: "katana",
      color: "blue",
    });
    expect(resolveItemSprite(item, { characterProfile: "NONE" })).toEqual({
      profile: "NONE",
      color: "blue",
    });
    expect(
      resolveItemSprite({ name: item.name, slot: "HAND", weaponType: "SWORD" }),
    ).toEqual({ profile: "NONE", color: "gray" });
    expect(resolveItemSprite({ ...item, id: "renamed", name: "Gold Ring" })).toEqual(
      resolveItemSprite(item),
    );
  });
  it("retains base clothing and physical equipment slots for authored replacement settings", () => {
    for (const [slot, profile] of [
      ["CHEST", "necklace"],
      ["CHEST", "cloak"],
      ["LEGS", "gem"],
      ["LEGS", "legarmour"],
      ["WAIST", "skirt"],
      ["FEET", "bracelet"],
      ["HEAD", "glasses"],
    ]) {
      const appearance = resolveSpriteAppearance({
        items: [
          {
            equipped: slot,
            item: { characterProfile: profile, characterColor: "blue" },
          },
        ],
      });
      expect(appearance.layers).toEqual(
        expect.arrayContaining([
          expect.objectContaining({ slot: "shirt", profile: "shirt" }),
          expect.objectContaining({ slot: "legs", profile: "pants" }),
          expect.objectContaining({ slot: "feet", profile: "sandals" }),
          expect.objectContaining({ slot, profile }),
        ]),
      );
    }
    const appearance = resolveSpriteAppearance({
      items: [
        {
          equipped: "ITEM_1",
          item: { characterProfile: "robe", characterColor: "red" },
        },
      ],
    });
    expect(appearance.layers.find((layer) => layer.profile === "robe")).toEqual({
      slot: "ITEM_1",
      profile: "robe",
      color: "red",
    });
    expect(appearance.layers.some((layer) => layer.profile === "shirt")).toBe(true);
  });
  it("shows saved thrown equipment only while an owned copy remains", () => {
    const owned = {
      id: "kunai",
      equipped: "THROWN",
      quantity: 1,
      item: {
        itemType: "CONSUMABLE",
        characterProfile: "dagger",
        characterColor: "silver" as const,
      },
    };
    expect(Object.values(resolveSpriteEquipment([owned]))).toEqual([
      { slot: "THROWN", profile: "dagger", color: "silver" },
    ]);
    expect(resolveSpriteEquipment([{ ...owned, quantity: 0 }])).toEqual({});
  });
  it("uses selected variants and staff overrides, and restores creation clothing after unequipping", () => {
    const item = {
      id: "custom",
      itemType: "ARMOR",
      slot: "CHEST",
      characterProfile: "plate",
      characterColor: "blue" as const,
      variants: [
        {
          id: "red",
          name: "Crimson",
          characterProfile: "leather",
          characterColor: "red" as const,
        },
      ],
    };
    const gear = [
      { id: "copy", item, equipped: "CHEST", activeVariantId: "red", quantity: 1 },
    ];
    const base = resolveSpriteAppearance({ attributes: ["Long Hair"] });
    const equipment = resolveSpriteEquipment(gear);
    const dressed = withSpriteEquipment(base, Object.values(equipment));
    expect(dressed.layers.find((layer) => layer.profile === "leather")).toMatchObject({
      profile: "leather",
      color: "red",
    });
    expect(
      withSpriteEquipment(base, []).layers.find((layer) => layer.slot === "shirt")
        ?.profile,
    ).toBe("shirt");
    expect(
      resolveSpriteAppearance({
        items: gear.map((row) => ({ ...row, equipped: "NONE" })),
      }),
    ).toEqual(resolveSpriteAppearance({}));
    expect(
      resolveSpriteAppearance({ items: gear.map((row) => ({ ...row, quantity: 0 })) }),
    ).toEqual(resolveSpriteAppearance({}));
    expect(
      resolveSpriteAppearance({
        items: gear.map((row) => ({ ...row, isInAuction: true })),
      }),
    ).toEqual(resolveSpriteAppearance({}));
  });
  it("gives anonymous fighters a uniform independent of their own attributes and equipment", () => {
    const patrol = anonymousSpriteAppearance(true);
    expect(patrol.layers).toEqual([
      ...anonymousSpriteAppearance().layers,
      { profile: "mask", color: "white" },
    ]);
    expect(visibleSpriteLayers(characterCatalog, patrol)).toEqual(patrol.layers);
    for (const appearance of [
      anonymousSpriteAppearance(),
      anonymousSpriteAppearance(true),
    ]) {
      expect(
        appearance.layers.some(
          (layer) => layer.profile.startsWith("hair-") || layer.mirror,
        ),
      ).toBe(false);
      for (const layer of appearance.layers)
        expect(
          spriteLayerSheets(characterCatalog, appearance, layer).length,
        ).toBeGreaterThan(0);
    }
  });
});
