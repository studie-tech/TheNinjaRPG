import { and, eq, exists, gt, isNull, lte, ne, or, sql } from "drizzle-orm";
import { gameAsset, userData, userItem } from "@/drizzle/schema";
import type { DrizzleClient } from "@/server/db";
import type { SpriteWardrobe } from "@/validators/spriteWardrobe";

/** Resolve an explicit design assignment alongside the content editor's other upfront reads. */
export const findCharacterDesignForSelection = (
  client: DrizzleClient,
  profile?: string | null,
) =>
  profile && profile !== "AUTO" && profile !== "NONE"
    ? client.query.gameAsset.findFirst({
        columns: {
          id: true,
          type: true,
          hidden: true,
          characterConfig: true,
          characterManifest: true,
        },
        where: eq(gameAsset.id, profile),
      })
    : Promise.resolve(undefined);

/** Keep explicit item and variant assignments valid if a design is deleted after selection validation. */
export const characterDesignAssignmentGuard = (profile?: string | null) =>
  profile && profile !== "AUTO" && profile !== "NONE"
    ? exists(
        sql`(SELECT 1 FROM ${gameAsset} WHERE ${eq(gameAsset.id, profile)} AND ${eq(gameAsset.type, "CHARACTER")})`,
      )
    : sql`TRUE`;

/**
 * Private resolver inputs join the sector snapshot; callers publish only the resolved recipe.
 * Every poll reads them for each player in view, so they hold only what
 * `resolveSpriteAppearance` reads.
 */
export const spriteUserRelations = {
  cosmeticSlots: {
    columns: { slot: true },
    with: {
      item: {
        columns: {
          slot: true,
          characterProfile: true,
          characterColor: true,
          characterMaterialColors: true,
        },
      },
      variant: {
        columns: {
          characterProfile: true,
          characterColor: true,
          characterMaterialColors: true,
        },
      },
    },
  },
  attributes: { columns: { attribute: true } },
  items: {
    // Instance IDs distinguish two worn copies; the base item ID alone cannot identify them.
    columns: { id: true, equipped: true, quantity: true },
    where: and(
      ne(userItem.equipped, "NONE"),
      gt(userItem.quantity, 0),
      eq(userItem.isInAuction, false),
      eq(userItem.storedAtHome, false),
      or(
        isNull(userItem.craftingFinishedAt),
        lte(userItem.craftingFinishedAt, sql`CURRENT_TIMESTAMP(3)`),
      ),
    ),
    with: {
      item: {
        columns: {
          id: true,
          slot: true,
          characterProfile: true,
          characterColor: true,
          characterMaterialColors: true,
        },
      },
      activeVariant: {
        columns: {
          characterProfile: true,
          characterColor: true,
          characterMaterialColors: true,
        },
      },
    },
  },
} as const;

/** Shared NPC portraits also require the distinguishing garment's item ID. */
export const npcEquipmentRelations = {
  cosmeticSlots: {
    ...spriteUserRelations.cosmeticSlots,
    with: {
      ...spriteUserRelations.cosmeticSlots.with,
      item: {
        columns: {
          ...spriteUserRelations.cosmeticSlots.with.item.columns,
          id: true,
        },
      },
    },
  },
  items: spriteUserRelations.items,
} as const;

/** Guard a whole wardrobe snapshot so concurrent devices cannot overwrite another section's dyes or accessories. */
export const updateSpriteWardrobe = (
  client: DrizzleClient,
  userId: string,
  previous: SpriteWardrobe | null,
  wardrobe: SpriteWardrobe,
) =>
  client
    .update(userData)
    .set({ spriteWardrobe: wardrobe })
    .where(
      and(
        eq(userData.userId, userId),
        ne(userData.status, "BATTLE"),
        eq(userData.isBanned, false),
        previous === null
          ? isNull(userData.spriteWardrobe)
          : sql`${userData.spriteWardrobe} = CAST(${JSON.stringify(previous)} AS JSON)`,
      ),
    );
