import { z } from "zod";

/** Confirmed stack quantities shared by item mutations and quest item costs. */
export const inventoryQuantityChangeSchema = z.object({
  id: z.string(),
  itemId: z.string(),
  beforeQuantity: z.number().int().nonnegative(),
  quantity: z.number().int().nonnegative(),
  updatedAt: z.date().optional(),
  /** A new receipt time, given when the stack took in units from others. */
  receivedAt: z.date().optional(),
  /** Given when the stack took over the star of one that merged into it. */
  isFavorite: z.boolean().optional(),
});

export type InventoryQuantityChange = z.infer<typeof inventoryQuantityChangeSchema>;

/** A confirmed durability write against the loaded baseline. */
export const inventoryDurabilityChangeSchema = z.object({
  id: z.string(),
  beforeDurability: z.number().int().nonnegative(),
  durability: z.number().int().nonnegative(),
});

export type InventoryDurabilityChange = z.infer<typeof inventoryDurabilityChangeSchema>;
