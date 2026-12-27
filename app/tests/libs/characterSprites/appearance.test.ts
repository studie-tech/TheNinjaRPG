import { describe, expect, it, vi } from "bun:test";
import {
  anonymousSpriteAppearance,
  resolveItemSprite,
  resolveSpriteAppearance,
  resolveSpriteEquipment,
  withSpriteEquipment,
} from "@/libs/characterSprites/appearance";
import { visibleSpriteLayers } from "@/libs/characterSprites/catalog";
import {
  characterDesignColors,
  characterDesignEyes,
} from "@/libs/characterSprites/designs";
import { characterSelectionError } from "@/libs/characterSprites/equipment";
import {
  characterPlaygroundAppearance,
  parseCharacterPlaygroundRecipe,
} from "@/libs/characterSprites/playground";
import { preloadCombatCharacter } from "@/libs/rendering/world3d/characterPreload";
import { readFittedAppearance } from "@/libs/rendering/world3d/fittedAppearance";
import casters from "@/libs/rendering/world3d/fittedCasters.json";
import { resolveWornOutfit } from "@/libs/rendering/world3d/fittedModelReferences";
import movement from "@/libs/rendering/world3d/fittedMovement.json";
import { readCharacterModelLibrary } from "@/libs/rendering/world3d/modelLibrary";
import * as profiles from "@/libs/rendering/world3d/modelProfile";
import { worldNpcAppearances } from "@/libs/rendering/world3d/npcAppearances";
import * as images from "@/utils/image";
import { characterConfigValidator } from "@/validators/characterAsset";
import { attributes, colors, skin_colors } from "@/validators/register";
import {
  characterAssets,
  characterCatalog,
  publishedLayerSheets,
} from "../../setup/characterSprites";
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

  it("bundles depth for every imported design on both bodies", () => {
    for (const { id, characterConfig } of characterAssets)
      for (const body of ["male", "female"] as const) {
        const sheets = publishedLayerSheets(body, {
          profile: id,
          color: characterConfig.defaultColor,
          eyes: characterConfig.defaultEyes,
        });
        expect(sheets.every((sheet) => !!sheet.depth)).toBe(true);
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

  it("offers authored eye variants alongside the saved default", () => {
    const config = customCharacterConfig("shirt");
    config.defaultEyes = "black";
    for (const body of ["male", "female"])
      for (const color of ["gray", "red"])
        config.variants[`${body}/${color}/black`] =
          config.variants[`${body}/black/blue`]!;
    const parsed = characterConfigValidator.parse(config);
    for (const body of ["male", "female"] as const)
      for (const color of ["gray", "red"])
        expect(characterDesignEyes(parsed, body, color).sort()).toEqual([
          "black",
          "blue",
        ]);
  });

  it("bundles every palette offered by the equipment editors", () => {
    for (const { id, characterConfig } of characterAssets) {
      if (!["equipment", "headgear", "accessory"].includes(characterConfig.category))
        continue;
      for (const color of characterDesignColors(characterConfig))
        for (const body of ["male", "female"] as const)
          expect(
            publishedLayerSheets(body, { profile: id, color }).length,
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
  it.each(["Male", "Female"])(
    "retains the %s field rig, skin marks and combat banks through poster and dye label edits",
    async (gender) => {
      const look = withSpriteEquipment(
        resolveSpriteAppearance({ gender, attributes: ["Scar", "Tattoo"] }),
        [{ slot: "HAND_1", profile: "katana", color: "black" }],
      );
      const signal = AbortSignal.timeout(30000);
      const original = await readFittedAppearance(look, signal);
      expect(original?.marks).toEqual([{ profile: "scar" }, { profile: "tattoo" }]);
      const { profiles: index } = await profiles.readCharacterModelIndex();
      const sources = Object.fromEntries(
        look.layers.map(({ profile }) => [profile, index[profile]!.manifest]),
      );
      const revisions = new Map(
        await Promise.all(
          ["scar", "tattoo", "shirt", "katana"].map(async (id) => {
            const reference = sources[id]!;
            const lease = profiles.acquireCharacterModelProfile(id, reference);
            try {
              const model = structuredClone(await lease.resource);
              if (id === "katana")
                model.metadata.materialLabels = {
                  ...model.metadata.materialLabels,
                  metal: "Steel blade",
                };
              else delete model.presentation;
              sources[id] = { ...reference, sha256: "a".repeat(64) };
              return [id, model] as const;
            } finally {
              lease.release();
            }
          }),
        ),
      );
      const release = vi.fn();
      const acquire = vi
        .spyOn(profiles, "acquireCharacterModelProfile")
        .mockImplementation((id) => ({
          resource: Promise.resolve(revisions.get(id)!),
          release,
        }));
      const prefetch = vi.spyOn(images, "prefetchMedia").mockResolvedValue();
      try {
        expect(await readFittedAppearance(look, signal, async () => sources)).toEqual(
          original,
        );
        expect(
          (await resolveWornOutfit(look, (id) => sources[id]))?.appearance,
        ).toEqual(look);
        await preloadCombatCharacter(look, async () => sources);
        expect(prefetch).toHaveBeenCalledWith({
          textures: [movement[look.body].travel.url, casters[look.body].url],
        });
        expect(acquire).toHaveBeenCalledTimes(3 * revisions.size);
        for (const [id, model] of revisions) {
          const edited = structuredClone(model);
          edited.variants[look.body].main[0]!.media.sha256 = "b".repeat(64);
          revisions.set(id, edited);
          expect(
            await readFittedAppearance(look, signal, async () => sources),
          ).toBeUndefined();
          expect(
            (
              await resolveWornOutfit(look, (key) => sources[key])
            )?.appearance.layers.some((layer) => layer.profile === id),
          ).toBeFalsy();
          revisions.set(id, model);
        }
        expect(release).toHaveBeenCalledTimes(acquire.mock.calls.length);
      } finally {
        acquire.mockRestore();
        prefetch.mockRestore();
      }
    },
  );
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
                  publishedLayerSheets(appearance.body, layer).length,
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
        expect(publishedLayerSheets(appearance.body, layer).length).toBeGreaterThan(0);
    }
  });
});
