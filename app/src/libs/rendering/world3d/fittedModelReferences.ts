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

// A saved equipment slot and the physical location on a character are independent.
// Two items can occupy distinct inventory slots but still compete for one necklace fit.
const fittedSlots: ReadonlyMap<string, readonly string[]> = new Map([
  ["body", ["body"]],
  ["hair", ["hair-short", "hair-ponytail"]],
  ["shirt", ["shirt"]],
  ["legs", ["pants"]],
  ["feet", ["sandals"]],
  ["glasses", ["glasses"]],
  ["piercing", ["piercing"]],
  ["HEAD", ["glasses", "mask", "necklace", "crown"]],
  ["CHEST", ["shirt", "necklace"]],
  ["LEGS", ["loose-training-trousers", "pants", "necklace"]],
  ["FEET", ["sandals"]],
  ["WAIST", ["sash"]],
  ["KEYSTONE", ["bracelet", "crown", "mask", "piercing", "ring"]],
  ["ITEM", ["beads", "necklace", "ring"]],
]);

// The plate sleeves and greaves share the tunic rig and require matching boots.
const plateOutfit = new Map([
  ["body", "body"],
  ["head", "head-hard"],
  ["hair", "hair-ponytail"],
  ["legs", "pants"],
  ["feet", "boots"],
  ["CHEST", "tunic-26461ceca3"],
  ["FACE", "mask"],
  ["BELT", "sash"],
  ["HEAD", "headband"],
]);

/** Keep the entire outfit on one skeleton. A staff edit or an unfitted layer invalidates the whole fit. */
export const fittedModelReferences = (
  appearance: SpriteAppearance,
  reference: (id: string) => CharacterManifestReference | null | undefined,
) => {
  const plated =
    appearance.body === "male" &&
    appearance.layers.length === plateOutfit.size &&
    appearance.layers.every(
      ({ slot, profile }) => slot && plateOutfit.get(slot) === profile,
    );
  const slots = new Set<string>();
  const accessories = new Set<string>();
  const result = new Map<string, CharacterManifestReference>();
  for (const layer of appearance.layers) {
    const { profile, slot } = layer;
    if (!slot || slots.has(slot) || layer.mirror) return;
    const fit = fittings.get(profile);
    if (!fit || reference(profile)?.sha256 !== fit.source) return;
    if (plated) {
      slots.add(slot);
      result.set(profile, fit.manifest);
      continue;
    }
    if (slot === "head") {
      if (profile !== (appearance.body === "male" ? "head-hard" : "head-soft")) return;
    } else {
      const group = /^ITEM_[1-6]$/.test(slot) ? "ITEM" : slot;
      if (!fittedSlots.get(group)?.includes(profile)) return;
    }
    if (!["body", "head", "hair", "shirt", "pants", "sandals"].includes(profile)) {
      const location = profile === "beads" ? "necklace" : profile;
      if (accessories.has(location)) return;
      accessories.add(location);
    }
    slots.add(slot);
    result.set(profile, fit.manifest);
  }
  if (plated) return result;
  if (
    ["body", "head", "hair", "shirt", "legs", "feet"].every((slot) => slots.has(slot))
  )
    return result;
};
