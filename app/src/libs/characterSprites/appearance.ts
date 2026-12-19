import type { ItemSlot } from "@/drizzle/constants";
import { isCompatibleEquipSlot } from "@/libs/item";
import type { CharacterConfig } from "@/validators/characterAsset";
import type {
  CharacterColor,
  CharacterMaterialColors,
  SpriteAppearance,
  SpriteLayer,
} from "@/validators/characterSprites";
import {
  faceShapeProfiles,
  facialHairStyleProfiles,
  getCharacterAttributes,
  hairStyleProfiles,
} from "@/validators/register";
import {
  defaultSpriteWardrobe,
  type SpriteWardrobe,
} from "@/validators/spriteWardrobe";

export { anonymousSpriteAppearance } from "@/libs/characterSprites/anonymous";

/** Preview a design in its visual role, matching base skin while preserving unrelated outfit layers. */
export const previewSpriteDesign = (
  base: SpriteAppearance,
  id: string,
  config: Pick<CharacterConfig, "category" | "replacementSlots">,
  color: string,
  eyes: string,
  solo: boolean,
): SpriteAppearance => {
  const layer: SpriteLayer = {
    profile: id,
    color,
    eyes,
    slot: "preview",
  };
  if (solo) return { ...base, layers: [layer] };
  const baseRole = ["body", "head", "hair", "beard"].includes(config.category)
    ? config.category
    : null;
  return {
    ...base,
    layers: [
      ...base.layers
        .filter(
          (entry) =>
            entry.profile !== id &&
            (!baseRole || entry.slot !== baseRole) &&
            (!entry.slot ||
              !config.replacementSlots.includes(
                entry.slot as (typeof config.replacementSlots)[number],
              )),
        )
        .map((entry) =>
          (config.category === "body" || config.category === "head") &&
          (entry.slot === "body" || entry.slot === "head")
            ? { ...entry, color }
            : entry,
        ),
      layer,
    ],
  };
};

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
  return null;
};

/** Saved variant fields inherit the item independently; names and IDs never select artwork. */
export const resolveItemSprite = (item: SpriteItem, variant?: SpriteVariant | null) => {
  const profile =
    variant?.characterProfile && variant.characterProfile !== "AUTO"
      ? variant.characterProfile
      : item.characterProfile && item.characterProfile !== "AUTO"
        ? item.characterProfile
        : "NONE";
  const materials = {
    ...item.characterMaterialColors,
    ...Object.fromEntries(
      Object.entries(variant?.characterMaterialColors ?? {}).filter(
        ([, color]) => color != null,
      ),
    ),
  };
  const materialColors = Object.fromEntries(
    Object.entries(materials).filter(([, color]) => color != null),
  );
  return {
    profile,
    color: variant?.characterColor ?? item.characterColor ?? "gray",
    ...(Object.keys(materialColors).length ? { materialColors } : {}),
  };
};

/**
 * Compose visual selections from a query snapshot or unsaved creation choices.
 * Server callers supply authoritative inputs and replace masked identities before publishing.
 */
export const resolveSpriteAppearance = (user: SpriteUser): SpriteAppearance => {
  const choices = getCharacterAttributes(
    (user.attributes ?? []).map((value) =>
      typeof value === "string" ? value : value.attribute,
    ),
  );
  const attributes = new Set(choices.traits.map((value) => value.toLowerCase()));
  const body = user.gender === "Female" ? "female" : "male";
  const layers = new Map<string, SpriteLayer>();
  const put = (slot: string, profile: string, value: string, eyes?: string) =>
    layers.set(slot, {
      slot,
      profile,
      color: value,
      ...(eyes ? { eyes } : {}),
    });
  const skin =
    (
      {
        light: "light",
        dark: "black",
        olive: "olive",
        alibino: "ivory",
        albino: "ivory",
      } as Record<string, string>
    )[choices.Skin.toLowerCase()] ?? "light";
  const hair = choices.Hair.toLowerCase().replace("blonde", "yellow");
  put("body", "body", skin);
  const wardrobe = user.spriteWardrobe ?? defaultSpriteWardrobe;
  put("shirt", "shirt", wardrobe.clothing.top);
  put("legs", "pants", wardrobe.clothing.trousers);
  put("feet", "sandals", wardrobe.clothing.footwear);
  put(
    "head",
    Object.entries(faceShapeProfiles).find(([trait]) =>
      attributes.has(trait.toLowerCase()),
    )?.[1] ?? defaultCharacterHead(body),
    skin,
    choices.Eyes.toLowerCase().replace("amber", "yellow"),
  );
  // Existing accounts can contain contradictory traits. A stable priority makes them reproducible.
  if (!attributes.has("bald"))
    put(
      "hair",
      Object.entries(hairStyleProfiles).find(([trait]) =>
        attributes.has(trait.toLowerCase()),
      )?.[1] ?? "hair-short",
      hair,
    );
  const beard = Object.entries(facialHairStyleProfiles).find(([trait]) =>
    attributes.has(trait.toLowerCase()),
  )?.[1];
  if (beard) put("beard", beard, hair);
  for (const [attribute, profile] of [
    ["tattoo", "tattoo"],
    ["scar", "scar"],
  ])
    if (attributes.has(attribute!))
      put(profile!, profile!, profile === "piercing" ? "silver" : "black");
  if (wardrobe.accessories.eyeWrap) put("bandana", "bandana", "black");
  if (wardrobe.accessories.glasses) put("glasses", "glasses", "black");
  if (wardrobe.accessories.piercing) put("piercing", "piercing", "silver");
  return withSpriteEquipment(
    { version: 1, body, layers: [...layers.values()] },
    Object.values(resolveSpriteEquipment(user.items, user.cosmeticSlots)),
  );
};

