import fitted from "@/drizzle/data/characterModels/fitted.json";
import type { CharacterConfig } from "@/validators/characterAsset";

// These fitted handles and stowed variants retain the canonical hand axes.
// Other custom hand meshes are already in the fitted frame.
const retainedHandSockets = new Set([
  "serpent-broadsword",
  "patrol-leaf-spear",
  "sword",
  "katana",
  "whip",
  "sickle",
]);
/** Choose the hand socket convention for a published equipment profile. */
export const usesCanonicalHands = (profile: string) => {
  const fit = fitted[profile as keyof typeof fitted];
  return (
    Object.hasOwn(fitted, profile) &&
    (fit.source === fit.manifest.sha256 || retainedHandSockets.has(profile))
  );
};

// These published accessories use hand sockets on both bodies and have no
// skinned panels or replacement masks. Slot aliases keep the same attachment.
export const rigidSlots = new Map<string, readonly string[]>([["katana", ["HAND_1"]]]);
for (const [id, entry] of Object.entries(fitted)) {
  if ("starterSlots" in entry && usesCanonicalHands(id))
    rigidSlots.set(id, entry.starterSlots);
}

/**
 * These garments are skinned to both arms. The inventory mirror flag describes the
 * second slot and does not change the fitted geometry.
 */
export const armGarment = (profile: string) =>
  profile === "armarmour" || profile === "gloves";

/** A standalone hand item can occupy either hand on both bodies, outside a complete costume. */
export const fitsItemHand = (profile: string) =>
  armGarment(profile) || !!rigidSlots.get(profile)?.includes("HAND_1");

/** Validate new staff assignments while permitting an existing hidden design to remain assigned. */
export const characterSelectionError = (
  profile: string | null | undefined,
  previous: string | null | undefined,
  asset:
    | {
        id: string;
        type: string;
        hidden: boolean;
        characterConfig: CharacterConfig | null;
        characterManifest?: { category: CharacterConfig["category"] } | null;
      }
    | null
    | undefined,
  slot?: string,
) => {
  if (!profile || profile === "AUTO" || profile === "NONE") return null;
  // MySQL lookup is case-insensitive, but the renderer indexes exact design IDs.
  if (
    !asset ||
    asset.id !== profile ||
    asset.type !== "CHARACTER" ||
    !["equipment", "headgear", "accessory"].includes(
      asset.characterConfig?.category ?? asset.characterManifest?.category ?? "",
    )
  )
    return "Choose an existing character equipment design.";
  if (asset.hidden && profile !== previous) return "Choose a visible character design.";
  if (profile !== previous && slot === "HAND" && !fitsItemHand(profile))
    return "Choose a design that fits either hand independently of an outfit.";
  return null;
};
