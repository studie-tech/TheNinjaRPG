import { ItemSlots } from "@/drizzle/constants";
import type { SpriteUser } from "@/libs/characterSprites/appearance";
import {
  resolveItemSprite,
  withSpriteEquipment,
} from "@/libs/characterSprites/appearance";
import { isCompatibleEquipSlot } from "@/libs/item";
import { resolveWorldActorAppearance } from "@/libs/rendering/world3d/actorAppearance";
import type { SpriteLayer } from "@/validators/characterSprites";

/**
 * NPC cosmetic slots dress an authored humanoid without granting inventory,
 * effects or loot. Omit the override when the client can use the portrait
 * mapping unchanged. Never guess a body for a creature or an unknown portrait.
 */
export const resolveNpcEquipment = (template: {
  isAi: boolean;
  avatar?: string | null;
  avatarLight?: string | null;
  cosmeticSlots?: SpriteUser["cosmeticSlots"];
}) => {
  if (!template.isAi || !template.cosmeticSlots?.length) return;
  const base = resolveWorldActorAppearance({
    isAi: true,
    avatar: template.avatar,
    avatarLight: template.avatarLight,
  });
  if (!base?.layers.some((layer) => layer.slot === "head")) return;
  const layers: SpriteLayer[] = [];
  for (const { slot, item, variant } of template.cosmeticSlots) {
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