/**
 * Resolve worn visuals by item-instance ID, preserving two equipped copies of one item.
 * Accept either a selected variant join or the full variant list; battle initiation captures this lookup.
 */
export const resolveSpriteEquipment = (
  items: SpriteUser["items"],
  cosmetics?: SpriteUser["cosmeticSlots"],
) => {
  const result: Record<string, SpriteLayer> = {};
  const equipped = (items ?? [])
    .filter(
      (entry) =>
        entry.equipped &&
        entry.equipped !== "NONE" &&
        (entry.quantity ?? 1) > 0 &&
        !entry.isInAuction &&
        !entry.storedAtHome &&
        (!entry.craftingFinishedAt ||
          new Date(entry.craftingFinishedAt).getTime() <= Date.now()),
    )
    .sort(compareSpriteItems);
  for (const owned of equipped) {
    if (!owned.item || !owned.equipped) continue;
    const variant =
      owned.activeVariant ??
      owned.item.variants?.find((v) => v.id === owned.activeVariantId);
    const cosmetic = cosmetics?.find(
      (entry) =>
        entry.slot === owned.equipped &&
        entry.item &&
        isCompatibleEquipSlot(entry.slot as ItemSlot, entry.item.slot),
    );
    const visual = cosmetic?.item
      ? resolveItemSprite(cosmetic.item, cosmetic.variant)
      : resolveItemSprite(owned.item, variant);
    if (visual.profile === "NONE") continue;
    // Recipes retain physical equipment slots; the saved design controls clothing replacement at render time.
    const slot = owned.equipped;
    result[owned.id ?? owned.item.id ?? owned.equipped] = {
      slot,
      profile: visual.profile,
      color: visual.color,
      ...(visual.materialColors ? { materialColors: visual.materialColors } : {}),
      ...(owned.equipped === "HAND_2" ? { mirror: true } : {}),
    };
  }
  return result;
};

/** Select the complete appearance inputs while preserving profile field types. */
export const pickSpriteUser = <T extends SpriteUser>(
  user: T,
): Pick<T, "gender" | "spriteWardrobe" | "cosmeticSlots" | "attributes" | "items"> => ({
  gender: user.gender,
  spriteWardrobe: user.spriteWardrobe,
  cosmeticSlots: user.cosmeticSlots,
  attributes: user.attributes,
  items: user.items,
});

/** Compose equipment slots without mutating the captured base used after gear is removed. */
export const withSpriteEquipment = (
  base: SpriteAppearance,
  equipment: SpriteLayer[],
): SpriteAppearance => {
  const layers = new Map(
    base.layers.map((layer) => [layer.slot ?? layer.profile, layer]),
  );
  for (const layer of equipment) layers.set(layer.slot ?? layer.profile, layer);
  return { ...base, layers: [...layers.values()] };
};

type SpriteItemOrder = { equipped?: string; itemId?: string; item?: { id?: string } };
const compareSpriteItems = (a: SpriteItemOrder, b: SpriteItemOrder) =>
  (a.equipped ?? "").localeCompare(b.equipped ?? "") ||
  (a.itemId ?? a.item?.id ?? "").localeCompare(b.itemId ?? b.item?.id ?? "");

/**
 * Rebuild from the preloaded visuals in the same slot order as resolveSpriteEquipment.
 * Inventory order and persisted object key order can both change between turns.
 * Layer order is part of the replay delta and the 3D actor's model identity.
 */
export const withCapturedSpriteEquipment = (
  base: SpriteAppearance,
  items: readonly { id: string; itemId: string; equipped: string; quantity: number }[],
  equipment: Readonly<Record<string, SpriteLayer>>,
) => {
  const active = items.filter(
    ({ id, equipped, quantity }) =>
      equipped !== "NONE" && quantity > 0 && equipment[id]?.slot === equipped,
  );
  active.sort(compareSpriteItems);
  return withSpriteEquipment(
    base,
    active.flatMap(({ id }) => equipment[id] ?? []),
  );
};

/** Visual fields shared by selected-variant joins and full catalogue entries. */
export type SpriteVariant = {
  image?: string | null;
  id?: string;
  name?: string;
  characterProfile?: string | null;
  characterColor?: CharacterColor | null;
  characterMaterialColors?: CharacterMaterialColors | null;
};
/** Minimal content inputs accepted from both lean and full inventory queries. */
export type SpriteItem = SpriteVariant & {
  slot?: string;
  itemType?: string;
  weaponType?: string;
  variants?: SpriteVariant[];
};
/** Resolver inputs shared by creation drafts and private server snapshots; never a public DTO. */
export type SpriteUser = {
  cosmeticSlots?: {
    slot: string;
    item?: SpriteItem | null;
    variant?: SpriteVariant | null;
  }[];
  gender?: string;
  spriteWardrobe?: SpriteWardrobe | null;
  attributes?: (string | { attribute: string })[];
  items?: {
    id?: string;
    equipped?: string;
    quantity?: number;
    craftingFinishedAt?: Date | string | null;
    isInAuction?: boolean;
    storedAtHome?: boolean;
    activeVariantId?: string | null;
    activeVariant?: SpriteVariant | null;
    item?: SpriteItem;
  }[];
};

/** The base face paired with each body before a face trait is selected. */
export const defaultCharacterHead = (body: SpriteAppearance["body"]) =>
  body === "female" ? "head-soft" : "head-hard";
