import type { SpriteAppearance } from "@/validators/characterSprites";

/** Dedicated rigs can bypass wardrobe downloads, including the body and garment modules. */
export const hasFittedBody = (appearance: SpriteAppearance) =>
  appearance.layers.some(
    (layer) =>
      layer.slot === "body" &&
      (layer.profile === "body" || layer.profile === "shadow-body"),
  );

/** Costumes may supply trousers. Floor contacts require a fitted shoe. */
export const hasCombatBase = (appearance: SpriteAppearance, stowed = false) =>
  hasFittedBody(appearance) &&
  appearance.layers.some(
    ({ profile }) =>
      profile === "shirt" ||
      profile === "kitsune-armor" ||
      profile === "plate" ||
      (stowed &&
        appearance.body === "male" &&
        (profile === "leather" || profile === "tunic-aad010a02b")),
  ) &&
  appearance.layers.some(
    ({ profile }) =>
      profile === "sandals" || profile === "boots" || profile === "footarmour",
  );
