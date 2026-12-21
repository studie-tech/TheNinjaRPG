import type { SpriteAppearance } from "@/validators/characterSprites";

/** Only a local viewer can inspect bare bodies or compare the catalogue. */
export const characterRig = (
  search = process.env.NODE_ENV === "development" && typeof window !== "undefined"
    ? window.location.search
    : "",
) => {
  if (!search) return "field";
  const rig = new URLSearchParams(search).get("rig");
  if (rig === "male" || rig === "female") return rig;
  return rig === "catalogue" ? null : "field";
};

/** Dedicated rigs can bypass wardrobe downloads, including the body and garment modules. */
export const hasFittedBody = (appearance: SpriteAppearance) =>
  appearance.layers.some(
    (layer) =>
      layer.slot === "body" &&
      (layer.profile === "body" || layer.profile === "shadow-body"),
  );
