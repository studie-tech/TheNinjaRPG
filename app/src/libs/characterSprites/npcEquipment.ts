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
  // Several templates can share one portrait. Only apply a shared base when
  // the saved template and the distinguishing garment still match.
  const shared =
    !outfit && template.userId ? sharedPortraits.get(template.userId) : undefined;
  const base =
    outfit?.appearance ??
    (shared &&
    template.avatar === shared.avatar &&
    template.avatarLight === shared.avatarLight &&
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

const zombieVillager: SpriteAppearance = {
  version: 1,
  body: "male",
  layers: [
    { slot: "body", profile: "shadow-body", color: "shadow" },
    { slot: "head", profile: "skeletal-visage", color: "gray", eyes: "black" },
    {
      slot: "legs",
      profile: "trousers-bb15e97355",
      color: "black",
      materialColors: {
        trim: "brown",
        cloth: "black",
        metal: "black",
        leather: "brown",
        secondary: "black",
      },
    },
    { slot: "feet", profile: "open-toe-training-sandals", color: "black" },
    {
      slot: "CHEST",
      profile: "ragged-wrap-tunic",
      color: "purple",
      materialColors: {
        trim: "gray",
        cloth: "purple",
        leather: "brown",
        secondary: "black",
      },
    },
    { slot: "NECK", profile: "neck-wrap", color: "purple" },
    {
      slot: "ARMS",
      profile: "cloth-wrist-wraps",
      color: "gray",
      materialColors: { cloth: "gray", trim: "black" },
    },
    {
      slot: "WAIST",
      profile: "ragged-guard-sash",
      color: "purple",
      materialColors: {
        cloth: "purple",
        trim: "black",
        leather: "brown",
        secondary: "gray",
      },
    },
  ],
};

const sharedPortraits = new Map([
  [
    "6_c1fpF8YXIjoaLX0mIRT",
    {
      avatar: IMG_AVATAR_DEFAULT,
      avatarLight: IMG_AVATAR_DEFAULT,
      itemId: "foundry-work-apron",
      profile: "leather-work-apron",
      appearance: shipwright,
    },
  ],
  [
    "nqL-uL-Z_7I0iuowlpBDx",
    {
      avatar: "https://ui0arpl8sm.ufs.sh/f/content-AbxRv9TmvsTq-cAw2S86G.webp",
      avatarLight: "https://ui0arpl8sm.ufs.sh/f/thumbnail-7UNXyc4Fbhrk6jVM6G_ge.png",
      itemId: "outfit-frayed-tunic",
      profile: "ragged-wrap-tunic",
      appearance: zombieVillager,
    },
  ],
]);
