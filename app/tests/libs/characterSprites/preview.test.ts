import { describe, expect, it } from "bun:test";
import {
  previewSpriteDesign,
  resolveSpriteAppearance,
} from "@/libs/characterSprites/appearance";
import {
  CHARACTER_CONFIG_MAX_BYTES,
  type CharacterConfig,
  characterConfigValidator,
} from "@/validators/characterAsset";
import { characterAssets } from "../../setup/characterSprites";
import { customCharacterConfig } from "../../setup/customCharacters";

describe("Character design preview", () => {
  it("keeps a 256-variant design export within the settings import limit", () => {
    const source = customCharacterConfig("head-hard");
    const variants: CharacterConfig["variants"] = {};
    for (const body of ["male", "female"])
      for (let index = 0; index < 128; index++)
        variants[`${body}/color${index}/blue`] = source.variants[`${body}/light/blue`]!;
    const config = characterConfigValidator.parse({
      ...source,
      defaultColor: "color0",
      variants,
    });
    const json = JSON.stringify(config);
    expect(Buffer.byteLength(json)).toBeLessThanOrEqual(CHARACTER_CONFIG_MAX_BYTES);
    expect(characterConfigValidator.parse(JSON.parse(json))).toEqual(config);
  });

  it.each(["Male", "Female"])("mirrors only the selected %s equipment", (gender) => {
    const base = resolveSpriteAppearance({ gender });
    const result = previewSpriteDesign(
      base,
      "katana",
      { category: "equipment", replacementSlots: [] },
      "black",
      "blue",
      true,
    );
    expect(result.body).toBe(base.body);
    expect(result.layers).toEqual([
      ...base.layers,
      expect.objectContaining({ profile: "katana", mirror: true }),
    ]);
  });

  it.each(["head-soft", "head-sharp", "hair-long", "body"])(
    "replaces the corresponding base role when previewing %s",
    (id) => {
      const config = characterAssets.find((asset) => asset.id === id)!.characterConfig;
      const result = previewSpriteDesign(
        resolveSpriteAppearance({}),
        id,
        config,
        "black",
        "blue",
        false,
      );
      const role = config.category;
      expect(result.layers.filter((layer) => layer.profile === id)).toHaveLength(1);
      expect(
        result.layers.some((layer) => layer.slot === role && layer.profile !== id),
      ).toBe(false);
      expect(result.layers.some((layer) => layer.profile === "shirt")).toBe(true);
      if (role === "body" || role === "head")
        expect(
          result.layers
            .filter((layer) => layer.slot === "body" || layer.slot === "head")
            .every((layer) => layer.color === "black"),
        ).toBe(true);
    },
  );
});
