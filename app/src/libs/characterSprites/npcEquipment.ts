import { type ItemSlot, ItemSlots } from "@/drizzle/constants";
import type { SpriteUser } from "@/libs/characterSprites/appearance";
import {
  npcCosmeticLayer,
  resolveItemSprite,
  resolveSpriteEquipment,
  withSpriteEquipment,
} from "@/libs/characterSprites/appearance";
import { sharedNpcPortraits } from "@/libs/characterSprites/sharedNpcPortraits";
import { isCompatibleEquipSlot } from "@/libs/item";
import { resolveNpcOutfit } from "@/libs/rendering/world3d/actorAppearance";
import { canonicalJson } from "@/utils/canonicalJson";
import type { SpriteAppearance, SpriteLayer } from "@/validators/characterSprites";

/**
 * NPC cosmetic slots dress an authored humanoid without granting inventory,
 * effects or loot. Never guess a body for a creature or an unknown portrait.
 */
export const resolveNpcEquipment = (
  template: NpcTemplate,
  options?: { omitPortrait: boolean },
) => {
  if (!template.cosmeticSlots?.length && !template.items?.length) return;
  const source = resolveNpcBase(template);
  if (!source) return;
  const { base, outfit } = source;
  const layers = Object.values(
    resolveNpcInventory(template.items, outfit?.equipmentSlots),
  );
  for (const saved of template.cosmeticSlots ?? []) {
    const layer = resolveNpcCosmetic(base, saved);
    if (layer) layers.push(layer);
  }
  if (!layers.length) return;
  const appearance = withSpriteEquipment(base, layers);
  // Travel can reconstruct a public portrait, but shared portraits need the saved outfit.
  if (
    options?.omitPortrait &&
    outfit &&
    canonicalJson(appearance) === canonicalJson(base)
  )
    return;
  return appearance;
};

/** A stale override leaves the fitted inventory visible. */
export const resolveNpcCosmetic = (
  base: SpriteAppearance,
  { slot, item, variant }: NonNullable<SpriteUser["cosmeticSlots"]>[number],
) => {
  const position = ItemSlots.find((value) => value === slot);
  if (!item || !position || !isCompatibleEquipSlot(position, item.slot)) return;
  const original = npcEquipmentLayer(base, position);
  if (!original) return;
  const visual = resolveItemSprite(item, variant);
  if (visual.profile === "NONE") return;
  return npcCosmeticLayer(position, original, visual);
};

/** Only inventory fitted to the portrait contributes a visual. Other gear is mechanical. */
export const resolveNpcInventory = (
  items: SpriteUser["items"],
  slots?: ItemSlot[],
): Record<string, SpriteLayer> => {
  if (!items?.length || !slots?.length) return {};
  return resolveSpriteEquipment(
    items.filter(({ equipped, item }) =>
      slots.some(
        (slot) => slot === equipped && isCompatibleEquipSlot(slot, item?.slot),
      ),
    ),
  );
};

/** Capture a portrait-only grip at initiation so basic strikes and replays use the visible weapon. */
export const captureNpcOutfit = (
  template: NpcTemplate,
): SpriteAppearance | undefined => {
  const appearance = resolveNpcEquipment(template);
  if (appearance) return { ...appearance, npcOutfit: true };
  const base = resolveNpcBase(template)?.base;
  if (base?.layers.some((layer) => layer.slot === "HAND_1"))
    return { ...base, npcOutfit: true };
};

/** A clone inherits the authored identity only while both portrait files match. */
export const sharedNpcPortrait = (template: NpcTemplate) =>
  template.isAi
    ? sharedNpcPortraits.find(
        (entry) =>
          (entry.userId === template.userId ||
            entry.key === template.spriteWardrobe?.npcBase) &&
          template.avatar === entry.avatar &&
          template.avatarLight === entry.avatarLight,
      )
    : undefined;

/** Shared art requires both a known identity and its identifying chest item. */
export const resolveNpcBase = (template: NpcTemplate) => {
  if (!template.isAi) return;
  const outfit = resolveNpcOutfit(template);
  const shared = !outfit && sharedNpcPortrait(template);
  const base =
    outfit?.appearance ??
    (shared &&
    template.cosmeticSlots?.some(
      ({ slot, item, variant }) =>
        slot === "CHEST" &&
        item?.id === shared.itemId &&
        item.slot === "CHEST" &&
        resolveItemSprite(item, variant).profile === shared.profile,
    )
      ? shared.appearance
      : undefined);
  if (!base?.layers.some((layer) => layer.slot === "head")) return;
  return { base, outfit };
};

/** Legs and feet can be base garments. HEAD must never replace the face. */
export const npcEquipmentLayer = (base: SpriteAppearance, slot: ItemSlot) =>
  base.layers.find((layer) => layer.slot === slot) ??
  (slot === "LEGS" || slot === "FEET"
    ? base.layers.find((layer) => layer.slot === slot.toLowerCase())
    : undefined);

type NpcTemplate = {
  userId?: string;
  isAi: boolean;
  avatar?: string | null;
  avatarLight?: string | null;
  spriteWardrobe?: SpriteUser["spriteWardrobe"];
  items?: SpriteUser["items"];
  cosmeticSlots?: SpriteUser["cosmeticSlots"];
};
