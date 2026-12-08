import { describe, expect, it } from "bun:test";
import {
  buildCharacterCatalog,
  type CharacterSheet,
  resolveCharacterVariantSheets,
} from "@/libs/characterSprites/catalog";
import { shadeCharacterMedia } from "@/libs/characterSprites/characterMedia";
import type { CharacterMedia } from "@/libs/characterSprites/characterMediaDecode";
import {
  characterDesignColors,
  characterMaterialLabel,
} from "@/libs/characterSprites/designs";
import { characterDyeMask } from "@/libs/characterSprites/dyeMasks";
import {
  packCharacterCatalog,
  unpackCharacterCatalog,
} from "@/libs/characterSprites/transport";
import { characterConfigValidator } from "@/validators/characterAsset";
import { characterAssets } from "../../setup/characterSprites";

const palette = {
  red: [0.6, 0.02, 0.03],
  blue: [0.03, 0.08, 0.4],
} satisfies Record<string, [number, number, number]>;
const source: CharacterMedia = {
  width: 4,
  height: 1,
  depth: new Uint8Array([0, 0, 16, 255, 0, 0, 32, 255, 0, 0, 48, 255, 0, 0, 0, 0]),
  indexes: new Uint8Array([3, 7, 11, 0]),
  albedo: new Uint8Array([110, 110, 110, 140, 115, 80, 240, 190, 155]),
};

