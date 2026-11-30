import { expect, it } from "bun:test";
import { gameAssetCreationValidator, gameAssetValidator } from "@/validators/asset";

const asset = {
  name: "Character shirt",
  image: "https://example.com/shirt.png",
  frames: 1,
  speed: 100,
  type: "CHARACTER" as const,
  licenseDetails: "",
  url: "",
  onInitialBattleField: false,
};

it("accepts character designs without credit metadata while retaining other media requirements", () => {
  expect(gameAssetValidator.safeParse(asset).success).toBe(true);
  expect(gameAssetValidator.safeParse({ ...asset, type: "STATIC" }).success).toBe(
    false,
  );
  expect(
    gameAssetValidator.safeParse({ ...asset, type: "STATIC", licenseDetails: "TNR" })
      .success,
  ).toBe(false);
  expect(
    gameAssetValidator.safeParse({
      ...asset,
      type: "STATIC",
      licenseDetails: "TNR",
      url: undefined,
    }).success,
  ).toBe(true);
  expect(gameAssetValidator.safeParse({ ...asset, url: "malformed" }).success).toBe(
    false,
  );
});

it("validates new asset identity independently of its type-specific media settings", () => {
  expect(
    gameAssetCreationValidator.parse({
      name: "Shirt",
      type: "CHARACTER",
      folder: "Characters",
    }),
  ).toEqual({ name: "Shirt", type: "CHARACTER", folder: "Characters" });
  expect(
    gameAssetCreationValidator.safeParse({
      name: "Shirt",
      type: "CHARACTER",
      folder: "invalid folder",
    }).success,
  ).toBe(false);
});
