import type { SpriteAppearance } from "@/validators/characterSprites";

/** Uniform recipes omit personal traits and equipment so masked identities remain anonymous. */
export const anonymousSpriteAppearance = (anbu = false): SpriteAppearance => ({
  version: 1,
  body: "male",
  layers: [
    { profile: "body", color: "light" },
    { profile: "head-hard", color: "light", eyes: "black" },
    { profile: "pants", color: "black" },
    { profile: "shirt", color: "black" },
    { profile: "sandals", color: "black" },
    { profile: "hood", color: "black" },
    ...(anbu ? [{ profile: "mask", color: "white" }] : []),
  ],
});
