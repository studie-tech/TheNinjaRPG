import { expect, it } from "bun:test";
import {
  characterFeatureOptions,
  characterFeatureProfiles,
  missingCharacterFeatureFallback,
} from "@/libs/characterSprites/features";

it("offers core defaults while discovery loads and only published natural artwork afterwards", () => {
  expect(characterFeatureOptions()).toMatchObject({
    face: ["Soft features", "Hard features"],
    hairstyle: ["Short Hair", "Bald"],
    facialHair: ["None"],
    scar: false,
    tattoo: false,
  });
  expect(characterFeatureOptions(["head-soft", "hair-short", "beard-stubble"])).toEqual(
    {
      face: ["Soft features"],
      hairstyle: ["Short Hair", "Bald"],
      facialHair: ["None", "Stubble"],
      scar: false,
      tattoo: false,
    },
  );
  expect(characterFeatureOptions(characterFeatureProfiles).hairstyle).toContain(
    "High Curls",
  );
  expect(characterFeatureOptions(["hair-flowing"]).hairstyle).toEqual([
    "Flowing Hair",
    "Bald",
  ]);
  expect(missingCharacterFeatureFallback("hair-flowing")).toBe("hair-short");
  expect(characterFeatureOptions(["hair-windswept"]).hairstyle).toEqual([
    "Windswept Hair",
    "Bald",
  ]);
  expect(missingCharacterFeatureFallback("hair-windswept")).toBe("hair-short");
  expect(characterFeatureOptions(characterFeatureProfiles).facialHair).toContain(
    "Pointed Beard",
  );
  expect(characterFeatureOptions([])).toMatchObject({
    hairstyle: ["Bald"],
    facialHair: ["None"],
  });
});
