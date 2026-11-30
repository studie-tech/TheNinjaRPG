import { z } from "zod";
import {
  AttackMethods,
  AttackTargets,
  BattleUsageTypes,
  GeneralTypes,
  ItemRarities,
  ItemSlots,
  ItemSlotTypes,
  ItemTypes,
  MAX_ITEM_SHOP_PURCHASE_QUANTITY,
  MAX_ITEM_VARIANTS,
  VARIANT_COST_TYPES,
  type VariantCostType,
} from "@/drizzle/constants";
import { characterItemFields } from "@/validators/characterSprites";
import { furnitureVariantDataSchema } from "@/validators/itemFurniture";

/** A new item of one type; `kessenPack` makes the consumable a Kessen card pack. */
export const itemCreateSchema = z
  .object({ type: z.enum(ItemTypes), kessenPack: z.boolean().optional() })
  .refine((input) => !input.kessenPack || input.type === "CONSUMABLE", {
    message: "A Kessen card pack is a consumable",
  });

export const itemBuySchema = z.object({
  itemId: z.string(),
  stack: z.number().int().min(1).max(MAX_ITEM_SHOP_PURCHASE_QUANTITY),
  villageId: z.string().nullish(),
});

export const itemFilteringSchema = z.object({
  limit: z.number().min(1).max(500),
  name: z.string().optional(),
  itemType: z.enum(ItemTypes).optional(),
  itemRarity: z.enum(ItemRarities).optional(),
  effect: z.array(z.string()).optional(),
  stat: z.enum(GeneralTypes).optional(),
  minCost: z.number().prefault(0),
  minRepsCost: z.number().prefault(0),
  minSeichiSilverCost: z.number().prefault(0),
  maxSeichiSilverCost: z.number().optional(),
  onlyInShop: z.boolean().optional(),
  /** Kessen goods (cards and packs) are listed only by the Card Master stall. */
  kessenGoods: z.enum(["only", "exclude"]).optional(),
  /** Drop rows whose store listing date has passed. Shop catalogs page on this. */
  excludeExpiredFromStore: z.boolean().optional(),
  eventItems: z.boolean().optional(),
  /** Catalog slot, equipped position, or item type. See `readItemListFilterSlot`. */
  slot: z
    .union([z.enum(ItemSlotTypes), z.enum(ItemSlots), z.enum(ItemTypes)])
    .optional(),
  target: z.enum(AttackTargets).optional(),
  method: z.enum(AttackMethods).optional(),
  hidden: z.boolean().optional(),
  canBeCrafted: z.boolean().optional(),
  canBeImbued: z.boolean().optional(),
  canBeHunted: z.boolean().optional(),
  canBeGathered: z.boolean().optional(),
  canBeTraded: z.boolean().optional(),
  maxLevel: z.number().optional(),
  battleUsageType: z.enum(BattleUsageTypes).optional(),
  actionCostPerc: z.number().optional(),
});

export type ItemFilteringSchema = z.infer<typeof itemFilteringSchema>;

export const ItemVariantValidator = z.object({
  ...characterItemFields.shape,
  id: z.string().optional(),
  name: z.string().trim().min(1, "Name required"),
  image: z.string().min(1, "Image required"),
  requiredItemId: z.string().trim().min(1).nullable().prefault(null),
  costType: z.enum(VARIANT_COST_TYPES),
  cost: z.coerce.number().int().min(0),
  order: z.coerce.number().int().min(1).max(MAX_ITEM_VARIANTS),
  // .optional() (string | undefined) is correct here: the form treats absent fields as
  // undefined, not null. The tRPC output schema uses .nullish() because MySQL returns SQL NULL.
  description: z.string().optional(),
  battleDescription: z.string().optional(),
  furnitureData: furnitureVariantDataSchema.nullable().prefault(null),
});
export type ZodItemVariantType = z.infer<typeof ItemVariantValidator>;

const COST_TYPE_LABELS: Record<VariantCostType, string> = {
  MONEY: "Ryo",
  REPUTATION: "Reputation",
  SEICHI_SILVER: "Seichi Silver",
  VILLAGE_PRESTIGE: "Village Prestige",
  VARIANT_TOKEN: "Variant Token",
};

/** Returns the human-readable label for a variant cost type. */
export const displayCostType = (type: VariantCostType): string =>
  COST_TYPE_LABELS[type];
