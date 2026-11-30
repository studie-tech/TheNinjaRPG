import { describe, expect, it } from "bun:test";
import type { z } from "zod";
import { registerRouter } from "@/server/api/routers/register";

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
};
const input = registerRouter.createCharacter._def.inputs[0] as z.ZodType;

describe("registration input compatibility", () => {
  it.each([undefined, "reddit"])(
    "accepts a registration form with campaign hint %s",
    (utm_source) => {
      expect(input.parse({ ...registration, utm_source })).toMatchObject(registration);
    },
  );

  it("rejects an independent body override in a registration request", () => {
    expect(() =>
      input.parse({ ...registration, gender: "Female", spriteBodyStyle: "male" }),
    ).toThrow();
  });

  it("keeps unrelated keys and incompatible character traits invalid", () => {
    expect(() => input.parse({ ...registration, isAi: true })).toThrow();
    expect(() =>
      input.parse({
        ...registration,
        utm_source: "reddit",
        hairstyle: "Hard features",
      }),
    ).toThrow();
  });
});
