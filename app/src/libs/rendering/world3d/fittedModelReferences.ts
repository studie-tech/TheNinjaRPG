import fitted from "@/drizzle/data/characterModels/fitted.json";
import type { CharacterManifestReference } from "@/validators/characterManifest";
import { characterManifestReferenceValidator } from "@/validators/characterManifest";
import type { SpriteAppearance } from "@/validators/characterSprites";

const fittings = new Map(
  Object.entries(fitted).map(([id, entry]) => [
    id,
    {
      source: entry.source,
      manifest: characterManifestReferenceValidator.parse(entry.manifest),
    },
  ]),
);

/** Keep the entire outfit on one skeleton. A staff edit or an unfitted layer invalidates the whole fit. */
export const fittedModelReferences = (
  appearance: SpriteAppearance,
  reference: (id: string) => CharacterManifestReference | null | undefined,
) => {
  const slots = new Set<string>();
  const result = new Map<string, CharacterManifestReference>();
  for (const layer of appearance.layers) {
    const { profile, slot } = layer;
    if (!slot || slots.has(slot) || layer.mirror) return;
    const fit = fittings.get(profile);
    if (!fit || reference(profile)?.sha256 !== fit.source) return;
    switch (slot) {
      case "body":
        if (profile !== "body") return;
        break;
      case "head":
        if (profile !== (appearance.body === "male" ? "head-hard" : "head-soft"))
          return;
        break;
      case "hair":
        if (profile !== "hair-short" && profile !== "hair-ponytail") return;
        break;
      case "CHEST":
      case "shirt":
        if (profile !== "shirt") return;
        break;
      case "legs":
        if (profile !== "pants") return;
        break;
      case "FEET":
      case "feet":
        if (profile !== "sandals") return;
        break;
      case "LEGS":
        if (profile !== "loose-training-trousers" && profile !== "pants") return;
        break;
      default:
        return;
    }
    slots.add(slot);
    result.set(profile, fit.manifest);
  }
  if (
    ["body", "head", "hair", "shirt", "legs", "feet"].every((slot) => slots.has(slot))
  )
    return result;
};
