import { describe, expect, it } from "bun:test";
import {
  getAttributeGroup,
  getCharacterAttributes,
  registrationSchema,
} from "@/validators/register";

const registration = {
  username: "NewNinja",
  gender: "Other",
  hair_color: "Black",
  eye_color: "Brown",
  skin_color: "Light",
  face: "Soft features",
  hairstyle: "Short Hair",
  facialHair: "None",
  scar: false,
  tattoo: false,
  starterClothing: { top: "blue", trousers: "black", footwear: "brown" },
  read_tos: true,
  read_privacy: true,
  read_earlyaccess: true,
  bloodlineId: "starter",
} as const;

describe("character attribute choices", () => {
  it("separates saved colors from effective traits and resolves legacy conflicts", () => {
    expect(
      getCharacterAttributes([
        "Gray hair",
        "Brown eyes",
        "Dark skin",
        "Long Hair",
        "Bald",
        "Hard features",
      ]),
    ).toEqual({
      traits: ["Bald", "Hard features"],
      Hair: "Gray",
      Eyes: "Brown",
      Skin: "Dark",
    });
    expect(
      getCharacterAttributes([
        "soft features",
        "sharp features",
        "stubble",
        "full beard",
        "long beard",
      ]).traits,
    ).toEqual(["Sharp features", "Long Beard"]);
  });

  it("keeps styles out of color categories and supports saved legacy palettes", () => {
    expect(
      getCharacterAttributes([
        "Long Hair",
        "SHORT HAIR",
        "green eyes",
        "yellow HAIR",
        "Albino skin",
      ]),
    ).toEqual({ traits: ["Long Hair"], Hair: "Yellow", Eyes: "Green", Skin: "Albino" });
    expect(getAttributeGroup("Alibino skin")).toContain("Albino Skin");
    expect(getAttributeGroup("BLUE hair")).toContain("Gray Hair");
    expect(getAttributeGroup("Blue Hair")).not.toContain("Long Hair");
    expect(getCharacterAttributes([])).toEqual({
      traits: [],
      Hair: "Black",
      Eyes: "Blue",
      Skin: "Light",
    });
  });

  it("uses the same deterministic palette for duplicates regardless of row order", () => {
    const choices = [
      "Red Hair",
      "Black hair",
      "Brown Eyes",
      "Blue eyes",
      "Light Skin",
      "Dark skin",
    ];
    expect(getCharacterAttributes(choices)).toEqual(
      getCharacterAttributes([...choices].reverse()),
    );
    expect(getCharacterAttributes(choices)).toMatchObject({
      Hair: "Black",
      Eyes: "Blue",
      Skin: "Dark",
    });
  });

  it("requires named features, allows independent natural marks and rejects wearable traits", () => {
    expect(registrationSchema.safeParse(registration).success).toBe(true);
    expect(registrationSchema.safeParse({ ...registration, face: "Hat" }).success).toBe(
      false,
    );
    expect(
      registrationSchema.safeParse({ ...registration, hairstyle: "Glasses" }).success,
    ).toBe(false);
    expect(
      registrationSchema.safeParse({ ...registration, attribute_1: "Hat" }).success,
    ).toBe(false);
    expect(
      registrationSchema.safeParse({
        ...registration,
        facialHair: "Full Beard",
        scar: true,
        tattoo: true,
      }).success,
    ).toBe(true);
    expect(
      registrationSchema.safeParse({ ...registration, eye_color: "Blonde" }).success,
    ).toBe(false);
    expect(
      registrationSchema.safeParse({ ...registration, eye_color: "Green" }).success,
    ).toBe(true);
    expect(getCharacterAttributes(["Blonde eyes"]).Eyes).toBe("Amber");
    expect(getAttributeGroup("Amber eyes")).toContain("Blonde Eyes");
  });
});
