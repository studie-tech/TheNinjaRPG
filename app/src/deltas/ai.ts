import type { RouterInputs, RouterOutputs } from "@/app/_trpc/client";
import type { ItemSlot } from "@/drizzle/constants";
import type { AiProfile } from "@/drizzle/schema";
import {
  npcCosmeticLayer,
  type resolveItemSprite,
  withSpriteEquipment,
} from "@/libs/characterSprites/appearance";
import type { SpriteLayer } from "@/validators/characterSprites";

/** Replace the confirmed rules on their owning profile, preserving its loadout and owner. */
export const getSavedAiProfile = (
  current: AiProfile,
  saved: Pick<AiProfile, "id" | "rules" | "includeDefaultRules">,
) => (current.id === saved.id ? { ...current, ...saved } : undefined);

/** Point the player's profile at the AI rules their active jutsu loadout now fights with. */
export const getToggleAiProfileUserUpdate = (
  jutsuLoadout: string,
  aiProfileId: string | null,
) => ({
  userPatch: { jutsuLoadout, aiProfileId },
});

/**
 * Mark the toggled jutsu loadout as fighting with its own rules (a rules row id) or the Default
 * ones (null); a loadout keeps its own rules row while it uses the Default rules.
 */
export const getToggledAiLoadouts = <
  T extends { id: string; customAi: boolean; aiProfile: { id: string } | null },
>(
  loadouts: T[],
  toggled: { jutsuLoadout: string; aiProfileId: string | null },
): T[] =>
  loadouts.map((loadout) =>
    loadout.id === toggled.jutsuLoadout
      ? {
          ...loadout,
          customAi: toggled.aiProfileId !== null,
          aiProfile: toggled.aiProfileId
            ? { id: toggled.aiProfileId }
            : loadout.aiProfile,
        }
      : loadout,
  );

/** Report just the confirmed equipment selection and its fitted visual layer. */
export const getAiWardrobeUpdate = (
  slot: ItemSlot,
  original: SpriteLayer,
  choice?: {
    itemId: string;
    variantId: string | null;
    visual: ReturnType<typeof resolveItemSprite>;
  },
) => ({
  slot,
  saved: choice ? { itemId: choice.itemId, variantId: choice.variantId } : null,
  layer: npcCosmeticLayer(slot, original, choice?.visual),
});

/** Patch only the edited slot when the cached outfit still matches the editor's draft. */
export const applyAiWardrobeUpdate = (
  current: RouterOutputs["ai"]["getWardrobe"],
  input: RouterInputs["ai"]["saveWardrobe"],
  update: ReturnType<typeof getAiWardrobeUpdate>,
) => {
  const target = current?.slots.find((entry) => entry.slot === input.slot);
  if (
    current?.id !== input.id ||
    !target ||
    target.saved?.itemId !== input.expected?.itemId ||
    target.saved?.variantId !== input.expected?.variantId ||
    update.slot !== target.slot ||
    update.layer.slot !== target.layer.slot
  )
    return;
  return {
    ...current,
    appearance: withSpriteEquipment(current.appearance, [update.layer]),
    slots: current.slots.map((entry) =>
      entry === target ? { ...entry, saved: update.saved } : entry,
    ),
  };
};
