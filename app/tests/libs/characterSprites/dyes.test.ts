import { describe, expect, it } from "bun:test";
import {
  resolveItemSprite,
  resolveSpriteAppearance,
} from "@/libs/characterSprites/appearance";
import { characterDesignDyeZones } from "@/libs/characterSprites/designs";
import {
  defaultSpriteWardrobe,
  starterClothingPalettes,
} from "@/validators/spriteWardrobe";
import { characterAssets, characterCatalog } from "../../setup/characterSprites";

describe("clothing dye zones", () => {
  it("inherits each variant dye independently", () => {
    expect(
      resolveItemSprite(
        { characterMaterialColors: { top: "blue", trousers: "black", cloth: "gray" } },
        { characterMaterialColors: { top: "red", trousers: null } },
      ).materialColors,
    ).toEqual({ top: "red", trousers: "black", cloth: "gray" });
  });

  it.each(["male", "female"] as const)(
    "preserves the authored movement and attack timelines for dyeable clothing on %s",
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
        const sheets = characterCatalog.entries[`outfit-shinobi/${body}/gray/blue`]!;
        const selected =
          mode === "all" ? sheets : sheets.flatMap((sheet) => sheet.travel ?? []);
        expect(selected.some((sheet) => sheet.bodyRegions)).toBe(true);
        for (const sheet of selected) {
          expect(characterCatalog.layouts[sheet.layout]).toBeDefined();
          expect(sheet.depth).toBeTruthy();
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
