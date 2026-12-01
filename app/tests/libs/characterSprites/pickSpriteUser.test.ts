import { describe, expect, it } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import {
  pickSpriteUser,
  resolveSpriteAppearance,
} from "@/libs/characterSprites/appearance";

/** A profile snapshot wearing one chest item with a different chest cosmetic applied. */
const profile = {
  userId: "user-1",
  level: 30,
  gender: "Female",
  spriteWardrobe: null,
  attributes: [{ attribute: "Red hair" }],
  items: [
    {
      id: "owned-1",
      equipped: "CHEST",
      quantity: 1,
      item: {
        id: "flak-jacket",
        slot: "CHEST",
        characterProfile: "flak-jacket",
        characterColor: "green" as const,
      },
    },
  ],
  cosmeticSlots: [
    {
      slot: "CHEST",
      item: {
        slot: "CHEST",
        characterProfile: "noble-robe",
        characterColor: "purple" as const,
      },
      variant: null,
    },
  ],
};

const chest = (look: ReturnType<typeof resolveSpriteAppearance>) =>
  look.layers.find((layer) => layer.slot === "CHEST");

describe("pickSpriteUser", () => {
  it("keeps the applied cosmetic so a view shows it instead of the worn item", () => {
    expect(chest(resolveSpriteAppearance(pickSpriteUser(profile)))).toMatchObject({
      profile: "noble-robe",
      color: "purple",
    });
  });

  it("matches resolving the full profile snapshot", () => {
    expect(resolveSpriteAppearance(pickSpriteUser(profile))).toEqual(
      resolveSpriteAppearance(profile),
    );
  });

  it("falls back to the worn item without a cosmetic", () => {
    expect(
      chest(resolveSpriteAppearance(pickSpriteUser({ ...profile, cosmeticSlots: [] }))),
    ).toMatchObject({ profile: "flak-jacket", color: "green" });
  });

  // These views read the player's own snapshot; listing fields by hand dropped cosmetics.
  it.each([
    "src/screens/towerDefense/TowerDefenseScreen.tsx",
    "src/screens/chakraStorm/ChakraStormScreen.tsx",
    "src/layout/profileEdit/AttributeChange.tsx",
  ])("%s selects every sprite input", (file) => {
    const source = readFileSync(join(import.meta.dirname, "../../..", file), "utf8");
    expect(source).toContain("pickSpriteUser(");
    expect(source).not.toMatch(/items: (profile|u)\.items/);
  });
});
