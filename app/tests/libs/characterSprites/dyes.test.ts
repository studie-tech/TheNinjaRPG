import { describe, expect, it } from "bun:test";
import {
  resolveItemSprite,
  resolveSpriteAppearance,
} from "@/libs/characterSprites/appearance";
import {
  type CharacterSheet,
  resolveCharacterVariantSheets,
  spriteLayerSheets,
} from "@/libs/characterSprites/catalog";
import { characterDesignDyeZones } from "@/libs/characterSprites/designs";
import { composeCharacterPixels } from "@/libs/rendering/characterDepth";
import {
  defaultSpriteWardrobe,
  starterClothingPalettes,
} from "@/validators/spriteWardrobe";
import { characterAssets, characterCatalog } from "../../setup/characterSprites";

const sheets = (color: string): CharacterSheet[] => [
  {
    image: color,
    layout: 0,
    z: 0,
    material: "cloth",
    part: "garment",
    bodyRegions: true,
  },
];

describe("clothing dye zones", () => {
  it.each([false, true])(
    "keeps zone boundaries, skin and alpha at intensity=%s",
    (intensity) => {
      const sources = {
        gray: sheets("gray"),
        red: sheets("red"),
        blue: sheets("blue"),
      };
      const selected = resolveCharacterVariantSheets(
        (color) => sources[color as keyof typeof sources],
        { defaultColor: "gray", defaultEyes: "blue" },
        { color: "gray", materialColors: { top: "red", footwear: "blue" } },
      )!;
      const rgba = {
        gray: [128, 128, 128, 255],
        red: [255, 0, 0, 255],
        blue: [0, 0, 255, 255],
      };
      const inputs = selected.map((sheet) => {
        const pixels = new Uint8Array(16),
          depth = new Uint8Array(16);
        for (let index = 0; index < 4; index++) {
          pixels.set(
            intensity ? [128, 0, 0, 255] : rgba[sheet.image as keyof typeof rgba],
            index * 4,
          );
          depth.set([0, 1, [1, 5, 7, 0][index]!, 255], index * 4);
        }
        return {
          pixels,
          depth,
          width: 2,
          height: 2,
          pixelsPerUnit: 2,
          mirror: false,
          z: 0,
          ...(intensity
            ? {
                intensityTint: (sheet.image === "red"
                  ? [1, 0, 0]
                  : sheet.image === "blue"
                    ? [0, 0, 1]
                    : [0.21586, 0.21586, 0.21586]) as [number, number, number],
              }
            : {}),
          bodyRegions: new Set(
            Array.from({ length: 16 }, (_, i) => i).filter(
              (region) => !sheet.dyeRegions!.includes(region),
            ),
          ),
          frame: { x: 0, y: 0, width: 2, height: 2, size: 2 },
        };
      });
      expect([...composeCharacterPixels(inputs, 2, 2)]).toEqual([
        255, 0, 0, 255, 128, 128, 128, 255, 0, 0, 255, 255, 128, 128, 128, 255,
      ]);
      expect(
        resolveCharacterVariantSheets(
          () => [{ ...sheets("skin")[0]!, material: undefined }],
          undefined,
          { color: "gray", materialColors: { top: "red" } },
        ),
      ).toHaveLength(1);
    },
  );

  it("shares a single palette pass across matching zones and omits unchanged dyes", () => {
    const sources = { gray: sheets("gray"), black: sheets("black") };
    const selected = resolveCharacterVariantSheets(
      (color) => sources[color as keyof typeof sources],
      undefined,
      {
        color: "gray",
        materialColors: { top: "gray", trousers: "black", footwear: "black" },
      },
    )!;
    expect(selected).toHaveLength(2);
    expect(selected[1]?.dyeRegions).toEqual([5, 6, 7]);
  });

  it("inherits each variant dye independently and falls back for missing palettes", () => {
    expect(
      resolveItemSprite(
        { characterMaterialColors: { top: "blue", trousers: "black", cloth: "gray" } },
        { characterMaterialColors: { top: "red", trousers: null } },
      ).materialColors,
    ).toEqual({ top: "red", trousers: "black", cloth: "gray" });
    expect(
      resolveCharacterVariantSheets(
        (color) => (color === "gray" ? sheets(color) : undefined),
        undefined,
        { color: "gray", materialColors: { top: "unavailable" } },
      ),
    ).toEqual(sheets("gray"));
  });

  it.each(["male", "female"] as const)(
    "preserves the authored movement and attack timelines for every zone on %s",
    (body) => {
      const config = characterAssets.find((asset) => asset.id === "outfit-shinobi")!
        .characterConfig!;
      expect(characterDesignDyeZones(config)).toEqual([
        "top",
        "trousers",
        "wraps",
        "footwear",
      ]);
      for (const mode of ["all", "travel"] as const) {
        const selected = spriteLayerSheets(
          characterCatalog,
          { version: 1, body, layers: [] },
          {
            profile: "outfit-shinobi",
            color: "gray",
            materialColors: {
              top: "blue",
              trousers: "black",
              wraps: "brown",
              footwear: "black",
            },
          },
          mode,
        );
        expect(selected.some((sheet) => sheet.dyeRegions?.includes(7))).toBe(true);
        for (const sheet of selected) {
          expect(characterCatalog.layouts[sheet.layout]).toBeDefined();
          expect(sheet.depth).toBeTruthy();
          if (sheet.material !== "cloth") expect(sheet.dyeRegions).toBeUndefined();
        }
        expect(
          new Set(
            selected.flatMap((sheet) =>
              Object.keys(characterCatalog.layouts[sheet.layout]!.clips),
            ),
          ),
        ).toContain("walk");
        if (mode === "all")
          expect(
            selected.some(
              (sheet) => characterCatalog.layouts[sheet.layout]!.clips.slash,
            ),
          ).toBe(true);
      }
    },
  );

  it("resolves every starter palette and keeps removable accessories out of natural traits", () => {
    for (const palette of starterClothingPalettes) {
      const appearance = resolveSpriteAppearance({
        spriteWardrobe: { ...defaultSpriteWardrobe, clothing: palette.clothing },
      });
      expect(appearance.layers.find((layer) => layer.slot === "shirt")?.color).toBe(
        palette.clothing.top,
      );
      expect(appearance.layers.find((layer) => layer.slot === "legs")?.color).toBe(
        palette.clothing.trousers,
      );
    }
    const appearance = resolveSpriteAppearance({
      spriteWardrobe: {
        ...defaultSpriteWardrobe,
        accessories: { eyeWrap: true, glasses: true, piercing: true },
      },
    });
    expect(appearance.layers.map((layer) => layer.profile)).toEqual(
      expect.arrayContaining(["bandana", "glasses", "piercing"]),
    );
    expect(
      resolveSpriteAppearance({
        attributes: ["Hat", "Glasses", "Piercing"],
      }).layers.map((layer) => layer.profile),
    ).not.toContain("bandana");
  });
});
