import { z } from "zod";

export const STAFF_AUDIT_KINDS = [
  "PROFILE_EDIT",
  "ITEM_ADJUSTMENT",
  "JUTSU_ADJUSTMENT",
  "SILVER_ADJUSTMENT",
  "EXPERIENCE_AWARD",
  "CURRENCY_AWARD",
  "BADGE_CHANGE",
  "DEBUG_COPY",
  "STAFF_APPOINTMENT",
  "BANK_TRANSFER",
  "REPUTATION_TRADE",
  "AUCTION_TRANSFER",
  "AUCTION_REFUND",
  "ITEM_EXCHANGE",
] as const;

/** Public facts are intentionally separate from free-text reasons and security evidence. */
export const staffAuditChangesSchema = z
  .array(
    z.object({
      field: z.enum([
        "role",
        "staffAccount",
        "rank",
        "bloodlineId",
        "bloodlineReskinId",
        "sageModeId",
        "villageId",
        "isElder",
        "rankedLp",
        "level",
        "reskinId",
        "seichiSilver",
        "experience",
        "reputationPoints",
        "money",
        "bank",
        "badge",
        "inventory",
        "debugCopy",
        "auctionPrice",
        "currency",
        "maxHealth",
        "maxChakra",
        "maxStamina",
        "strength",
        "speed",
        "intelligence",
        "willpower",
        "offence",
        "defence",
        "ninjutsuMastery",
        "genjutsuMastery",
        "taijutsuMastery",
        "bukijutsuMastery",
        "bloodlineMastery",
        "sageMastery",
      ]),
      effect: z.enum(["set", "delta", "price"]).optional(),
      party: z.enum(["actor", "target", "all"]).optional(),
      before: z.union([
        z.string().max(4000),
        z.number().finite(),
        z.boolean(),
        z.null(),
      ]),
      after: z.union([
        z.string().max(4000),
        z.number().finite(),
        z.boolean(),
        z.null(),
      ]),
    }),
  )
  .max(100);
export type StaffAuditChanges = z.infer<typeof staffAuditChangesSchema>;

/** Maximum owned-copy facts that can be published by one audited mutation. */
export const STAFF_AUDIT_MAX_ASSETS = 2000;

export const staffAuditAssetsSchema = z
  .array(
    z.object({
      type: z.enum(["item", "jutsu", "badge", "bloodline", "sageMode"]),
      operation: z.enum(["grant", "remove", "transfer", "adjust"]),
      definitionId: z.string().max(191),
      name: z.string().max(191).optional(),
      definitionVersion: z.string().max(64).optional(),
      instanceId: z.string().max(191).nullable(),
      sourceInstanceId: z.string().max(191).optional(),
      party: z.enum(["actor", "target"]).optional(),
      quantity: z.number().finite(),
    }),
  )
  .max(STAFF_AUDIT_MAX_ASSETS);
export type StaffAuditAssets = z.infer<typeof staffAuditAssetsSchema>;