describe("authored material channels", () => {
  it("interns masks across colour variants and rejects missing shared mask references", () => {
    const config = structuredClone(
      characterAssets.find((a) => a.id === "shirt")!.characterConfig!,
    );
    config.materialPalette = palette;
    config.materialLabels = { cloth: "Outer fabric", secondary: "Inner panel" };
    for (const [key, sheets] of Object.entries(config.variants))
      config.variants[key] = sheets
        .filter((sheet) => sheet.material === "cloth")
        .map((sheet) => ({
          ...sheet,
          fourTone: { reference: 0.25, channels: "15" },
          travel: undefined,
          offhand: undefined,
        }));
    const source = buildCharacterCatalog([{ id: "shirt", characterConfig: config }]);
    const packed = packCharacterCatalog(source);
    expect(packed.masks).toEqual(["15"]);
    expect(packed.fourTones).toEqual([{ reference: 0.25, channels: 0 }]);
    expect(unpackCharacterCatalog(packed)).toEqual(source);
    expect(() =>
      unpackCharacterCatalog({ ...structuredClone(packed), masks: [] }),
    ).toThrow("dye mask reference");
    expect(() =>
      unpackCharacterCatalog({ ...structuredClone(packed), fourTones: [] }),
    ).toThrow("lighting reference");
    expect(() =>
      unpackCharacterCatalog({ ...structuredClone(packed), intensityTints: [] }),
    ).toThrow("tint reference");
  });
  it("bounds compact mask runs and shades them identically to literal masks", () => {
    expect(characterDyeMask("~2:1,6:1,0:1")).toBe("260");
    for (const mask of ["~2:99999", "~2:0", "~9:1", "~2:1,", "bad"])
      expect(() => characterDyeMask(mask)).toThrow();
    expect(
      shadeCharacterMedia(source, {
        reference: 0.25,
        channels: "~2:1,6:1,0:1",
        tints: { metal: palette.blue },
      }),
    ).toEqual(
      shadeCharacterMedia(source, {
        reference: 0.25,
        channels: "260",
        tints: { metal: palette.blue },
      }),
    );
  });
  it("shades each surface once while retaining natural palettes, transparency and depth", () => {
    const material = { reference: 0.25, channels: "260" };
    const depth = source.depth.slice();
    const pixels = shadeCharacterMedia(source, {
      ...material,
      channels: material.channels,
      tints: { metal: palette.blue, leather: palette.red },
    });
    const blue = shadeCharacterMedia(source, material, palette.blue);
    const red = shadeCharacterMedia(source, material, palette.red);
    const natural = shadeCharacterMedia(source, material);
    expect(pixels.slice(0, 4)).toEqual(blue.slice(0, 4));
    expect(pixels.slice(4, 8)).toEqual(red.slice(4, 8));
    expect(pixels.slice(8)).toEqual(natural.slice(8));
    expect(source.depth).toEqual(depth);
    expect(() =>
      shadeCharacterMedia(source, { reference: 0.25, channels: "2" }),
    ).toThrow("dye mask");
  });

  it("retains painted RGB exactly until an individual surface is dyed", () => {
    const painted = { ...source, indexes: new Uint8Array([1, 5, 9, 0]) };
    const material = {
      reference: 0.25,
      original: true as const,
      channels: "140",
    };
    const pixels = shadeCharacterMedia(painted, material);
    expect([...pixels]).toEqual([
      110, 110, 110, 255, 140, 115, 80, 255, 240, 190, 155, 255, 0, 0, 0, 0,
    ]);
    const dyed = shadeCharacterMedia(painted, {
      ...material,
      tints: { cloth: palette.blue },
    });
    expect(dyed.slice(0, 3)).not.toEqual(pixels.slice(0, 3));
    expect(dyed.slice(4)).toEqual(pixels.slice(4));
  });

  it("keeps shared image selection and resolves both hands and travel surfaces independently", () => {
    const atlas = {
      image: "shared",
      z: 0,
      layout: 0,
      fourTone: {
        reference: 0.25,
        channels: "12",
      },
    };
    const sheet: CharacterSheet = {
      ...atlas,
      part: "shirt",
      material: "cloth",
      bodyRegions: true,
      offhand: atlas,
      travel: { ...atlas, offhand: atlas },
    };
    const selected = resolveCharacterVariantSheets(
      () => [sheet],
      { defaultColor: "gray", defaultEyes: "blue", materialPalette: palette },
      { color: "gray", materialColors: { cloth: "red", metal: "blue", top: "blue" } },
    )!;
    expect(selected).toHaveLength(2);
    expect(selected[0]!.image).toBe("shared");
    expect(selected[0]!.fourTone!.tints).toEqual({
      cloth: palette.red,
      metal: palette.blue,
    });
    expect(selected[0]!.offhand!.fourTone!.tints).toEqual(selected[0]!.fourTone!.tints);
    expect(selected[1]!.travel!.offhand!.fourTone!.tints).toEqual({
      cloth: palette.blue,
      metal: palette.blue,
    });
    expect(selected[1]!.dyeRegions).toEqual([1, 2]);
    expect(sheet.fourTone!.tints).toBeUndefined();
    expect(
      resolveCharacterVariantSheets(
        () => [sheet],
        { defaultColor: "gray", defaultEyes: "blue", materialPalette: palette },
        { color: "gray", materialColors: { cloth: "blue", top: "blue" } },
      ),
    ).toHaveLength(1);
    expect(
      resolveCharacterVariantSheets(
        () => [sheet],
        { defaultColor: "gray", defaultEyes: "blue", materialPalette: palette },
        { color: "gray", materialColors: { metal: "missing" } },
      )![0]!.fourTone!.tints,
    ).toBeUndefined();
  });

  it("offers physical surface labels and only palettes supported by both bodies", () => {
    const base = structuredClone(
      characterAssets.find((a) => a.id === "shirt")!.characterConfig!,
    );
    base.materialPalette = palette;
    base.materialLabels = { cloth: "Outer fabric", secondary: "Inner panel" };
    for (const sheets of Object.values(base.variants))
      for (const sheet of sheets)
        if (sheet.material === "cloth")
          sheet.fourTone = { reference: 0.25, channels: "15" };
    expect(characterDesignColors(base, ["male", "female"], "secondary")).toEqual([
      "blue",
      "red",
    ]);
    expect(characterMaterialLabel(base, "secondary")).toBe("Inner panel");
    expect(characterDesignColors(base, ["male", "female"], "gem")).toEqual([]);
    for (const [key, sheets] of Object.entries(base.variants))
      if (key.startsWith("female/"))
        for (const sheet of sheets) if (sheet.fourTone) sheet.fourTone.channels = "1";
    expect(characterDesignColors(base, ["male", "female"], "secondary")).toEqual([]);
    delete base.materialPalette;
    expect(characterConfigValidator.safeParse(base).success).toBe(false);
  });
});
