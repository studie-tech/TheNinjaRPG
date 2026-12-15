import { IMG_AVATAR_DEFAULT, ItemSlots } from "@/drizzle/constants";
import type { SpriteUser } from "@/libs/characterSprites/appearance";
import {
  resolveItemSprite,
  resolveSpriteEquipment,
  withSpriteEquipment,
} from "@/libs/characterSprites/appearance";
import { isCompatibleEquipSlot } from "@/libs/item";
import { resolveNpcOutfit } from "@/libs/rendering/world3d/actorAppearance";
import type { SpriteAppearance, SpriteLayer } from "@/validators/characterSprites";

/**
 * NPC cosmetic slots dress an authored humanoid without granting inventory,
 * effects or loot. Omit the override when the client can use the portrait
 * mapping unchanged. Never guess a body for a creature or an unknown portrait.
 */
export const resolveNpcEquipment = (template: {
  userId?: string;
  isAi: boolean;
  avatar?: string | null;
  avatarLight?: string | null;
  items?: SpriteUser["items"];
  cosmeticSlots?: SpriteUser["cosmeticSlots"];
}) => {
  if (!template.isAi || (!template.cosmeticSlots?.length && !template.items?.length))
    return;
  const outfit = resolveNpcOutfit(template);
  // Shared account artwork must never select a model on the client. Only the
  // equipped quest template supplies the shipwright's base during preload.
  const base =
    outfit?.appearance ??
    (template.userId === "6_c1fpF8YXIjoaLX0mIRT" &&
    template.avatar === IMG_AVATAR_DEFAULT &&
    template.avatarLight === IMG_AVATAR_DEFAULT &&
    template.cosmeticSlots?.some(
      ({ slot, item, variant }) =>
        slot === "CHEST" &&
        item?.id === "foundry-work-apron" &&
        item.slot === "CHEST" &&
        resolveItemSprite(item, variant).profile === "leather-work-apron",
    )
      ? shipwright
      : undefined);
  if (!base?.layers.some((layer) => layer.slot === "head")) return;
  // Combat gear may be mechanical only. Only slots fitted to this portrait follow
  // inventory, and saved cosmetics take priority even when a slot is unoccupied.
  const worn = outfit?.equipmentSlots?.length
    ? template.items?.filter(
        ({ equipped, item }) =>
          outfit.equipmentSlots?.some(
            (slot) => slot === equipped && isCompatibleEquipSlot(slot, item?.slot),
          ) && !template.cosmeticSlots?.some((entry) => entry.slot === equipped),
      )
    : undefined;
  const layers: SpriteLayer[] = worn?.length
    ? Object.values(resolveSpriteEquipment(worn))
    : [];
  for (const { slot, item, variant } of template.cosmeticSlots ?? []) {
    const position = ItemSlots.find((value) => value === slot);
    if (!item || !position || !isCompatibleEquipSlot(position, item.slot)) continue;
    // Legs and feet can be base garments. Preserve their layer keys and never
    // case-fold HEAD, which would replace the face with a hat.
    const original =
      base.layers.find((layer) => layer.slot === position) ??
      (position === "LEGS" || position === "FEET"
        ? base.layers.find((layer) => layer.slot === position.toLowerCase())
        : undefined);
    if (!original) continue;
    const visual = resolveItemSprite(item, variant);
    if (visual.profile === "NONE") continue;
    layers.push({
      slot: original.slot,
      profile: visual.profile,
      color: visual.color,
      ...(visual.materialColors ? { materialColors: visual.materialColors } : {}),
      ...(original.mirror ? { mirror: true } : {}),
    });
  }
  return layers.length ? withSpriteEquipment(base, layers) : undefined;
};

const shipwright: SpriteAppearance = {
  version: 1,
  body: "male",
  layers: [
    { slot: "body", profile: "body", color: "light" },
    { slot: "head", profile: "head-hard", color: "light", eyes: "blue" },
    { slot: "hair", profile: "hair-short", color: "gray" },
    { slot: "beard", profile: "beard-full", color: "gray" },
    { slot: "legs", profile: "pants", color: "black" },
    { slot: "feet", profile: "boots", color: "black" },
    { slot: "CHEST", profile: "shirt", color: "black" },
    {
      slot: "SHOULDERS",
      profile: "field-shoulder-guards",
      color: "silver",
      materialColors: {
        metal: "silver",
        cloth: "black",
        trim: "brown",
        leather: "brown",
      },
    },
    {
      slot: "ARMS",
      profile: "armarmour",
      color: "silver",
      materialColors: {
        metal: "silver",
        cloth: "black",
        trim: "brown",
        leather: "brown",
      },
    },
    {
      slot: "HAND",
      profile: "gloves",
      color: "black",
      materialColors: { leather: "black", metal: "silver", cloth: "black" },
    },
  ],
};
