import { createHash } from "node:crypto";
import { actionReadinessSqlSet } from "@/queries/actionReadiness";
import { revisionSql } from "@/queries/definitionRevisions";
import type {
  ActionReadiness,
  ActionReadinessWrite,
} from "@/server/utils/actionReadiness";
import type {
  CharacterColor,
  CharacterEquipmentProfile,
  CharacterMaterialColors,
} from "@/validators/characterSprites";
/**
 * Database access for item; authorization and transaction scopes stay in callers.
 */

import {
  and,
  asc,
  count,
  desc,
  eq,
  exists,
  gt,
  gte,
  inArray,
  isNotNull,
  isNull,
  like,
  lt,
  lte,
  ne,
  not,
  notExists,
  notInArray,
  or,
  type SQL,
  sql,
} from "drizzle-orm";
import type { AnyMySqlColumn } from "drizzle-orm/mysql-core";
import { nanoid } from "nanoid";
import type { z } from "zod";
import {
  BATTLE_POUCH_SIZE,
  DEFAULT_ITEM_DESCRIPTION,
  DURABILITY_MAX_DEFAULT,
  IMG_AVATAR_DEFAULT,
  ItemSlots,
  KESSEN_PACK_ID_PREFIX,
  type VariantCostType,
  type VariantCurrencyField,
  VILLAGE_SYNDICATE_ID,
} from "@/drizzle/constants";
import {
  actionLog,
  bloodlineRolls,
  craftingRequirement,
  huntingSession,
  type Item,
  type ItemLoadout,
  type ItemSlot,
  item,
  itemLoadout,
  itemPurchaseCounter,
  itemVariant,
  petSpecies,
  quest,
  questHistory,
  sageModeRolls,
  type UserItem,
  userCookingJob,
  userCosmetic,
  userCraftingRecipe,
  userData,
  userItem,
  userItemImbuement,
  userItemVariant,
  userPet,
  userRaidBuff,
  userSkill,
  villageStructure,
} from "@/drizzle/schema";
import { bloodrightSwapRefund } from "@/libs/bloodright";
import { isFarmMarketSeed } from "@/libs/farming";
import { getJutsuSlotIncreaseLimit } from "@/libs/jutsuSlots";
import { getPetSlotIncreaseLimit } from "@/libs/petSlots";
import { collapseRewards } from "@/libs/rewards";
import { cacheItemIds, isRestrictedCacheReward } from "@/libs/weightedCache";
import { characterDesignAssignmentGuard } from "@/queries/characterSprites";
import { insertValuesWhere, nextSnapshotSql } from "@/queries/concurrency";
import type { DrizzleClient } from "@/server/db";
import {
  hasNoHuntingBattle,
  userItemMergeQuantityCase,
} from "@/server/utils/concurrency";
import { clampActionLogText } from "@/utils/actionLog";
import { chunkArray } from "@/utils/array";
import { getItemPurchasePeriodStart, getNextUserSnapshotAt } from "@/utils/time";
import { MEAL_ITEM_DEFAULTS } from "@/validators/cooking";
import { CARD_ITEM_DEFAULTS, DEFAULT_CARD_DATA } from "@/validators/itemCard";
import {
  DEFAULT_FURNITURE_DATA,
  FURNITURE_ITEM_DEFAULTS,
  type FurnitureVariantData,
} from "@/validators/itemFurniture";
import type { cacheConsumptionResponseSchema } from "@/validators/weightedCache";

/** Load an item definition by ID; a missing definition yields undefined. */
export const fetchItem = async (client: DrizzleClient, id: string) => {
  return await client.query.item.findFirst({
    where: eq(item.id, id),
  });
};

/** The purchase limits of the listed items, for their allowances. */
export const listItemPurchaseLimits = (client: DrizzleClient, ids: string[]) =>
  client
    .select({
      id: item.id,
      purchaseLimit: item.purchaseLimit,
      purchaseLimitPeriod: item.purchaseLimitPeriod,
    })
    .from(item)
    .where(inArray(item.id, ids));

/** Load an item with its required bloodline and crafting ingredient definitions. */
export const fetchItemWithCraftingRequirements = async (
  client: DrizzleClient,
  id: string,
) => {
  return await client.query.item.findFirst({
    where: eq(item.id, id),
    with: {
      craftingRequirements: {
        with: {
          requirementItem: true,
        },
      },
      requiredBloodline: true,
    },
  });
};

/** Load one positive-quantity inventory row belonging to the user, including its item definition. */
export const fetchUserItem = async (
  client: DrizzleClient,
  userId: string,
  userItemId: string,
) => {
  return await client.query.userItem.findFirst({
    where: and(
      eq(userItem.userId, userId),
      eq(userItem.id, userItemId),
      gt(userItem.quantity, 0),
    ),
    with: { item: true },
  });
};

/** Load an owned positive-quantity inventory row with its item variants in display order. */
export const fetchUserItemWithVariants = async (
  client: DrizzleClient,
  userId: string,
  userItemId: string,
) => {
  return await client.query.userItem.findFirst({
    where: and(
      eq(userItem.userId, userId),
      eq(userItem.id, userItemId),
      gt(userItem.quantity, 0),
    ),
    with: { item: { with: { variants: { orderBy: (v, { asc }) => [asc(v.order)] } } } },
  });
};

// Does the caller own at least one userItem whose itemId matches the variant's
// itemId? Shared by purchaseVariant and consumeVariantToken so both apply the
// exact same ownership filter. Returns an array; callers check `.length`.
//
// Ownership is only required at purchase/consume time. The unlock itself lives on
// userItemVariant keyed by (userId, variantId) and intentionally persists per-user
// even after every copy of the item is sold or consumed — "you keep what you paid
// for". This mirrors the jutsu Reskin model; re-acquiring the item later restores
// access to the already-unlocked variant without paying again.
/** Load at most one positive-quantity owned item matching a variant; callers check the returned array length. */
export const fetchVariantOwnership = async (
  client: DrizzleClient,
  userId: string,
  variantId: string,
) => {
  return await client
    .select({ id: userItem.id })
    .from(userItem)
    .innerJoin(itemVariant, eq(userItem.itemId, itemVariant.itemId))
    .where(
      and(
        eq(userItem.userId, userId),
        eq(itemVariant.id, variantId),
        gt(userItem.quantity, 0),
      ),
    )
    .limit(1);
};

/** Load saved item loadouts in stable createdAt/id order for one account. */
export const fetchItemLoadouts = async (client: DrizzleClient, userId: string) => {
  return await client.query.itemLoadout.findMany({
    where: eq(itemLoadout.userId, userId),
    // id is the deterministic tie-breaker so ties on createdAt (possible after a
    // batched backfill) keep a stable order across reads.
    orderBy: (table) => [asc(table.createdAt), asc(table.id)],
  });
};

// Fetch candidate calendar periods upfront, before the item's period is known.
/**
 * Build the daily, weekly and monthly purchase-counter lookup before the item period is
 * known. `limitKey` is the item id, or the group key of items sharing one limit
 * (`itemPurchaseLimitKey`).
 */
export const fetchPurchaseCounters = (
  client: DrizzleClient,
  userId: string,
  limitKey: string,
  now: Date,
) => listPurchaseCounters(client, userId, [limitKey], now);

/** `fetchPurchaseCounters` for several limit keys at once, as a shop page lists them. */
export const listPurchaseCounters = (
  client: DrizzleClient,
  userId: string,
  limitKeys: string[],
  now: Date,
) =>
  client.query.itemPurchaseCounter.findMany({
    where: and(
      eq(itemPurchaseCounter.userId, userId),
      inArray(itemPurchaseCounter.itemId, limitKeys),
      inArray(
        itemPurchaseCounter.periodStart,
        (["DAILY", "WEEKLY", "MONTHLY"] as const)
          .map((period) => getItemPurchasePeriodStart(period, now))
          .filter((start) => start !== null),
      ),
    ),
  });

/** Load worn gear and its effect sources with the mutation's initial user snapshot. */
export const fetchUserEquipmentSnapshot = (client: DrizzleClient, userId: string) =>
  client.query.userData.findFirst({
    where: eq(userData.userId, userId),
    with: {
      titles: true,
      bloodline: { columns: { effects: true } },
      userSkills: {
        where: eq(userSkill.activated, true),
        with: { skill: { columns: { target: true, effects: true } } },
      },
      items: {
        where: and(ne(userItem.equipped, "NONE"), gt(userItem.quantity, 0)),
        with: { item: true, imbuements: { with: { item: true } } },
      },
    },
  });

/**
 * Validate current reward sources, including nested containers and dynamic item pools.
 * Batch each dependent layer and visit each ID once, so self-rewards and cycles terminate.
 * The candidate row replaces its saved version when an editor changes a self-rewarding cache.
 */
export const fetchCacheReferencedItems = async (
  client: DrizzleClient,
  source: Pick<Item, "id" | "name" | "bloodlineId" | "effects">,
) => {
  const cacheEffects = source.effects.flatMap((effect) =>
    effect.type === "noncombatconsumereward" && effect.weightedCache ? [effect] : [],
  );
  const hasActiveCache = cacheEffects.some(
    (effect) => effect.rewardMode === "weightedCache",
  );
  // Validate retained cache pools too, without activating their retained Standard grants.
  let effectGroups = [
    [
      ...(hasActiveCache ? source.effects : []),
      ...cacheEffects
        .filter((effect) => effect.rewardMode !== "weightedCache")
        .map((effect) => ({
          ...effect,
          rewardMode: "weightedCache" as const,
        })),
    ],
  ];
  const requested = new Set<string>();
  const found = new Map<string, typeof source>();
  let hasCheckedHunting = false;
  let hasCheckedGathering = false;
  while (effectGroups.length > 0) {
    const rewards = effectGroups.map((effects) => {
      const rewards = effects.filter(
        (effect) => effect.type === "noncombatconsumereward",
      );
      // Consumption merges sibling material flags and allowlists within each item.
      return {
        caches: rewards.filter((effect) => effect.rewardMode === "weightedCache"),
        standard: collapseRewards(
          rewards.filter((effect) => effect.rewardMode !== "weightedCache"),
        ),
      };
    });
    const ids = [
      ...new Set(
        rewards.flatMap(({ caches, standard }) => [
          ...caches.flatMap((effect) =>
            effect.weightedCache ? cacheItemIds(effect.weightedCache) : [],
          ),
          ...standard.reward_items.flatMap((reward) => reward.ids),
          ...(standard.reward_hunter_items ? standard.reward_hunter_items_ids : []),
          ...(standard.reward_gathering_items
            ? standard.reward_gathering_items_ids
            : []),
        ]),
      ),
    ].filter((id) => !requested.has(id) && !found.has(id));
    const hunting: boolean =
      !hasCheckedHunting &&
      rewards.some(
        ({ standard }) =>
          standard.reward_hunter_items && !standard.reward_hunter_items_ids.length,
      );
    const gathering: boolean =
      !hasCheckedGathering &&
      rewards.some(
        ({ standard }) =>
          standard.reward_gathering_items &&
          !standard.reward_gathering_items_ids.length,
      );
    if (ids.length === 0 && !hunting && !gathering) break;
    for (const id of ids) requested.add(id);
    hasCheckedHunting ||= hunting;
    hasCheckedGathering ||= gathering;
    const queryIds = ids.filter((id) => id !== source.id);
    const rows =
      queryIds.length > 0 || hunting || gathering
        ? await client.query.item.findMany({
            columns: { id: true, name: true, bloodlineId: true, effects: true },
            where: or(
              queryIds.length > 0 ? inArray(item.id, queryIds) : undefined,
              hunting ? eq(item.canBeHunted, true) : undefined,
              gathering ? eq(item.canBeGathered, true) : undefined,
            ),
          })
        : [];
    if (ids.includes(source.id)) rows.push(source);
    effectGroups = [];
    for (const row of rows) {
      if (found.has(row.id)) continue;
      const entry = row.id === source.id ? source : row;
      found.set(entry.id, entry);
      effectGroups.push(entry.effects);
    }
  }
  const items = [...found.values()];
  return {
    items,
    missing: [...requested].filter((id) => !found.has(id)),
    restricted: items.filter(isRestrictedCacheReward).map((entry) => entry.name),
  };
};

/** Inventory fields that determine whether stacks can be safely claimed and merged. */
export type UserItemMergeBucketRow = Pick<
  UserItem,
  | "id"
  | "createdAt"
  | "updatedAt"
  | "itemId"
  | "quantity"
  | "level"
  | "experience"
  | "equipped"
  | "storedAtHome"
  | "activeVariantId"
  | "durability"
  | "craftingFinishedAt"
  | "dropChancePerc"
  | "receivedAt"
  | "isFavorite"
>;

/**
 * Build the `item` listing for `getAllNames`, hidden items included and marked so the
 * caller can drop them while it checks the viewer's role. The effect facts content
 * selectors need are derived in SQL, so effects never leave the database: `isCache` as
 * `isWeightedCacheEffect`, `isRestrictedCacheReward` as the function of that name, and
 * `unlockVariantIds` from unlock-variant effects.
 */
export const listItemForGetAllNames = (client: Pick<DrizzleClient, "select">) => {
  const effects = sql`JSON_TABLE(${item.effects}, '$[*]' COLUMNS(
    type VARCHAR(64) PATH '$.type',
    rewardMode VARCHAR(64) PATH '$.rewardMode',
    reputation DOUBLE PATH '$.reward_reputation',
    bloodlines JSON PATH '$.reward_bloodlines',
    variantId VARCHAR(191) PATH '$.variantId'
  )) AS effect`;
  return client
    .select({
      id: item.id,
      name: item.name,
      image: item.image,
      canBeHunted: item.canBeHunted,
      canBeGathered: item.canBeGathered,
      hidden: item.hidden,
      isCache: sql<boolean>`EXISTS (
        SELECT 1 FROM ${effects}
        WHERE effect.type = 'noncombatconsumereward' AND effect.rewardMode = 'weightedCache'
      )`.mapWith(isSqlTrue),
      isRestrictedCacheReward: sql<boolean>`(
        COALESCE(${item.bloodlineId}, '') <> '' OR EXISTS (
          SELECT 1 FROM ${effects}
          WHERE effect.type = 'rollbloodline' OR (
            effect.type = 'noncombatconsumereward'
            AND COALESCE(effect.rewardMode, '') <> 'weightedCache'
            AND (
              COALESCE(effect.reputation, 0) <> 0
              OR COALESCE(JSON_LENGTH(effect.bloodlines), 0) > 0
            )
          )
        )
      )`.mapWith(isSqlTrue),
      unlockVariantIds: sql<(string | null)[] | null>`(
        SELECT JSON_ARRAYAGG(effect.variantId) FROM ${effects}
        WHERE effect.type = 'unlockitemvariant'
      )`.mapWith(parseSqlJsonList),
    })
    .from(item)
    .orderBy(asc(item.name));
};

/** A boolean SQL expression's value, which drivers return as a number or a digit string. */
const isSqlTrue = (value: unknown) => Number(value) === 1;

/** A JSON array aggregate, which drivers return parsed or as text. */
const parseSqlJsonList = (value: unknown): (string | null)[] =>
  typeof value === "string" ? JSON.parse(value) : (value as (string | null)[]);

/** Build the `item` listing for `getBloodlineItemNames`, selecting only `id` and `name`, using the configured predicates. */
export const listItemForGetBloodlineItemNames = (
  client: Pick<DrizzleClient, "query">,
  bloodlineId: string,
) =>
  client.query.item.findMany({
    columns: { id: true, name: true },
    where: (table, { eq }) => eq(table.bloodlineId, bloodlineId),
    orderBy: (table, { asc }) => [asc(table.name)],
  });

/** Build an `item` insert of complete item values, such as a new Kessen pack. */
export const insertItemValues = (
  client: Pick<DrizzleClient, "insert">,
  values: typeof item.$inferInsert,
) => client.insert(item).values(values);

/** Build the `item` insert for `create`. */
export const insertItemForCreate = (
  client: Pick<DrizzleClient, "insert">,
  id: string,
  input: { type: import("@/drizzle/schema").ItemType },
) =>
  client.insert(item).values({
    id: id,
    name: `New Item - ${id}`,
    image: IMG_AVATAR_DEFAULT,
    description: DEFAULT_ITEM_DESCRIPTION,
    itemType: input.type,
    rarity: "COMMON",
    slot: "ITEM",
    target: "CHARACTER",
    effects: [],
    hidden: true,
    ...(input.type === "MEAL"
      ? { ...MEAL_ITEM_DEFAULTS, inShop: false, canBeTraded: true }
      : {}),
    ...(input.type === "FURNITURE"
      ? {
          ...FURNITURE_ITEM_DEFAULTS,
          furnitureData: { ...DEFAULT_FURNITURE_DATA },
          inShop: false,
          cost: 0,
          repsCost: 0,
          seichiSilverCost: 0,
        }
      : {}),
    ...(input.type === "CARD"
      ? {
          ...CARD_ITEM_DEFAULTS,
          cardData: { ...DEFAULT_CARD_DATA },
          inShop: false,
          cost: 0,
          repsCost: 0,
          seichiSilverCost: 0,
          canBeTraded: false,
        }
      : {}),
  });

/**
 * Build the catalog condition for Kessen goods (cards and card packs), which only the
 * Card Master stall lists: `only` keeps them, `exclude` drops them.
 */
export const kessenGoodsCondition = (mode: "only" | "exclude") => {
  const isKessenGood = or(
    eq(item.itemType, "CARD"),
    like(item.id, `${KESSEN_PACK_ID_PREFIX}%`),
  ) as SQL;
  return mode === "only" ? isKessenGood : not(isKessenGood);
};

/** Build the `item` insert for `clone`. */
export const insertItemForClone = (
  client: Pick<DrizzleClient, "insert">,
  clonedItem: import("@/drizzle/schema").Item & {
    craftingRequirements: (import("@/drizzle/schema").CraftingRequirement & {
      requirementItem: import("@/drizzle/schema").Item;
    })[];
    requiredBloodline: null | import("@/drizzle/schema").Bloodline;
  },
) => client.insert(item).values(clonedItem);

/** Build the `craftingRequirement` insert for `clone`. */
export const insertCraftingRequirementForClone = (
  client: Pick<DrizzleClient, "insert">,
  itemData: {
    craftingRequirements: (import("@/drizzle/schema").CraftingRequirement & {
      requirementItem: import("@/drizzle/schema").Item;
    })[];
  },
  newItemId: string,
) =>
  client.insert(craftingRequirement).values(
    itemData.craftingRequirements.map((req) => ({
      id: nanoid(),
      craftItemId: newItemId,
      requirementItemId: req.requirementItemId,
      quantity: req.quantity,
    })),
  );

/** Build the `item` listing for `delete`, selecting only `id` and `name`, using predicates on `parentItemId`. */
export const listItemForDelete = (
  client: Pick<DrizzleClient, "query">,
  input: { id: string },
) =>
  client.query.item.findMany({
    columns: { id: true, name: true },
    where: eq(item.parentItemId, input.id),
  });

/** Build the `itemVariant` listing for `delete`, selecting only `id`, using predicates on `itemId`. */
export const listItemVariantForDelete = (
  client: Pick<DrizzleClient, "query">,
  input: { id: string },
) =>
  client.query.itemVariant.findMany({
    where: eq(itemVariant.itemId, input.id),
    columns: { id: true },
  });

/** Find surviving variants that require this item as their unlock token. */
export const listItemVariantRequiringItemForDelete = (
  client: Pick<DrizzleClient, "query">,
  input: { id: string },
) =>
  client.query.itemVariant.findMany({
    where: and(
      eq(itemVariant.requiredItemId, input.id),
      ne(itemVariant.itemId, input.id),
    ),
    columns: { name: true },
  });

/** List the variants of live items that require this item as their unlock token. */
export const listItemVariantRequiringItemForUpdate = (
  client: Pick<DrizzleClient, "select">,
  input: { id: string },
) =>
  client
    .select({
      id: itemVariant.id,
      name: sql<string>`concat(${item.name}, ": ", ${itemVariant.name})`,
    })
    .from(itemVariant)
    .innerJoin(item, eq(item.id, itemVariant.itemId))
    .where(eq(itemVariant.requiredItemId, input.id));

/**
 * Build the `huntingSession` lookup for `delete`, selecting only `userId`, using
 * predicates on `content` and `contractId`.
 */
export const findHuntingSessionForDelete = (
  client: Pick<DrizzleClient, "query">,
  input: { id: string },
) =>
  client.query.huntingSession.findFirst({
    columns: { userId: true },
    where: sql`JSON_CONTAINS(${huntingSession.content}, JSON_OBJECT('id', ${huntingSession.contractId}, 'rewards', JSON_ARRAY(JSON_OBJECT('itemId', ${input.id}))), '$.contracts') = 1`,
  });

/** Build the `userItemVariant` deletion for `delete`, using predicates on `variantId`. */
export const deleteUserItemVariantForDelete = (
  client: Pick<DrizzleClient, "delete">,
  variants: Pick<import("@/drizzle/schema").DungeonRun, "id">[],
) =>
  client.delete(userItemVariant).where(
    inArray(
      userItemVariant.variantId,
      variants.map((v) => v.id),
    ),
  );

/** Build the `itemVariant` deletion for `delete`, using predicates on `itemId`. */
export const deleteItemVariantForDelete = (
  client: Pick<DrizzleClient, "delete">,
  input: { id: string },
) => client.delete(itemVariant).where(eq(itemVariant.itemId, input.id));

/** Remove learned recipes once their target item has been deleted. */
export const deleteRecipesForItem = (
  client: Pick<DrizzleClient, "delete">,
  itemId: string,
) => client.delete(userCraftingRecipe).where(eq(userCraftingRecipe.itemId, itemId));

/** Build the `userItem` deletion for `delete`, using predicates on `itemId`. */
export const deleteUserItemForDelete = (
  client: Pick<DrizzleClient, "delete">,
  input: { id: string },
) => client.delete(userItem).where(eq(userItem.itemId, input.id));

/** Build the `userItemImbuement` deletion for `delete`, using predicates on `imbuementItemId`. */
export const deleteUserItemImbuementForDelete = (
  client: Pick<DrizzleClient, "delete">,
  input: { id: string },
) =>
  client
    .delete(userItemImbuement)
    .where(eq(userItemImbuement.imbuementItemId, input.id));

/**
 * Escape `%`, `_` and `\` so `JSON_SEARCH` matches an item ID literally: nanoid IDs contain
 * `_`, which `JSON_SEARCH` would otherwise read as a one-character wildcard.
 */
const jsonSearchLiteral = (value: string) => value.replace(/[\\%_]/g, "\\$&");

/** Build the `item` selection for `delete`, using predicates on `parentItemId`. */
export const selectItemForDelete = (
  client: Pick<DrizzleClient, "select">,
  input: { id: string },
) =>
  client
    .select({ id: item.id })
    .from(item)
    .where(eq(item.parentItemId, input.id))
    .as("evolutionChildren");

/**
 * Build the `item` deletion for `delete`, guarding against concurrent evolution, variant
 * and (unless forced) player ownership or content reference writes before any dependent
 * rows are removed.
 */
export const deleteItemForDelete = (
  client: Pick<DrizzleClient, "delete" | "select">,
  input: { id: string; force?: boolean },
  evolutionChildGuard: ReturnType<typeof selectItemForDelete>,
) =>
  client.delete(item).where(
    and(
      eq(item.id, input.id),
      notExists(client.select({ one: sql`1` }).from(evolutionChildGuard)),
      notExists(
        client
          .select({ one: sql`1` })
          .from(itemVariant)
          .where(
            and(
              eq(itemVariant.requiredItemId, input.id),
              ne(itemVariant.itemId, input.id),
            ),
          ),
      ),
      ...(input.force
        ? []
        : [
            notExists(
              client
                .select({ one: sql`1` })
                .from(userItem)
                .where(and(eq(userItem.itemId, input.id), ne(userItem.quantity, 0))),
            ),
            notExists(
              client
                .select({ one: sql`1` })
                .from(userItemImbuement)
                .innerJoin(userItem, eq(userItemImbuement.userItemId, userItem.id))
                .where(
                  and(
                    eq(userItemImbuement.imbuementItemId, input.id),
                    ne(userItem.quantity, 0),
                  ),
                ),
            ),
            notExists(
              client
                .select({ one: sql`1` })
                .from(userCosmetic)
                .where(eq(userCosmetic.itemId, input.id)),
            ),
            notExists(
              client
                .select({ one: sql`1` })
                .from(userCraftingRecipe)
                .where(eq(userCraftingRecipe.itemId, input.id)),
            ),
            notExists(
              client
                .select({ one: sql`1` })
                .from(quest)
                .where(
                  sql`JSON_SEARCH(${quest.content}, 'one', ${jsonSearchLiteral(input.id)}) IS NOT NULL`,
                ),
            ),
            // Materialize the self-referencing Item subquery to avoid MySQL's target-table restriction.
            notExists(
              client.select({ one: sql`1` }).from(
                client
                  .select({ id: item.id })
                  .from(item)
                  .where(
                    and(
                      ne(item.id, input.id),
                      sql`JSON_SEARCH(${item.effects}, 'one', ${jsonSearchLiteral(input.id)}) IS NOT NULL`,
                    ),
                  )
                  .as("effectReferences"),
              ),
            ),
          ]),
    ),
  );

/** Build the `actionLog` insert for `delete`. */
export const insertActionLogForDelete = (
  client: Pick<DrizzleClient, "insert">,
  ctx: { userId: string },
  entry: { name: string; id: string; image: string },
) =>
  client.insert(actionLog).values({
    id: nanoid(),
    userId: ctx.userId,
    tableName: "item",
    changes: [`Deleted: ${entry.name}`],
    relatedId: entry.id,
    relatedMsg: `Delete: ${entry.name}`,
    relatedImage: entry.image,
  });

/**
 * Union of every owned copy of an item across inventory stacks, live imbuements and cosmetics.
 * Filters `quantity != 0` to skip zero-quantity tombstones and uses `ABS(quantity)` so active
 * negative stack-merge claims still count by magnitude.
 */
const itemDeleteHoldings = (
  client: Pick<DrizzleClient, "select">,
  input: { id: string },
) =>
  client
    .select({
      userId: userItem.userId,
      quantity: sql<number>`ABS(${userItem.quantity})`.as("quantity"),
    })
    .from(userItem)
    .where(and(eq(userItem.itemId, input.id), ne(userItem.quantity, 0)))
    .unionAll(
      client
        .select({
          userId: userItem.userId,
          quantity: sql<number>`1`.as("quantity"),
        })
        .from(userItemImbuement)
        .innerJoin(userItem, eq(userItemImbuement.userItemId, userItem.id))
        .where(
          and(
            eq(userItemImbuement.imbuementItemId, input.id),
            ne(userItem.quantity, 0),
          ),
        ),
    )
    .unionAll(
      client
        .select({
          userId: userCosmetic.userId,
          quantity: sql<number>`1`.as("quantity"),
        })
        .from(userCosmetic)
        .where(eq(userCosmetic.itemId, input.id)),
    )
    .as("item_delete_holdings");

/** Count learned recipes separately from owners and their item copies. */
export const summarizeItemOwnersForDelete = (
  client: Pick<DrizzleClient, "select" | "$count">,
  input: { id: string },
) => {
  const holdings = itemDeleteHoldings(client, input);
  return client
    .select({
      learnedRecipeCount: client.$count(
        userCraftingRecipe,
        eq(userCraftingRecipe.itemId, input.id),
      ),
      ownerCount:
        sql<number>`CAST(COUNT(DISTINCT ${holdings.userId}) AS SIGNED)`.mapWith(Number),
      quantity:
        sql<number>`CAST(COALESCE(SUM(${holdings.quantity}), 0) AS SIGNED)`.mapWith(
          Number,
        ),
    })
    .from(holdings);
};

/** Keep all owners in deletion logs, including AI loadouts and orphaned holdings. */
export const listItemOwnersForDelete = (
  client: Pick<DrizzleClient, "select">,
  input: { id: string },
) => {
  const holdings = itemDeleteHoldings(client, input);
  return client
    .select({
      userId: holdings.userId,
      isAi: userData.isAi,
      quantity: sql<number>`CAST(SUM(${holdings.quantity}) AS SIGNED)`.mapWith(Number),
    })
    .from(holdings)
    .leftJoin(userData, eq(userData.userId, holdings.userId))
    .groupBy(holdings.userId, userData.isAi)
    .orderBy(asc(holdings.userId));
};

/** List quests whose content (objectives, entry items and rewards) still names the item ID. */
export const listQuestReferencesForDelete = (
  client: Pick<DrizzleClient, "select">,
  input: { id: string },
) =>
  client
    .select({ id: quest.id, name: quest.name })
    .from(quest)
    .where(
      sql`JSON_SEARCH(${quest.content}, 'one', ${jsonSearchLiteral(input.id)}) IS NOT NULL`,
    )
    .orderBy(asc(quest.name));

/** List other items whose effects (chest rewards, unlocks and so on) still name the item ID. */
export const listItemEffectReferencesForDelete = (
  client: Pick<DrizzleClient, "select">,
  input: { id: string },
) =>
  client
    .select({ id: item.id, name: item.name })
    .from(item)
    .where(
      and(
        ne(item.id, input.id),
        sql`JSON_SEARCH(${item.effects}, 'one', ${jsonSearchLiteral(input.id)}) IS NOT NULL`,
      ),
    )
    .orderBy(asc(item.name));

/** Maximum owners stored inline on a single `item` ActionLog row before chunking into `itemDeleteOwners` rows. */
export const MAX_INLINE_OWNED_DELETE_LOG_OWNERS = 500;

/** Maximum ActionLog rows written per multi-row INSERT (~200 KB worst-case payload). */
export const MAX_OWNED_DELETE_LOG_ROWS_PER_INSERT = 10;

/**
 * Build the ActionLog rows recording whose inventories a delete is about to empty, as
 * `userId: quantity` lines, so support can restore copies that staff removed. Splits
 * large owner lists into `itemDeleteOwners` batch rows ahead of the final `item`
 * summary row keyed by `relatedId`. Row IDs are derived deterministically from `entry.id`
 * so `INSERT IGNORE` makes cleanup retries idempotent without duplicating restoration rows.
 */
export const buildOwnedDeleteActionLogRows = (
  ctx: { userId: string },
  entry: { id: string; name: string; image?: string | null },
  owners: readonly { userId: string; quantity: number }[],
  chunkSize = MAX_INLINE_OWNED_DELETE_LOG_OWNERS,
): (typeof actionLog.$inferInsert)[] => {
  if (owners.length === 0) return [];
  const limit = Math.max(1, Math.trunc(chunkSize));
  const total = owners.reduce((sum, owner) => sum + owner.quantity, 0);
  const summary = `Removed ${total} ${entry.name} from ${owners.length} ${owners.length === 1 ? "player" : "players"}`;
  const itemKey = createHash("sha256")
    .update(entry.id)
    .digest("base64url")
    .slice(0, 32);
  const base = {
    userId: ctx.userId,
    relatedId: entry.id,
    relatedImage: entry.image ?? null,
  };
  const formatOwner = (owner: { userId: string; quantity: number }) =>
    `${owner.userId}: ${owner.quantity}`;
  const isInline = owners.length <= limit;
  const batches = isInline ? [] : chunkArray(owners, limit);
  const batchRows: (typeof actionLog.$inferInsert)[] = batches.map((batch, index) => ({
    ...base,
    id: `item-del-owners:${itemKey}:b:${index}`,
    tableName: "itemDeleteOwners",
    changes: batch.map(formatOwner),
    relatedMsg: clampActionLogText(
      `Delete owners (${index + 1}/${batches.length}): ${entry.name}`,
    ),
    relatedValue: batch.reduce((sum, owner) => sum + owner.quantity, 0),
  }));
  const summaryRow: typeof actionLog.$inferInsert = {
    ...base,
    id: `item-del-owners:${itemKey}:summary`,
    tableName: "item",
    changes: isInline
      ? [summary, ...owners.map(formatOwner)]
      : [
          summary,
          `Owner list split across ${batches.length} itemDeleteOwners log rows for ${entry.id}`,
        ],
    relatedMsg: clampActionLogText(`Delete: ${summary}`),
    relatedValue: total,
  };
  return [...batchRows, summaryRow];
};

/** Insert one multi-row batch of `ActionLog` entries for an item delete, ignoring retries. */
export const insertActionLogRowsForDelete = (
  client: Pick<DrizzleClient, "insert">,
  rows: (typeof actionLog.$inferInsert)[],
) => client.insert(actionLog).ignore().values(rows);

/** Build the `item` lookup for `update`, selecting only `name` and `id`, using predicates on `name`. */
export const findItemForUpdate = (
  client: Pick<DrizzleClient, "query">,
  input: { data: { name: string } },
) =>
  client.query.item.findFirst({
    columns: { name: true, id: true },
    where: eq(item.name, input.data.name),
  });

/** Build the `item` listing for `update`, selecting only `id`, using predicates on `parentItemId`. */
export const listItemForUpdate = (
  client: Pick<DrizzleClient, "query">,
  input: { data: { parentItemId: string } },
) =>
  client.query.item.findMany({
    columns: { id: true },
    where: eq(item.parentItemId, input.data.parentItemId),
  });

/** Build the `item` listing for `update`, selecting only `id` and `parentItemId`, using predicates on `parentItemId`. */
export const listItemForUpdate2 = (client: Pick<DrizzleClient, "query">) =>
  client.query.item.findMany({
    columns: { id: true, parentItemId: true },
    where: isNotNull(item.parentItemId),
  });

/** Build the `item` selection for `update`, using predicates on `id`. */
export const selectItemForUpdate = (
  client: Pick<DrizzleClient, "select">,
  input: { data: { parentItemId: string } },
) =>
  client
    .select({ id: item.id })
    .from(item)
    .where(eq(item.id, input.data.parentItemId))
    .as("parentItemForEvo");

/** Build the `item` selection for `update`, using predicates on `parentItemId` and `id`. */
export const selectItemForUpdate2 = (
  client: Pick<DrizzleClient, "select">,
  input: { data: { parentItemId: string }; id: string },
) =>
  client
    .select({ cnt: count().as("cnt") })
    .from(item)
    .where(and(eq(item.parentItemId, input.data.parentItemId), ne(item.id, input.id)))
    .as("evoSiblingCount");

/** Build the `parentItemForEvo` selection for `evoForUpdate`. */
export const selectParentItemForEvoForUpdate = (
  client: Pick<DrizzleClient, "select">,
  parentItemForEvo: ReturnType<typeof selectItemForUpdate>,
) => client.select({ one: sql`1` }).from(parentItemForEvo);

/** Build the `evoSiblingCount` selection for `update`. */
export const selectEvoSiblingCountForUpdate = (
  client: Pick<DrizzleClient, "select">,
  evoSiblingCount: ReturnType<typeof selectItemForUpdate2>,
) => client.select({ cnt: evoSiblingCount.cnt }).from(evoSiblingCount);

/** Update an item while its explicit character design and evolution guards remain valid. */
export const updateItemForUpdate = (
  client: Pick<DrizzleClient, "update">,
  input: { data: import("@/validators/combat").ZodItemType; id: string },
  evolutionUpdateGuards: SQL<unknown>[],
) =>
  client
    .update(item)
    .set({ ...input.data, updatedAt: new Date() })
    .where(
      and(
        eq(item.id, input.id),
        characterDesignAssignmentGuard(input.data.characterProfile),
        ...evolutionUpdateGuards,
      ),
    );

/** Build the `craftingRequirement` deletion for `update`, using predicates on `craftItemId`. */
export const deleteCraftingRequirementForUpdate = (
  client: Pick<DrizzleClient, "delete">,
  input: { id: string },
) =>
  client
    .delete(craftingRequirement)
    .where(eq(craftingRequirement.craftItemId, input.id));

/** Build the `craftingRequirement` insert for `update`. */
export const insertCraftingRequirementForUpdate = (
  client: Pick<DrizzleClient, "insert">,
  newRequirements: { ids: string[]; number: number }[],
  input: { id: string },
) =>
  client.insert(craftingRequirement).values(
    newRequirements.flatMap((req) =>
      req.ids?.map((id) => ({
        id: nanoid(),
        craftItemId: input.id,
        requirementItemId: id,
        quantity: req.number,
      })),
    ),
  );

/** Build the `actionLog` insert for `update`. */
export const insertActionLogForUpdate = (
  client: Pick<DrizzleClient, "insert">,
  ctx: { userId: string },
  diff: string[],
  entry: { id: string; name: string; image: string },
  changeNote: string,
) =>
  client.insert(actionLog).values({
    id: nanoid(),
    userId: ctx.userId,
    tableName: "item",
    changes: [...diff, `Change note: ${changeNote}`],
    relatedId: entry.id,
    relatedMsg: `Update: ${entry.name}`,
    relatedImage: entry.image,
  });

/** Build the `userItem` update for `update`, setting `equipped`, using predicates on `itemId`. */
export const updateUserItemForUpdate = (
  client: Pick<DrizzleClient, "update">,
  entry: { id: string },
) =>
  client
    .update(userItem)
    .set({ equipped: "NONE" })
    .where(eq(userItem.itemId, entry.id));

/** Build the `item` listing for `getEvolutions`, using predicates on `parentItemId`. */
export const listItemForGetEvolutions = (
  client: Pick<DrizzleClient, "query">,
  input: { itemId: string },
) =>
  client.query.item.findMany({
    where: eq(item.parentItemId, input.itemId),
    orderBy: (table, { asc: orderAsc }) => [orderAsc(table.requiredLevel)],
  });

/** Evolve the owned item and recover its actor in one guarded account/inventory update. */
export const updateUserItemForEvolveItem = (
  client: Pick<DrizzleClient, "execute">,
  input: { evolutionItemId: string; userItemId: string },
  evolutionItem: { maxDurability: number },
  canKeepEquipped: boolean,
  ctx: { userId: string },
  parentItemId: string,
  userItemObj: Pick<UserItem, "level" | "durability" | "equipped" | "updatedAt">,
  readiness: ActionReadiness,
) =>
  client.execute(sql`
  UPDATE ${userData}
  INNER JOIN ${userItem} ON ${eq(userItem.userId, userData.userId)}
  SET ${actionReadinessSqlSet(readiness, [])}
      ${userData.updatedAt} = ${getNextUserSnapshotAt(readiness.initial.updatedAt)},
      ${userItem.itemId} = ${input.evolutionItemId},
      ${userItem.level} = 1,
      ${userItem.experience} = 0,
      ${userItem.activeVariantId} = NULL,
      ${userItem.durability} = LEAST(${userItem.durability}, ${evolutionItem.maxDurability}),
      ${canKeepEquipped ? sql`` : sql`${userItem.equipped} = 'NONE',`}
      ${userItem.updatedAt} = NOW(3)
  WHERE ${and(
    eq(userData.userId, ctx.userId),
    readiness.where ?? eq(userData.status, "AWAKE"),
    eq(userItem.id, input.userItemId),
    eq(userItem.itemId, parentItemId),
    eq(userItem.level, userItemObj.level),
    // Pin the row used by the equipment projection; a concurrent repair or swap must retry.
    eq(userItem.updatedAt, userItemObj.updatedAt),
    eq(userItem.durability, userItemObj.durability),
    eq(userItem.equipped, userItemObj.equipped),
    eq(userItem.quantity, 1),
    eq(userItem.isInAuction, false),
    or(
      isNull(userItem.craftingFinishedAt),
      lte(userItem.craftingFinishedAt, new Date()),
    ),
  )}
`);

/** Build the `userItem` lookup for `evolveItem`, selecting only `id`, using predicates on `id`, `userId`, `itemId`. */
export const findUserItemForEvolveItem = (
  client: Pick<DrizzleClient, "query">,
  input: { userItemId: string; evolutionItemId: string },
  ctx: { userId: string },
) =>
  client.query.userItem.findFirst({
    where: and(
      eq(userItem.id, input.userItemId),
      eq(userItem.userId, ctx.userId),
      eq(userItem.itemId, input.evolutionItemId),
    ),
    columns: { id: true },
  });

/**
 * Remove one imbuement the evolved copy can no longer hold. The delete is the claim on
 * its crystal refund: only the request whose delete removed the row may refund it, so
 * concurrent cleanups of the same copy cannot each return the crystal.
 */
export const deleteUserItemImbuementForEvolveItem = (
  client: Pick<DrizzleClient, "delete" | "select">,
  imbuement: { id: string },
  input: { userItemId: string; evolutionItemId: string },
  ctx: { userId: string },
) =>
  client.delete(userItemImbuement).where(
    and(
      eq(userItemImbuement.id, imbuement.id),
      eq(userItemImbuement.userItemId, input.userItemId),
      exists(
        client
          .select({ id: userItem.id })
          .from(userItem)
          .where(
            and(
              eq(userItem.id, input.userItemId),
              eq(userItem.userId, ctx.userId),
              eq(userItem.itemId, input.evolutionItemId),
              eq(userItem.isInAuction, false),
            ),
          ),
      ),
    ),
  );

/** Return the crystal of an imbuement `deleteUserItemImbuementForEvolveItem` removed. */
export const insertUserItemForEvolveItem = (
  client: Pick<DrizzleClient, "insert">,
  imbuement: { imbuementItemId: string },
  ctx: { userId: string },
) =>
  client.insert(userItem).values({
    id: nanoid(),
    userId: ctx.userId,
    itemId: imbuement.imbuementItemId,
    quantity: 1,
    equipped: "NONE",
    storedAtHome: false,
    isInAuction: false,
    craftingFinishedAt: null,
  });

/** Build the `itemLoadout` update for `evolveItem`, setting `itemData`, using predicates on `id` and `userId`. */
export const updateItemLoadoutForEvolveItem = (
  client: Pick<DrizzleClient, "update">,
  itemData: {
    userItemId?: undefined | string;
    itemId: string;
    slot: import("@/drizzle/schema").ItemSlot;
  }[],
  loadout: { id: string },
  ctx: { userId: string },
) =>
  client
    .update(itemLoadout)
    .set({ itemData })
    .where(and(eq(itemLoadout.id, loadout.id), eq(itemLoadout.userId, ctx.userId)));

/** Build the `actionLog` insert for `evolveItem`. */
export const insertActionLogForEvolveItem = (
  client: Pick<DrizzleClient, "insert">,
  ctx: { userId: string },
  userItemObj: { item: { name: string } },
  evolutionItem: { name: string; image: string },
  input: { evolutionItemId: string },
) =>
  client.insert(actionLog).values({
    id: nanoid(),
    userId: ctx.userId,
    tableName: "userItem",
    changes: [`Evolved ${userItemObj.item.name} into ${evolutionItem.name}`],
    relatedId: input.evolutionItemId,
    relatedMsg: "ItemEvolution",
    relatedImage: evolutionItem.image,
  });

/** Build the `item` listing for `getAll`, using the configured predicates. */
export const listItemForGetAll = (
  client: Pick<DrizzleClient, "query">,
  skip: number,
  input: { limit: number },
  baseFilters: import("@/utils/typeutils").QueryCondition[],
) =>
  client.query.item.findMany({
    offset: skip,
    limit: input.limit,
    where: and(...baseFilters),
    orderBy: (table, { asc }) => [asc(table.cost), asc(table.repsCost), asc(table.id)],
  });

/** Build the `userItem` selection for `getUserItemCounts`, using predicates on `userId` and `quantity`. */
export const selectUserItemForGetUserItemCounts = (
  client: Pick<DrizzleClient, "select">,
  ctx: { userId: string },
) =>
  client
    .select({
      itemId: userItem.itemId,
      quantity: sql<number>`sum(${userItem.quantity})`,
    })
    .from(userItem)
    .where(and(eq(userItem.userId, ctx.userId), gt(userItem.quantity, 0)))
    .groupBy(userItem.itemId);

/** Build the `userItem` lookup for `adjustUserItem`, using predicates on `id`, `userId`, `quantity`. */
export const findUserItemForAdjustUserItem = (
  client: Pick<DrizzleClient, "query">,
  input: { userItemId: string; userId: string },
) =>
  client.query.userItem.findFirst({
    where: and(
      eq(userItem.id, input.userItemId),
      eq(userItem.userId, input.userId),
      gt(userItem.quantity, 0),
    ),
    with: { item: true, user: { columns: { isAi: true } } },
  });

/**
 * Build the `userItem` update for `adjustUserItem`, setting `level` and `updatedAt`,
 * including predicates on `id`, `userId`, `level`.
 */
export const updateUserItemForAdjustUserItem = (
  client: Pick<DrizzleClient, "update">,
  input: { level: number; userItemId: string; userId: string },
  owned: { level: number; experience: number },
) =>
  client
    .update(userItem)
    .set({
      level: input.level,
      updatedAt: new Date(),
    })
    .where(
      and(
        eq(userItem.id, input.userItemId),
        eq(userItem.userId, input.userId),
        eq(userItem.level, owned.level),
        eq(userItem.experience, owned.experience),
        gt(userItem.quantity, 0),
      ),
    );

/** Build the `actionLog` insert for `adjustUserItem`. */
export const insertActionLogForAdjustUserItem = (
  client: Pick<DrizzleClient, "insert">,
  ctx: { userId: string },
  owned: { item: { name: string; image: string }; level: number },
  input: { level: number; userId: string },
) =>
  client.insert(actionLog).values({
    id: nanoid(),
    userId: ctx.userId,
    tableName: "user",
    changes: [`Item ${owned.item.name} lvl ${owned.level} -> ${input.level}`],
    relatedId: input.userId,
    relatedMsg: `Update: ${owned.item.name}`,
    relatedImage: owned.item.image,
  });

/** Build the `itemVariant` listing for `getItemVariants`, using predicates on `itemId`. */
export const listItemVariantForGetItemVariants = (
  client: Pick<DrizzleClient, "query">,
  input: { itemId: string },
) =>
  client.query.itemVariant.findMany({
    where: eq(itemVariant.itemId, input.itemId),
    orderBy: asc(itemVariant.order),
  });

/** Build the `userItemVariant` selection for `getUserUnlockedVariants`, using predicates on `userId` and `itemId`. */
export const selectUserItemVariantForGetUserUnlockedVariants = (
  client: Pick<DrizzleClient, "select">,
  ctx: { userId: string },
  input: { itemId: string },
) =>
  client
    .select({
      id: userItemVariant.id,
      userId: userItemVariant.userId,
      variantId: userItemVariant.variantId,
      createdAt: userItemVariant.createdAt,
    })
    .from(userItemVariant)
    .innerJoin(itemVariant, eq(userItemVariant.variantId, itemVariant.id))
    .where(
      and(eq(userItemVariant.userId, ctx.userId), eq(itemVariant.itemId, input.itemId)),
    );

/** Build the `itemVariant` listing for `upsertItemVariant`, using predicates on `itemId`. */
export const listItemVariantForUpsertItemVariant = (
  client: Pick<DrizzleClient, "query">,
  input: { itemId: string },
) =>
  client.query.itemVariant.findMany({
    where: eq(itemVariant.itemId, input.itemId),
  });

/** Build the `item` lookup for `upsertItemVariant`, using predicates on `id`. */
export const findItemForUpsertItemVariant = (
  client: Pick<DrizzleClient, "query">,
  input: { itemId: string },
) =>
  client.query.item.findFirst({
    where: eq(item.id, input.itemId),
    columns: { id: true, name: true, itemType: true, effects: true },
  });

/** Update a variant only while its parent, required unlock item and explicit character design exist. */
export const updateItemVariantForUpsertItemVariant = (
  client: Pick<DrizzleClient, "update">,
  input: {
    variant: {
      name: string;
      image: string;
      requiredItemId: string | null;
      costType: VariantCostType;
      cost: number;
      order: number;
      furnitureData: null | FurnitureVariantData;
      id: string;
      characterProfile?: CharacterEquipmentProfile | null;
      characterColor?: CharacterColor | null;
      characterMaterialColors?: CharacterMaterialColors | null;
    };
    itemId: string;
  },
  safeDescription: null | string,
  safeBattleDescription: null | string,
) =>
  client
    .update(itemVariant)
    .set({
      name: input.variant.name,
      image: input.variant.image,
      requiredItemId: input.variant.requiredItemId,
      costType: input.variant.costType,
      cost: input.variant.cost,
      order: input.variant.order,
      description: safeDescription,
      battleDescription: safeBattleDescription,
      furnitureData: input.variant.furnitureData,
      updatedAt: new Date(),
      characterProfile: input.variant.characterProfile,
      characterColor: input.variant.characterColor,
      characterMaterialColors: input.variant.characterMaterialColors,
    })
    .where(
      and(
        eq(itemVariant.id, input.variant.id),
        eq(itemVariant.itemId, input.itemId),
        characterDesignAssignmentGuard(input.variant.characterProfile),
        exists(sql`(SELECT 1 FROM ${item} WHERE ${eq(item.id, input.itemId)})`),
        input.variant.requiredItemId
          ? exists(
              sql`(SELECT 1 FROM ${item} WHERE ${eq(item.id, input.variant.requiredItemId)})`,
            )
          : undefined,
      ),
    );

/** Insert with live item and character design references; duplicate keys leave the saved variant unchanged. */
export const insertItemVariantForUpsertItemVariant = (
  client: Pick<DrizzleClient, "execute">,
  newVariantId: string,
  input: {
    itemId: string;
    variant: {
      name: string;
      image: string;
      requiredItemId: string | null;
      costType: VariantCostType;
      cost: number;
      order: number;
      furnitureData: null | FurnitureVariantData;
      characterProfile?: CharacterEquipmentProfile | null;
      characterColor?: CharacterColor | null;
      characterMaterialColors?: CharacterMaterialColors | null;
    };
  },
  safeDescription: null | string,
  safeBattleDescription: null | string,
) => {
  const values = {
    id: newVariantId,
    itemId: input.itemId,
    name: input.variant.name,
    image: input.variant.image,
    requiredItemId: input.variant.requiredItemId,
    characterProfile: input.variant.characterProfile,
    characterColor: input.variant.characterColor,
    characterMaterialColors: input.variant.characterMaterialColors,
    costType: input.variant.costType,
    cost: input.variant.cost,
    order: input.variant.order,
    description: safeDescription,
    battleDescription: safeBattleDescription,
    furnitureData: input.variant.furnitureData,
  };
  // INSERT SELECT keeps item and character design references valid when the variant is saved.
  return insertValuesWhere(
    client,
    itemVariant,
    values,
    sql`EXISTS (SELECT 1 FROM ${item} WHERE ${eq(item.id, input.itemId)})
      AND ${input.variant.requiredItemId ? exists(sql`(SELECT 1 FROM ${item} WHERE ${eq(item.id, input.variant.requiredItemId)})`) : sql`TRUE`}
      AND ${characterDesignAssignmentGuard(input.variant.characterProfile)}`,
    { ignoreDuplicate: true },
  );
};

/** Build the `itemVariant` selection for `upsertItemVariant`, using predicates on `itemId`. */
export const selectItemVariantForUpsertItemVariant = (
  client: Pick<DrizzleClient, "select">,
  input: { itemId: string },
) =>
  client
    .select({ n: count() })
    .from(itemVariant)
    .where(eq(itemVariant.itemId, input.itemId));

/** Build deletion of an item variant by ID. */
export const deleteItemVariantById = (
  client: Pick<DrizzleClient, "delete">,
  variantId: string,
) => client.delete(itemVariant).where(eq(itemVariant.id, variantId));

/** Build the `itemVariant` lookup for `deleteItemVariant`, using predicates on `id`. */
export const findItemVariantForDeleteItemVariant = (
  client: Pick<DrizzleClient, "query">,
  input: { variantId: string },
) =>
  client.query.itemVariant.findFirst({
    where: eq(itemVariant.id, input.variantId),
    with: { item: { columns: { id: true, name: true } } },
  });

/** Build the `userItemVariant` deletion for `deleteItemVariant`, using predicates on `variantId`. */
export const deleteUserItemVariantForDeleteItemVariant = (
  client: Pick<DrizzleClient, "delete">,
  input: { variantId: string },
) =>
  client.delete(userItemVariant).where(eq(userItemVariant.variantId, input.variantId));

/** Build the `userItem` update for `deleteItemVariant`, setting `activeVariantId`, using predicates on `activeVariantId`. */
export const updateUserItemForDeleteItemVariant = (
  client: Pick<DrizzleClient, "update">,
  input: { variantId: string },
) =>
  client
    .update(userItem)
    .set({ activeVariantId: null })
    .where(eq(userItem.activeVariantId, input.variantId));

/** Build the `itemVariant` lookup for `purchaseVariant`, using predicates on `id`. */
export const findItemVariantForPurchaseVariant = (
  client: Pick<DrizzleClient, "query">,
  input: { variantId: string },
) =>
  client.query.itemVariant.findFirst({
    where: eq(itemVariant.id, input.variantId),
  });

/** Build the `userItemVariant` lookup for `purchaseVariant`, using predicates on `userId` and `variantId`. */
export const findUserItemVariantForPurchaseVariant = (
  client: Pick<DrizzleClient, "query">,
  ctx: { userId: string },
  input: { variantId: string },
) =>
  client.query.userItemVariant.findFirst({
    where: and(
      eq(userItemVariant.userId, ctx.userId),
      eq(userItemVariant.variantId, input.variantId),
    ),
  });

/** Build the `userData` update for `purchaseVariant`, using predicates on `userId`. */
export const updateUserDataForPurchaseVariant = (
  client: Pick<DrizzleClient, "update">,
  currency: {
    decrementSet: Partial<Record<VariantCurrencyField, SQL>>;
    where: SQL<unknown>;
  },
  ctx: { userId: string },
) =>
  client
    .update(userData)
    .set(currency.decrementSet)
    .where(and(eq(userData.userId, ctx.userId), currency.where));

/** Build the `userData` update for `refundCurrency`, using predicates on `userId`. */
export const updateUserDataForRefundCurrency = (
  client: Pick<DrizzleClient, "update">,
  currency: {
    incrementSet: Partial<Record<VariantCurrencyField, SQL>>;
  },
  ctx: { userId: string },
) =>
  client
    .update(userData)
    .set(currency.incrementSet)
    .where(eq(userData.userId, ctx.userId));

/** Build the `userItemVariant` insert for `purchaseVariant`, updating duplicate keys. */
export const insertUserItemVariantForPurchaseVariant = (
  client: Pick<DrizzleClient, "insert">,
  ctx: { userId: string },
  input: { variantId: string },
) =>
  client
    .insert(userItemVariant)
    .values({ id: nanoid(), userId: ctx.userId, variantId: input.variantId })
    .onDuplicateKeyUpdate({ set: { id: sql`id` } });

const ownedStack = (userId: string, userItemId: string) =>
  and(
    eq(userItem.id, userItemId),
    eq(userItem.userId, userId),
    gt(userItem.quantity, 0),
  );

/** Marks or unmarks one of the player's carried or stored stacks as a favorite. */
export const updateUserItemForSetFavorite = (
  client: Pick<DrizzleClient, "update">,
  input: { userItemId: string; isFavorite: boolean },
  ctx: { userId: string },
) =>
  client
    .update(userItem)
    .set({ isFavorite: input.isFavorite })
    .where(ownedStack(ctx.userId, input.userItemId));

/** Check for an unchanged favorite when the update reports no changed rows. */
export const findUserItemForSetFavorite = (
  client: Pick<DrizzleClient, "query">,
  input: { userItemId: string; isFavorite: boolean },
  ctx: { userId: string },
) =>
  client.query.userItem.findFirst({
    columns: { id: true },
    where: and(
      ownedStack(ctx.userId, input.userItemId),
      eq(userItem.isFavorite, input.isFavorite),
    ),
  });

/**
 * Build the `userItem` update for `selectVariant`, setting `activeVariantId`,
 * including predicates on `id`, `userId`, `quantity`.
 */
export const updateUserItemForSelectVariant = (
  client: Pick<DrizzleClient, "update" | "select">,
  input: { variantId: null | string; userItemId: string },
  ctx: { userId: string },
) =>
  client
    .update(userItem)
    .set({ activeVariantId: input.variantId })
    .where(
      and(
        eq(userItem.id, input.userItemId),
        eq(userItem.userId, ctx.userId),
        gt(userItem.quantity, 0),
        ...(input.variantId
          ? [
              exists(
                client
                  .select({ id: userItemVariant.id })
                  .from(userItemVariant)
                  .where(
                    and(
                      eq(userItemVariant.userId, ctx.userId),
                      eq(userItemVariant.variantId, input.variantId),
                    ),
                  ),
              ),
            ]
          : []),
      ),
    );

/** Build the `userItem` listing for `mergeAllStacks`, including predicates on `userId`, `quantity`, `storedAtHome`. */
export const listUserItemForMergeAllStacks = (
  client: Pick<DrizzleClient, "query">,
  ctx: { userId: string },
  storedAtHome: false | true,
  itemIds?: string[],
) =>
  client.query.userItem.findMany({
    where: and(
      eq(userItem.userId, ctx.userId),
      itemIds ? inArray(userItem.itemId, itemIds) : undefined,
      gt(userItem.quantity, 0),
      eq(userItem.storedAtHome, storedAtHome),
      eq(userItem.isInAuction, false),
      or(
        isNull(userItem.craftingFinishedAt),
        lte(userItem.craftingFinishedAt, new Date()),
      ),
    ),
    with: { imbuements: true, item: true },
  });

/**
 * Build the update marking the given finished crafts as joined to the backpack: their craft
 * time is cleared, so stacks later split from them are not joined again. A row a concurrent
 * merge has claimed (negative quantity) keeps its craft time, so it still joins on a later
 * read if that merge fails and restores it.
 */
export const updateUserItemForJoinFinishedCrafts = (
  client: Pick<DrizzleClient, "update">,
  userId: string,
  userItemIds: string[],
  now: Date,
) =>
  client
    .update(userItem)
    .set({ craftingFinishedAt: null })
    .where(
      and(
        eq(userItem.userId, userId),
        inArray(userItem.id, userItemIds),
        lte(userItem.craftingFinishedAt, now),
        gt(userItem.quantity, 0),
      ),
    );

/** Build the `villageStructure` selection for `sellUserItem`, using predicates on `villageId` and `userId`. */
export const selectVillageStructureForSellUserItem = (
  client: Pick<DrizzleClient, "select">,
  ctx: { userId: string },
) =>
  client
    .select()
    .from(villageStructure)
    .where(
      eq(
        villageStructure.villageId,
        sql`COALESCE((SELECT ${userData.villageId} FROM ${userData} WHERE ${userData.userId} = ${ctx.userId}), ${VILLAGE_SYNDICATE_ID})`,
      ),
    );

/**
 * Atomically consume one eligible stack and credit its sale price, so a failed payment
 * leaves the inventory intact. Call once per stack: a joined UPDATE changes the shared
 * owner row only once. A zero-ryo drop can affect only the inventory row. Bulk sales
 * stay in the carried backpack; a single sale may also sell equipped or home-stored rows.
 */
export const sellUserItemAtomically = (
  client: Pick<DrizzleClient, "execute">,
  ctx: { userId: string },
  useritem: Pick<UserItem, "id" | "itemId" | "quantity"> & {
    item: Pick<Item, "isFarmSeed" | "inShop" | "hidden" | "farmSellValue">;
  },
  price: number,
  scope: "backpack" | "owned" = "backpack",
) =>
  client.execute(sql`UPDATE ${userItem} INNER JOIN ${userData} ON ${eq(userData.userId, userItem.userId)}
    SET ${userItem.quantity} = 0, ${userData.money} = ${userData.money} + ${price}
    WHERE ${and(
      eq(userItem.id, useritem.id),
      eq(userItem.itemId, useritem.itemId),
      eq(userItem.userId, ctx.userId),
      eq(userItem.quantity, useritem.quantity),
      gt(userItem.quantity, 0),
      eq(userItem.isInAuction, false),
      scope === "backpack" ? eq(userItem.equipped, "NONE") : undefined,
      scope === "backpack" ? eq(userItem.storedAtHome, false) : undefined,
      or(
        isNull(userItem.craftingFinishedAt),
        lte(userItem.craftingFinishedAt, new Date()),
      ),
      isFarmMarketSeed(useritem.item)
        ? gte(userData.farmCurrency, useritem.item.farmSellValue)
        : undefined,
      hasNoHuntingBattle(ctx.userId),
    )}`);

/** Load the owned positive-quantity rows a bulk sell names, with their items. */
export const listUserItemsForSellUserItems = (
  client: Pick<DrizzleClient, "query">,
  ctx: { userId: string },
  userItemIds: string[],
) =>
  client.query.userItem.findMany({
    where: and(
      inArray(userItem.id, userItemIds),
      eq(userItem.userId, ctx.userId),
      gt(userItem.quantity, 0),
    ),
    with: { item: true },
  });

/** Build the `userItemImbuement` deletion for every stack a bulk sell removed. */
export const deleteUserItemImbuementsForSellUserItems = (
  client: Pick<DrizzleClient, "delete">,
  userItemIds: string[],
) =>
  client
    .delete(userItemImbuement)
    .where(inArray(userItemImbuement.userItemId, userItemIds));

/** Build the `userItemImbuement` deletion for `sellUserItem`, using predicates on `userItemId`. */
export const deleteUserItemImbuementForSellUserItem = (
  client: Pick<DrizzleClient, "delete">,
  input: { userItemId: string },
) =>
  client
    .delete(userItemImbuement)
    .where(eq(userItemImbuement.userItemId, input.userItemId));

/** Build the `actionLog` insert for `sellUserItem`. */
export const insertActionLogForSellUserItem = (
  client: Pick<DrizzleClient, "insert">,
  ctx: { userId: string },
  useritem: { item: { name: string; image: string } },
  cost: number,
) =>
  client.insert(actionLog).values({
    id: nanoid(),
    userId: ctx.userId,
    tableName: "user",
    changes: [`Sold item: ${useritem.item.name} for ${cost} ryo`],
    relatedId: ctx.userId,
    relatedMsg: `Sold item: ${useritem.item.name}`,
    relatedImage: useritem.item.image,
  });

/** Audit a content editor buying an unreleased item, which players cannot see in the shop. */
export const insertActionLogForBuyHiddenItem = (
  client: Pick<DrizzleClient, "insert">,
  userId: string,
  info: { id: string; name: string; image: string },
  stack: number,
) =>
  client.insert(actionLog).values({
    id: nanoid(),
    userId,
    tableName: "user",
    changes: [`Bought unreleased item: ${stack}x ${info.name} (${info.id})`],
    relatedId: userId,
    relatedMsg: `Bought unreleased item: ${info.name}`,
    relatedImage: info.image,
  });

/** Build the `itemLoadout` update for `toggleEquip`, setting `itemData`, using predicates on `id`. */
export const updateItemLoadoutForToggleEquip = (
  client: Pick<DrizzleClient, "update">,
  newItemData: ItemLoadout["itemData"],
  currentLoadout: { id: string },
) =>
  client
    .update(itemLoadout)
    .set({ itemData: newItemData })
    .where(eq(itemLoadout.id, currentLoadout.id));

/**
 * Build the `itemLoadout` update that leaves out what the battle pouch has no room for. It
 * writes only over the list it was worked out from, so an equip saved since then stays, and
 * only while the `removedIds` are still in the backpack, where the player is told to look.
 */
export const updateItemLoadoutForPouchLimit = (
  client: Pick<DrizzleClient, "update">,
  newItemData: ItemLoadout["itemData"],
  loadout: ItemLoadout,
  removedIds: string[],
) =>
  client
    .update(itemLoadout)
    .set({ itemData: newItemData })
    .where(
      and(
        eq(itemLoadout.id, loadout.id),
        eq(itemLoadout.userId, loadout.userId),
        sql`${itemLoadout.itemData} = CAST(${JSON.stringify(loadout.itemData)} AS JSON)`,
        sql`NOT EXISTS (SELECT 1 FROM ${userItem} WHERE ${and(
          inArray(userItem.id, removedIds),
          or(eq(userItem.storedAtHome, true), eq(userItem.isInAuction, true)),
        )})`,
      ),
    );

/** Build the `itemLoadout` update for `unequipAllItems`, setting `itemData`, using predicates on `id` and `userId`. */
export const updateItemLoadoutForUnequipAllItems = (
  client: Pick<DrizzleClient, "update">,
  currentLoadout: { id: string },
  ctx: { userId: string },
) =>
  client
    .update(itemLoadout)
    .set({ itemData: [] })
    .where(
      and(eq(itemLoadout.id, currentLoadout.id), eq(itemLoadout.userId, ctx.userId)),
    );

/**
 * Build the `userItem` update for `unequipAllItems`, setting `equipped` and
 * `updatedAt` on every listed row, including predicates on `id`, `userId`, `isInAuction`.
 */
export const updateUserItemForUnequipAllItems = (
  client: Pick<DrizzleClient, "update">,
  userItemIds: string[],
  ctx: { userId: string },
) =>
  client
    .update(userItem)
    .set({
      equipped: "NONE",
      updatedAt: nextSnapshotSql(userItem.updatedAt),
    })
    .where(
      and(
        inArray(userItem.id, userItemIds),
        eq(userItem.userId, ctx.userId),
        eq(userItem.isInAuction, false),
        gt(userItem.quantity, 0),
        hasNoHuntingBattle(ctx.userId),
      ),
    );

/** Build the `userPet` listing for `consume`, selecting only `id`, using predicates on `userId`. */
export const listUserPetForConsume = (
  client: Pick<DrizzleClient, "query">,
  ctx: { userId: string },
) =>
  client.query.userPet.findMany({
    where: eq(userPet.userId, ctx.userId),
    columns: { id: true },
  });

/** Build the `bloodlineRolls` update for `consume`, setting `used` and `updatedAt`, using predicates on `id`. */
export const updateBloodlineRollsForConsume = (
  client: Pick<DrizzleClient, "update">,
  previousRoll: { id: string },
) =>
  client
    .update(bloodlineRolls)
    .set({ used: sql`${bloodlineRolls.used} + 1`, updatedAt: new Date() })
    .where(eq(bloodlineRolls.id, previousRoll.id));

/** Build the `bloodlineRolls` insert for `consume`. */
export const insertBloodlineRollsForConsume = (
  client: Pick<DrizzleClient, "insert">,
  ctx: { userId: string },
  success: false | true,
  randomBloodline: { id: string },
  effect: { rank: import("@/drizzle/schema").BloodlineRank },
) =>
  client.insert(bloodlineRolls).values({
    id: nanoid(),
    userId: ctx.userId,
    type: "ITEM",
    bloodlineId: success ? randomBloodline.id : null,
    goal: effect.rank,
    used: 1,
    pityRolls: 0,
  });

/** Build the `sageModeRolls` insert for `consume`. */
export const insertSageModeRollsForConsume = (
  client: Pick<DrizzleClient, "insert">,
  ctx: { userId: string },
  randomSageMode: { id: string },
) =>
  client.insert(sageModeRolls).values({
    id: nanoid(),
    userId: ctx.userId,
    type: "ITEM",
    sageModeId: randomSageMode.id,
  });

/** Build the `userSkill` insert for `consume`. */
export const insertUserSkillForConsume = (
  client: Pick<DrizzleClient, "insert">,
  ctx: { userId: string },
  parsedEffect: { skillId: string },
) =>
  client.insert(userSkill).values({
    id: nanoid(),
    userId: ctx.userId,
    skillId: parsedEffect.skillId,
    activated: false,
  });

/** Execute the database statement for `claim`, using predicates on `userId`, `id`, `updatedAt`. */
export const executeUserPetForClaim = (
  client: Pick<DrizzleClient, "execute" | "select">,
  user: {
    updatedAt: Date;
    activePetId: null | string;
    rank: import("@/drizzle/schema").UserRank;
    petAcquisitions: number;
    petSlots: number;
    federalStatus: import("@/drizzle/schema").FederalStatus;
    staffAccount: false | true;
    userId: string;
  },
  updates: {
    curHealth: number;
    curChakra: number;
    curStamina: number;
    marriageSlots: number;
    extraReskinSlots: number;
  },
  jutsuSlotIncrease: number,
  petSlotIncrease: number,
  grantedSageModeId: null | string,
  petReward: null | import("@/drizzle/schema").UserPetInsert,
  useritem: { quantity: number; itemId: string; item: { updatedAt: Date } },
  ctx: { userId: string },
  input: { userItemId: string; preparedHealing?: { slot: ItemSlot; settlement: Date } },
  grantedQuest: undefined | import("@/drizzle/schema").Quest,
  grantsRecipes: boolean,
  petCapacity: number,
  rewardSpeciesUpdatedAt: undefined | Date,
  readiness?: ActionReadinessWrite,
) =>
  client.execute(sql`
          UPDATE ${userData}
          INNER JOIN ${userItem} ON ${userItem.userId} = ${userData.userId}
          SET ${actionReadinessSqlSet(readiness, ["curHealth", "curChakra", "curStamina"])}
              ${readiness?.set.status ? sql`${userData.status} = 'AWAKE',` : sql``}
              ${userData.updatedAt} = ${getNextUserSnapshotAt(user.updatedAt)},
              ${userData.curHealth} = ${updates.curHealth},
              ${userData.curChakra} = ${updates.curChakra},
              ${userData.curStamina} = ${updates.curStamina},
              ${userData.marriageSlots} = ${updates.marriageSlots},
              ${userData.extraReskinSlots} = ${updates.extraReskinSlots},
              ${jutsuSlotIncrease > 0 ? sql`${userData.extraJutsuSlots} = ${userData.extraJutsuSlots} + ${jutsuSlotIncrease},` : sql``}
              ${petSlotIncrease > 0 ? sql`${userData.petSlots} = ${userData.petSlots} + ${petSlotIncrease},` : sql``}
              ${userData.sageModeId} = COALESCE(${userData.sageModeId}, ${grantedSageModeId}),
              ${petReward ? sql`${userData.petAcquisitions} = ${userData.petAcquisitions} + 1,` : sql``}
              ${petReward && !user.activePetId ? sql`${userData.activePetId} = ${petReward.id}, ${userData.petExperience} = 0,` : sql``}
              ${userItem.quantity} = ${useritem.quantity - 1}
          WHERE ${userData.userId} = ${ctx.userId}
            AND ${userData.updatedAt} = ${user.updatedAt}
            AND ${readiness?.where ?? eq(userData.status, "AWAKE")}
            AND ${userData.battleId} IS NULL
            AND ${userItem.id} = ${input.userItemId}
            AND ${userItem.quantity} = ${useritem.quantity}
            AND ${userItem.itemId} = ${useritem.itemId}
            AND ${userItem.quantity} > 0
            AND ${userItem.isInAuction} = FALSE
            ${
              input.preparedHealing
                ? sql`AND ${userData.stealthCooldownAt} = ${input.preparedHealing.settlement}
                       AND ${userItem.equipped} = ${input.preparedHealing.slot}
                       AND ${userItem.storedAtHome} = FALSE
                       AND (${userItem.craftingFinishedAt} IS NULL OR ${userItem.craftingFinishedAt} <= CURRENT_TIMESTAMP(3))`
                : sql``
            }
            ${jutsuSlotIncrease > 0 ? sql`AND ${lte(userData.extraJutsuSlots, getJutsuSlotIncreaseLimit(jutsuSlotIncrease))}` : sql``}
            ${petSlotIncrease > 0 ? sql`AND ${lte(userData.petSlots, getPetSlotIncreaseLimit(petSlotIncrease))}` : sql``}
            ${
              grantedQuest
                ? sql`AND NOT EXISTS (
              SELECT 1 FROM ${questHistory}
              WHERE ${questHistory.userId} = ${ctx.userId}
                AND ${questHistory.questId} = ${grantedQuest.id}
                AND ${questHistory.completed} = 0 AND ${questHistory.endAt} IS NULL
            ) AND EXISTS (
              SELECT 1 FROM ${quest} WHERE ${quest.id} = ${grantedQuest.id}
                AND ${quest.questType} = 'special' AND ${quest.updatedAt} = ${grantedQuest.updatedAt}
            )`
                : sql``
            }
            ${
              input.preparedHealing || grantedQuest || grantsRecipes
                ? sql`AND EXISTS (
              SELECT 1 FROM ${item} WHERE ${item.id} = ${useritem.itemId}
                AND ${item.updatedAt} = ${useritem.item.updatedAt}
            )`
                : sql``
            }
            ${
              petReward
                ? sql`AND ${and(
                    eq(userData.isAi, false),
                    eq(userData.isBanned, false),
                    eq(userData.rank, user.rank),
                    eq(userData.petAcquisitions, user.petAcquisitions),
                    eq(userData.petSlots, user.petSlots),
                    eq(userData.federalStatus, user.federalStatus),
                    eq(userData.staffAccount, user.staffAccount),
                    user.activePetId
                      ? eq(userData.activePetId, user.activePetId)
                      : isNull(userData.activePetId),
                    lt(
                      client
                        .select({ count: count() })
                        .from(userPet)
                        .where(eq(userPet.userId, user.userId)),
                      petCapacity,
                    ),
                    exists(
                      client
                        .select({ id: petSpecies.id })
                        .from(petSpecies)
                        .where(
                          and(
                            eq(petSpecies.id, petReward.speciesId),
                            rewardSpeciesUpdatedAt
                              ? eq(petSpecies.updatedAt, rewardSpeciesUpdatedAt)
                              : undefined,
                          ),
                        ),
                    ),
                  )}`
                : sql``
            }
        `);

/** Build the `userData` update for `commitConsumption`, setting `bloodlineId`, using predicates on `userId`. */
export const updateUserDataForCommitConsumption = (
  client: Pick<DrizzleClient, "update">,
  changedBloodlineId: null | string,
  ctx: { userId: string },
) =>
  client
    .update(userData)
    .set({
      ...bloodrightSwapRefund(changedBloodlineId),
      bloodlineId: changedBloodlineId,
    })
    .where(eq(userData.userId, ctx.userId));

/** Build deletion of empty inventory rows guarded by their owner and zero quantity. */
export const deleteEmptyUserItem = (
  client: Pick<DrizzleClient, "delete">,
  userItemId: string | string[],
  userId: string,
) =>
  client
    .delete(userItem)
    .where(
      and(
        inArray(userItem.id, Array.isArray(userItemId) ? userItemId : [userItemId]),
        eq(userItem.userId, userId),
        eq(userItem.quantity, 0),
      ),
    );

/** Build a durability rollback guarded by the item owner and expected durability. */
export const restoreUserItemDurability = (
  client: Pick<DrizzleClient, "update">,
  durability: number,
  userItemId: string,
  userId: string,
  expectedDurability: number,
) =>
  client
    .update(userItem)
    .set({ durability: durability })
    .where(
      and(
        eq(userItem.id, userItemId),
        eq(userItem.userId, userId),
        eq(userItem.durability, expectedDurability),
      ),
    );

/** Build the `userData` update for `buy`, including predicates on `userId`, `updatedAt`, `money`. */
export const updateUserDataForBuy = (
  client: Pick<DrizzleClient, "update">,
  ryoCost: number,
  repsCost: number,
  seichiSilverCost: number,
  user: { updatedAt: Date },
  questDataUpdate: {
    questData?: undefined | import("@/validators/objectives").QuestTrackerType[];
  },
  uid: string,
) =>
  client
    .update(userData)
    .set({
      money: sql`${userData.money} - ${ryoCost}`,
      reputationPoints: sql`${userData.reputationPoints} - ${repsCost}`,
      seichiSilver: sql`${userData.seichiSilver} - ${seichiSilverCost}`,
      updatedAt: getNextUserSnapshotAt(user.updatedAt),
      ...questDataUpdate,
    })
    .where(
      and(
        eq(userData.userId, uid),
        eq(userData.updatedAt, user.updatedAt),
        gte(userData.money, ryoCost),
        gte(userData.reputationPoints, repsCost),
        gte(userData.seichiSilver, seichiSilverCost),
      ),
    );

/** Build the `itemPurchaseCounter` insert for `buy`, updating duplicate keys. */
export const insertItemPurchaseCounterForBuy = (
  client: Pick<DrizzleClient, "insert">,
  uid: string,
  iid: string,
  allowance: { period: "NONE" | "DAILY" | "WEEKLY" | "MONTHLY"; periodStart: Date },
) =>
  client
    .insert(itemPurchaseCounter)
    .values({
      userId: uid,
      itemId: iid,
      period: allowance.period,
      periodStart: allowance.periodStart,
      quantity: 0,
    })
    .onDuplicateKeyUpdate({
      set: { quantity: sql`${itemPurchaseCounter.quantity}` },
    });

/**
 * Build the `itemPurchaseCounter` update for `buy`, setting `quantity`, including
 * predicates on `userId`, `itemId`, `period`.
 */
export const updateItemPurchaseCounterForBuy = (
  client: Pick<DrizzleClient, "update">,
  input: { stack: number },
  uid: string,
  iid: string,
  allowance: {
    period: "NONE" | "DAILY" | "WEEKLY" | "MONTHLY";
    periodStart: Date;
    limit: number;
  },
) =>
  client
    .update(itemPurchaseCounter)
    .set({
      quantity: sql`${itemPurchaseCounter.quantity} + ${input.stack}`,
    })
    .where(
      and(
        eq(itemPurchaseCounter.userId, uid),
        eq(itemPurchaseCounter.itemId, iid),
        eq(itemPurchaseCounter.period, allowance.period),
        eq(itemPurchaseCounter.periodStart, allowance.periodStart),
        lte(itemPurchaseCounter.quantity, allowance.limit - input.stack),
      ),
    );

const ITEM_SLOTS = ItemSlots.filter((slot) => slot.startsWith("ITEM_"));

/**
 * Whether `added` more battle pouch items fit beside those worn apart from the `changed`
 * rows. Checked as the write happens: two equips into different free slots each pass the
 * check made on their own read.
 */
const pouchHasRoom = (userId: string, changed: string[], added: number) =>
  added === 0
    ? undefined
    : sql`EXISTS (
        SELECT 1 FROM (
          SELECT COUNT(*) AS worn FROM ${userItem}
          INNER JOIN ${item} ON ${eq(item.id, userItem.itemId)}
          WHERE ${and(
            eq(userItem.userId, userId),
            gt(userItem.quantity, 0),
            inArray(userItem.equipped, ITEM_SLOTS),
            ne(item.itemType, "ACCESSORY"),
            eq(item.hidden, false),
            notInArray(userItem.id, changed),
          )}
        ) AS pouch
        WHERE pouch.worn + ${added} <= ${BATTLE_POUCH_SIZE}
      )`;

/**
 * Build the `userItem` update that puts a pouch item just bought in the backpack when an
 * equip committed since the purchase was read has filled the battle pouch.
 */
export const updateUserItemForFullPouch = (
  client: Pick<DrizzleClient, "update">,
  userId: string,
  userItemId: string,
) =>
  client
    .update(userItem)
    .set({ equipped: "NONE" })
    .where(
      and(
        eq(userItem.id, userItemId),
        eq(userItem.userId, userId),
        sql`NOT ${pouchHasRoom(userId, [userItemId], 1)}`,
      ),
    );

/**
 * Build the `userItem` update for `autoEquipOptimal`, setting each assigned row's
 * `equipped` slot in one statement. A row is written only while it is still unequipped,
 * available at `now`, its slot is still empty and no hunting battle owns the inventory, so
 * each row counts in `rowsAffected` only when its slot was saved. Nothing is written once
 * the `pouchItems` among them no longer fit the battle pouch.
 */
export const updateUserItemForAutoEquipOptimal = (
  client: Pick<DrizzleClient, "update" | "select">,
  assignments: { slot: ItemSlot; userItemId: string }[],
  user: { userId: string },
  now: Date,
  pouchItems: number,
) => {
  const assignedSlot = sql`(case ${sql.join(
    assignments.map((a) => sql`when ${userItem.id} = ${a.userItemId} then ${a.slot}`),
    sql` `,
  )} else ${userItem.equipped} end)`;
  return client
    .update(userItem)
    .set({ equipped: assignedSlot })
    .where(
      and(
        inArray(
          userItem.id,
          assignments.map((a) => a.userItemId),
        ),
        eq(userItem.userId, user.userId),
        eq(userItem.equipped, "NONE"),
        gt(userItem.quantity, 0),
        or(
          ...assignments.map((a) =>
            and(
              eq(userItem.id, a.userItemId),
              userItemAvailableAt(client, a.userItemId, now),
            ),
          ),
        ),
        // MySQL reads the updated table in a subquery only through a materialized derived
        // table; DISTINCT keeps it from being merged. It is built before this statement's
        // own writes, so rows assigned together never block each other.
        sql`NOT EXISTS (SELECT 1 FROM (SELECT DISTINCT ${userItem.equipped} AS slot FROM ${userItem}
          WHERE ${and(
            eq(userItem.userId, user.userId),
            gt(userItem.quantity, 0),
            ne(userItem.equipped, "NONE"),
          )}) AS occupied WHERE occupied.slot = ${assignedSlot})`,
        pouchHasRoom(
          user.userId,
          assignments.map((a) => a.userItemId),
          pouchItems,
        ),
        hasNoHuntingBattle(user.userId),
      ),
    );
};

/**
 * Whether a user item can be equipped at `now`: not stored at home, not in an auction,
 * done crafting and without an imbuement still in progress.
 */
export const userItemAvailableAt = (
  client: Pick<DrizzleClient, "select">,
  userItemId: string,
  now: Date,
) =>
  and(
    eq(userItem.storedAtHome, false),
    eq(userItem.isInAuction, false),
    or(isNull(userItem.craftingFinishedAt), lte(userItem.craftingFinishedAt, now)),
    notExists(
      client
        .select({ one: sql`1` })
        .from(userItemImbuement)
        .where(
          and(
            eq(userItemImbuement.userItemId, userItemId),
            gt(userItemImbuement.craftingFinishedAt, now),
          ),
        ),
    ),
  );

/** Build the `itemLoadout` insert for `insertMissing`, updating duplicate keys. */
export const insertItemLoadoutForInsertMissing = (
  client: Pick<DrizzleClient, "insert">,
  rows: import("@/drizzle/schema").ItemLoadout[],
) =>
  client
    .insert(itemLoadout)
    .values(rows)
    .onDuplicateKeyUpdate({ set: { id: sql`id` } });

/**
 * Build the `userData` update for `writeDefaultPointer`, setting `itemLoadout`, using
 * predicates on `userId` and `itemLoadout`.
 */
export const updateUserDataForWriteDefaultPointer = (
  client: Pick<DrizzleClient, "update">,
  id: string,
  ctx: { userId: string },
) =>
  client
    .update(userData)
    .set({ itemLoadout: id })
    .where(and(eq(userData.userId, ctx.userId), isNull(userData.itemLoadout)));

/** Build the `itemLoadout` update for `setLoadoutHotkeys`, using predicates on `id` and `userId`. */
export const updateItemLoadoutForSetLoadoutHotkeys = (
  client: Pick<DrizzleClient, "update">,
  input: { id: string; hotkeys: Record<string, string> },
  ctx: { userId: string },
) =>
  client
    .update(itemLoadout)
    .set({ hotkeys: input.hotkeys })
    .where(and(eq(itemLoadout.id, input.id), eq(itemLoadout.userId, ctx.userId)));

/** Build the `itemLoadout` update for `renameLoadout`, setting `name`, using predicates on `id` and `userId`. */
export const updateItemLoadoutForRenameLoadout = (
  client: Pick<DrizzleClient, "update">,
  name: string,
  input: { id: string },
  ctx: { userId: string },
) =>
  client
    .update(itemLoadout)
    .set({ name })
    .where(and(eq(itemLoadout.id, input.id), eq(itemLoadout.userId, ctx.userId)));

/** Build the `itemLoadout` lookup for `renameLoadout`, selecting only `id`, using predicates on `id` and `userId`. */
export const findItemLoadoutForRenameLoadout = (
  client: Pick<DrizzleClient, "query">,
  input: { id: string },
  ctx: { userId: string },
) =>
  client.query.itemLoadout.findFirst({
    columns: { id: true },
    where: and(eq(itemLoadout.id, input.id), eq(itemLoadout.userId, ctx.userId)),
  });

/** Build the `petSpecies` listing for `fetchRewardPetSpecies`, using predicates on `id`. */
export const listPetSpeciesForFetchRewardPetSpecies = (
  client: Pick<DrizzleClient, "query">,
  ids: string[],
) => client.query.petSpecies.findMany({ where: inArray(petSpecies.id, ids) });

/**
 * Build the `userItem` update for `selectItemLoadout`, setting `equipped` and
 * `updatedAt`, using predicates on `userId` and `quantity`.
 */
export const updateUserItemForSelectItemLoadout = (
  client: Pick<DrizzleClient, "update">,
  equipped: ItemSlot | SQL,
  user: { userId: string },
) =>
  client
    .update(userItem)
    .set({
      equipped,
      // Even an unchanged loadout must acknowledge the hunting guard.
      updatedAt: nextSnapshotSql(userItem.updatedAt),
    })
    .where(
      and(
        eq(userItem.userId, user.userId),
        gt(userItem.quantity, 0),
        hasNoHuntingBattle(user.userId),
      ),
    );

/** Build the `userData` update for `selectItemLoadout`, setting `itemLoadout`, using predicates on `userId`. */
export const updateUserDataForSelectItemLoadout = (
  client: Pick<DrizzleClient, "update">,
  loadout: { id: string },
  user: { userId: string },
) =>
  client
    .update(userData)
    .set({ itemLoadout: loadout.id })
    .where(eq(userData.userId, user.userId));

/** Build the `userItem` selection for `selectItemLoadout`, using predicates on `userId` and `id`. */
export const selectUserItemForSelectItemLoadout = (
  client: Pick<DrizzleClient, "select">,
  user: { userId: string },
  assignmentIds: string[],
) =>
  client
    .select({
      id: userItem.id,
      equipped: userItem.equipped,
      quantity: userItem.quantity,
      durability: userItem.durability,
      level: userItem.level,
      experience: userItem.experience,
    })
    .from(userItem)
    .where(and(eq(userItem.userId, user.userId), inArray(userItem.id, assignmentIds)));

/** Build the `userItem` selection for `getItemRelations`, using predicates on `itemId`, `equipped`, `isAi`. */
export const selectUserItemForGetItemRelations = (
  client: Pick<DrizzleClient, "select">,
  itemId: string,
) =>
  client
    .select({ id: userData.userId, name: userData.username })
    .from(userItem)
    .innerJoin(userData, eq(userItem.userId, userData.userId))
    .where(
      and(
        eq(userItem.itemId, itemId),
        ne(userItem.equipped, "NONE"),
        eq(userData.isAi, true),
      ),
    );

/** Build the `quest` listing for `getItemRelations`, selecting `id`, `name` and `hidden`, using predicates on `content`. */
export const listQuestForGetItemRelations = (
  client: Pick<DrizzleClient, "query">,
  itemId: string,
) =>
  client.query.quest.findMany({
    columns: { id: true, name: true, hidden: true },
    where: sql`(
        JSON_SEARCH(${quest.content}, 'one', ${itemId}, NULL, '$.reward.reward_items[*].ids[*]') IS NOT NULL
        OR JSON_SEARCH(${quest.content}, 'one', ${itemId}, NULL, '$.reward.reward_hunter_items_ids[*]') IS NOT NULL
        OR JSON_SEARCH(${quest.content}, 'one', ${itemId}, NULL, '$.reward.reward_gathering_items_ids[*]') IS NOT NULL
        OR JSON_SEARCH(${quest.content}, 'one', ${itemId}, NULL, '$.objectives[*].collectItemIds[*]') IS NOT NULL
        OR JSON_SEARCH(${quest.content}, 'one', ${itemId}, NULL, '$.objectives[*].deliverItemIds[*]') IS NOT NULL
        OR JSON_SEARCH(${quest.content}, 'one', ${itemId}, NULL, '$.objectives[*].reward_items[*].ids[*]') IS NOT NULL
        OR JSON_SEARCH(${quest.content}, 'one', ${itemId}, NULL, '$.objectives[*].reward_hunter_items_ids[*]') IS NOT NULL
        OR JSON_SEARCH(${quest.content}, 'one', ${itemId}, NULL, '$.objectives[*].reward_gathering_items_ids[*]') IS NOT NULL
      )`,
  });

/**
 * Load the row `toggleEquip` targets, including a merge-claimed stack, so stale claim
 * recovery applies to it as it does to the full inventory.
 */
export const listUserItemForToggleEquip = (
  client: Pick<DrizzleClient, "query">,
  userId: string,
  userItemId: string,
) =>
  client.query.userItem.findMany({
    where: and(eq(userItem.userId, userId), eq(userItem.id, userItemId)),
    with: { item: true, imbuements: { with: { item: true } } },
  });

/**
 * Load inventory with its selected variant and item revisions; `fetchUserItems` attaches
 * the cached definitions. This lean query omits the full variant catalogue.
 */
export const listUserItemForFetchUserItems = (
  client: Pick<DrizzleClient, "query">,
  userId: string,
) => findUserItems(client, userId, itemRevisionRelation);

/** Load inventory with joined item definitions when a concurrent edit prevents hydration. */
export const listUserItemWithDefinitionsForFetchUserItems = (
  client: Pick<DrizzleClient, "query">,
  userId: string,
) => findUserItems(client, userId, itemDefinitionRelation);

/**
 * Load every variant choice with item revisions; appearance and portrait resolvers select
 * from this list by activeVariantId.
 */
export const listUserItemForFetchUserItemsWithVariants = (
  client: Pick<DrizzleClient, "query">,
  userId: string,
) => findUserItemsWithVariants(client, userId, itemRevisionRelation);

/** Load every variant choice with joined item definitions; see `listUserItemWithDefinitionsForFetchUserItems`. */
export const listUserItemWithDefinitionsForFetchUserItemsWithVariants = (
  client: Pick<DrizzleClient, "query">,
  userId: string,
) => findUserItemsWithVariants(client, userId, itemDefinitionRelation);

/** Build the `item` selection of complete definitions and their revisions for `itemDefinitions`. */
export const selectItemDefinitions = (
  client: Pick<DrizzleClient, "select">,
  itemIds: string[],
) =>
  client
    .select({ definition: item, revision: itemRevisionSql() })
    .from(item)
    .where(inArray(item.id, itemIds));

const itemRevisionSql = revisionSql(item);
/** Item rows are cached whole, so inventory reads take only their id and content hash. */
const itemRevisionRelation = {
  columns: { id: true },
  extras: (table: (typeof item)["_"]["columns"]) => ({
    revision: itemRevisionSql(table).as("revision"),
  }),
} as const;
const itemDefinitionRelation = {} as const;

const findUserItems = <
  ItemRelation extends typeof itemRevisionRelation | typeof itemDefinitionRelation,
>(
  client: Pick<DrizzleClient, "query">,
  userId: string,
  itemRelation: ItemRelation,
) =>
  client.query.userItem.findMany({
    where: eq(userItem.userId, userId),
    with: {
      item: itemRelation,
      activeVariant: true,
      imbuements: { with: { item: itemRelation } },
    },
  });

const findUserItemsWithVariants = <
  ItemRelation extends typeof itemRevisionRelation | typeof itemDefinitionRelation,
>(
  client: Pick<DrizzleClient, "query">,
  userId: string,
  itemRelation: ItemRelation,
) =>
  client.query.userItem.findMany({
    where: eq(userItem.userId, userId),
    with: {
      item: {
        ...itemRelation,
        with: { variants: { orderBy: (v, { asc }) => [asc(v.order)] } },
      },
      imbuements: { with: { item: itemRelation } },
    },
  });

/** Swap equipment only while every source row and destination slot still match the plan. */
export const updateUserItemForToggleEquipItem = (
  client: Pick<DrizzleClient, "update">,
  changes: { id: string; equipped: ItemSlot; beforeEquipped: ItemSlot }[],
  user: { userId: string },
  pouchItems: number,
) => {
  const changedRows = inArray(
    userItem.id,
    changes.map((change) => change.id),
  );
  const destinations = changes
    .map((change) => change.equipped)
    .filter((slot) => slot !== "NONE");
  const owned = and(eq(userItem.userId, user.userId), gt(userItem.quantity, 0));
  const matches = inArray(
    sql`(${userItem.id}, ${userItem.equipped})`,
    changes.map(({ id, beforeEquipped }) => sql`(${id}, ${beforeEquipped})`),
  );
  return client
    .update(userItem)
    .set({
      equipped: sql`CASE ${userItem.id} ${sql.join(
        changes.map((change) => sql`WHEN ${change.id} THEN ${change.equipped}`),
        sql.raw(" "),
      )} ELSE ${userItem.equipped} END`,
      updatedAt: nextSnapshotSql(userItem.updatedAt),
    })
    .where(
      and(
        changedRows,
        owned,
        // Materialize the whole swap before either row moves. Counting destination
        // occupants also catches a concurrent equip into an empty slot.
        sql`EXISTS (
          SELECT 1 FROM (
            SELECT COUNT(*) AS total, SUM(${matches}) AS matched FROM ${userItem}
            WHERE ${and(owned, or(changedRows, inArray(userItem.equipped, destinations)))}
          ) AS gear
          WHERE gear.total = ${changes.length} AND gear.matched = gear.total
        )`,
        pouchHasRoom(
          user.userId,
          changes.map((change) => change.id),
          pouchItems,
        ),
        hasNoHuntingBattle(user.userId),
      ),
    );
};

/** Build the `userItem` lookup for `splitItemStack`, using predicates on `id`, `userId`, `quantity`. */
export const findUserItemForSplitItemStack = (
  client: Pick<DrizzleClient, "query">,
  userItemId: string,
  userId: string,
) =>
  client.query.userItem.findFirst({
    where: and(
      eq(userItem.id, userItemId),
      eq(userItem.userId, userId),
      gt(userItem.quantity, 0),
    ),
    with: { item: true, imbuements: true },
  });

/** Claim the split quantity only while the favorite flag inherited by both halves still matches. */
export const updateUserItemForSplitItemStack = (
  client: Pick<DrizzleClient, "update">,
  quantityToKeep: number,
  userItemId: string,
  userId: string,
  currentUserItem: {
    quantity: number;
    equipped: "NONE";
    storedAtHome: boolean;
    isFavorite: boolean;
  },
) =>
  client
    .update(userItem)
    .set({ quantity: quantityToKeep })
    .where(
      and(
        eq(userItem.id, userItemId),
        eq(userItem.userId, userId),
        eq(userItem.quantity, currentUserItem.quantity),
        eq(userItem.isFavorite, currentUserItem.isFavorite),
        isNull(userItem.fortification),
        gt(userItem.quantity, 0),
        eq(userItem.isInAuction, false),
        eq(userItem.equipped, currentUserItem.equipped),
        eq(userItem.storedAtHome, currentUserItem.storedAtHome),
      ),
    );

/** Build the `userItem` insert for `splitItemStack`. */
export const insertUserItemForSplitItemStack = (
  client: Pick<DrizzleClient, "insert">,
  newUserItemId: string,
  currentUserItem: {
    userId: string;
    itemId: string;
    level: number;
    experience: number;
    durability: number;
    storedAtHome: false | true;
    activeVariantId: null | string;
    craftingFinishedAt: null | Date;
    dropChancePerc: number;
    receivedAt: Date;
    isFavorite?: boolean;
  },
  quantityToSplit: number,
) =>
  client.insert(userItem).values({
    id: newUserItemId,
    // Both halves of a starred stack stay starred.
    isFavorite: currentUserItem.isFavorite ?? false,
    userId: currentUserItem.userId,
    itemId: currentUserItem.itemId,
    quantity: quantityToSplit,
    // A stack shares one ownership progression; both halves keep it.
    level: currentUserItem.level,
    experience: currentUserItem.experience,
    durability: currentUserItem.durability,
    equipped: "NONE",
    storedAtHome: currentUserItem.storedAtHome,
    isInAuction: false,
    // Carry the selected cosmetic onto the split-off stack so splitting does
    // not silently drop the active variant.
    activeVariantId: currentUserItem.activeVariantId,
    craftingFinishedAt: currentUserItem.craftingFinishedAt,
    dropChancePerc: currentUserItem.dropChancePerc,
    // Splitting gives the player nothing new.
    receivedAt: currentUserItem.receivedAt,
    createdAt: new Date(),
    updatedAt: new Date(),
  });

/** Build the `userItem` lookup for `splitItemStack`, selecting only `id`, using predicates on `id`. */
export const findUserItemForSplitItemStack2 = (
  client: Pick<DrizzleClient, "query">,
  newUserItemId: string,
) =>
  client.query.userItem.findFirst({
    where: eq(userItem.id, newUserItemId),
    columns: { id: true },
  });

/** Build the `userItem` update for `splitItemStack`, setting `quantity`, using predicates on `id`, `userId`, `quantity`. */
export const updateUserItemForSplitItemStack2 = (
  client: Pick<DrizzleClient, "update">,
  currentUserItem: { quantity: number },
  userItemId: string,
  userId: string,
  quantityToKeep: number,
) =>
  client
    .update(userItem)
    .set({ quantity: currentUserItem.quantity })
    .where(
      and(
        eq(userItem.id, userItemId),
        eq(userItem.userId, userId),
        eq(userItem.quantity, quantityToKeep),
      ),
    );

/**
 * Build the `userItem` update for `tryRepairUserItemDurability`, setting `durability`,
 * including predicates on `id`, `userId`, `storedAtHome`.
 */
export const updateUserItemForTryRepairUserItemDurability = (
  client: Pick<DrizzleClient, "update">,
  newDurability: number,
  target: RepairTarget,
  userId: string,
) =>
  client
    .update(userItem)
    .set({ durability: newDurability })
    .where(repairableUserItemGuard(target, userId));

/**
 * Restore one carried item's durability and debit its repair cost in one joined statement,
 * so a changed item or balance leaves both rows unchanged. Zero affected rows means a guard
 * failed.
 */
export const repairUserItemAtomically = (
  client: Pick<DrizzleClient, "execute">,
  newDurability: number,
  target: RepairTarget,
  cost: number,
  userId: string,
  readiness?: ActionReadinessWrite,
) =>
  client.execute(sql`
    UPDATE ${userItem}
    INNER JOIN ${userData} ON ${userData.userId} = ${userItem.userId}
    SET ${actionReadinessSqlSet(readiness, [])}
        ${userItem.durability} = ${newDurability},
        ${userData.money} = ${userData.money} - ${cost}
    WHERE ${and(
      repairableUserItemGuard(target, userId),
      gte(userData.money, cost),
      readiness?.where,
    )}
  `);

/** Match a carried, unlisted item outside a hunting battle at its loaded repair baseline. */
const repairableUserItemGuard = (target: RepairTarget, userId: string) =>
  and(
    eq(userItem.id, target.id),
    eq(userItem.userId, userId),
    eq(userItem.storedAtHome, false),
    eq(userItem.isInAuction, false),
    eq(userItem.quantity, target.quantity),
    eq(userItem.equipped, target.equipped),
    eq(userItem.level, target.level),
    eq(userItem.experience, target.experience),
    eq(userItem.durability, target.durability),
    hasNoHuntingBattle(userId),
  );

type RepairTarget = Pick<
  UserItem,
  "id" | "quantity" | "equipped" | "level" | "experience" | "durability"
>;

/** Build the `userData` selection for `executeMergeStacksForItemBucket`, using predicates on `userId` and `status`. */
export const selectUserDataForExecuteMergeStacksForItemBucket = (
  client: Pick<DrizzleClient, "select">,
  userId: string,
  ownerWhere?: SQL,
) =>
  client
    .select({ one: sql`1` })
    .from(userData)
    .where(
      and(eq(userData.userId, userId), ownerWhere ?? eq(userData.status, "AWAKE")),
    );

/**
 * Build the `userItem` update for `restoreOriginalQuantities`, setting `quantity` and
 * `receivedAt` and `isFavorite` back, including predicates on `userId`, `updatedAt`, `id`. It matches rows
 * still holding the claim and, given `publishTargets`, rows already at their published target.
 */
export const updateUserItemForRestoreOriginalQuantities = (
  client: Pick<DrizzleClient, "update">,
  sortedItems: UserItemMergeBucketRow[],
  userId: string,
  claimedAt: Date,
  publishTargets?: Pick<
    import("@/drizzle/schema").CraftingRequirement,
    "id" | "quantity"
  >[],
) =>
  client
    .update(userItem)
    .set({
      quantity: userItemMergeQuantityCase(
        sortedItems.map((item) => ({ id: item.id, quantity: item.quantity })),
      ),
      receivedAt: userItemReceivedAtCase(sortedItems),
      isFavorite: userItemFavoriteCase(sortedItems),
    })
    .where(
      and(
        eq(userItem.userId, userId),
        eq(userItem.updatedAt, claimedAt),
        or(
          ...sortedItems.map((item, index) =>
            and(
              eq(userItem.id, item.id),
              publishTargets
                ? or(
                    eq(userItem.quantity, -item.quantity),
                    eq(userItem.quantity, publishTargets[index]?.quantity ?? 0),
                  )
                : eq(userItem.quantity, -item.quantity),
            ),
          ),
        ),
      ),
    );

/**
 * Build the `userItem` update for `executeMergeStacksForItemBucket`, setting
 * `quantity` and `updatedAt`, using predicates on `quantity`.
 */
export const updateUserItemForExecuteMergeStacksForItemBucket = (
  client: Pick<DrizzleClient, "update">,
  sortedItems: UserItemMergeBucketRow[],
  claimedAt: Date,
  awakeOwner: SQL<unknown>,

  userId: string,
) =>
  client
    .update(userItem)
    .set({
      quantity: userItemMergeQuantityCase(
        sortedItems.map((item) => ({ id: item.id, quantity: -item.quantity })),
      ),
      updatedAt: claimedAt,
    })
    .where(
      and(
        awakeOwner,
        or(
          ...sortedItems.map((item) => mergeStackRowGuard(userId, item, item.quantity)),
        ),
      ),
    );

/**
 * Build the `userItem` update for `executeMergeStacksForItemBucket`, setting `quantity` and,
 * for targets that carry them, `receivedAt` and `isFavorite`, using predicates on `quantity`.
 */
export const updateUserItemForExecuteMergeStacksForItemBucket2 = (
  client: Pick<DrizzleClient, "update">,
  publishTargets: {
    id: string;
    quantity: number;
    receivedAt?: Date;
    isFavorite?: boolean;
  }[],
  awakeOwner: SQL<unknown>,
  sortedItems: UserItemMergeBucketRow[],

  userId: string,
) => {
  const receipts = publishTargets.flatMap((target) =>
    target.receivedAt ? [{ id: target.id, receivedAt: target.receivedAt }] : [],
  );
  const stars = publishTargets.flatMap(({ id, isFavorite }) =>
    isFavorite === undefined ? [] : [{ id, isFavorite }],
  );
  return client
    .update(userItem)
    .set({
      quantity: userItemMergeQuantityCase(publishTargets),
      ...(receipts.length > 0 ? { receivedAt: userItemReceivedAtCase(receipts) } : {}),
      ...(stars.length > 0 ? { isFavorite: userItemFavoriteCase(stars) } : {}),
    })
    .where(
      and(
        awakeOwner,
        or(
          ...sortedItems.map((item) =>
            mergeStackRowGuard(userId, item, -item.quantity),
          ),
        ),
      ),
    );
};

/** Per-row receipt times for a merge publish or restore; other rows keep theirs. */
const userItemReceivedAtCase = (rows: { id: string; receivedAt: Date }[]) =>
  sql<Date>`CASE ${userItem.id} ${sql.join(
    rows.map((row) => sql`WHEN ${row.id} THEN ${row.receivedAt}`),
    sql.raw(" "),
  )} ELSE ${userItem.receivedAt} END`;

/** Per-row stars for a merge publish or restore; other rows keep theirs. */
const userItemFavoriteCase = (rows: { id: string; isFavorite: boolean }[]) =>
  sql<boolean>`CASE ${userItem.id} ${sql.join(
    rows.map((row) => sql`WHEN ${row.id} THEN ${row.isFavorite}`),
    sql.raw(" "),
  )} ELSE ${userItem.isFavorite} END`;

/**
 * Build the `userItem` deletion for `executeMergeStacksForItemBucket`, including
 * predicates on `userId`, `id`, `quantity`.
 */
export const deleteUserItemForExecuteMergeStacksForItemBucket = (
  client: Pick<DrizzleClient, "delete">,
  userId: string,
  itemsToDelete: UserItemMergeBucketRow[],
  claimedAt: Date,
) =>
  client.delete(userItem).where(
    and(
      eq(userItem.userId, userId),
      inArray(
        userItem.id,
        itemsToDelete.map((item) => item.id),
      ),
      eq(userItem.quantity, 0),
      eq(userItem.updatedAt, claimedAt),
    ),
  );

/** Build the `userItem` listing for `executeMergeStacksForItem`, including predicates on `userId`, `itemId`, `quantity`. */
export const listUserItemForExecuteMergeStacksForItem = (
  client: Pick<DrizzleClient, "query">,
  userId: string,
  itemId: string,
) =>
  client.query.userItem.findMany({
    where: and(
      eq(userItem.userId, userId),
      eq(userItem.itemId, itemId),
      gt(userItem.quantity, 0),
      eq(userItem.storedAtHome, false),
      eq(userItem.isInAuction, false),
    ),
    with: { imbuements: true },
  });

/** Stack size of a row's item, as `getEffectiveStackSize` reads it, in SQL. */
const effectiveStackSizeSql = (itemId: SQL | AnyMySqlColumn) =>
  sql`(SELECT CASE WHEN ${item.canStack} THEN GREATEST(${item.stackSize}, 1) ELSE 1 END FROM ${item} WHERE ${item.id} = ${itemId})`;

/** Battle settlement writes absolute quantities for its items, so their stacks wait for it. */
export const hasNoBattleWhere = (userId: string) =>
  sql`NOT EXISTS (SELECT 1 FROM ${userData} WHERE ${userData.userId} = ${userId} AND ${userData.battleId} IS NOT NULL)`;

/**
 * Backpack stacks a fresh row of the same item may join: the carried, unequipped, non-auction
 * stacks the Merge button would combine with it (no variant, no imbuement, not mid-craft,
 * level 1 unless consumable; see `getItemStackMergeBucketKey`), still at full durability.
 * Positive quantities skip rows claimed or emptied by a running merge.
 */
const joinableUserItemWhere = (userId: string, now: Date) =>
  and(
    eq(userItem.userId, userId),
    eq(userItem.storedAtHome, false),
    eq(userItem.equipped, "NONE"),
    eq(userItem.isInAuction, false),
    isNull(userItem.activeVariantId),
    isNull(userItem.fortification),
    gt(userItem.quantity, 0),
    eq(userItem.durability, DURABILITY_MAX_DEFAULT),
    or(isNull(userItem.craftingFinishedAt), lte(userItem.craftingFinishedAt, now)),
    or(
      eq(userItem.level, 1),
      sql`EXISTS (SELECT 1 FROM ${item} WHERE ${item.id} = ${userItem.itemId} AND ${item.itemType} = ${"CONSUMABLE"})`,
    ),
    sql`NOT EXISTS (SELECT 1 FROM ${userItemImbuement} WHERE ${userItemImbuement.userItemId} = ${userItem.id})`,
  );

/**
 * Joinable stacks outside a battle: nothing joins while the owner is in one, whose settlement
 * writes battle quantities back to its rows.
 */
const grantableUserItemWhere = (userId: string, now: Date) =>
  and(joinableUserItemWhere(userId, now), hasNoBattleWhere(userId));

/**
 * Build the listing of each granted item's stack settings with the backpack stacks it may
 * join; an item without such a stack is listed once with a null stack.
 */
export const listItemForGrantUserItems = (
  client: Pick<DrizzleClient, "select">,
  userId: string,
  itemIds: string[],
  now: Date,
) =>
  client
    .select({
      itemId: item.id,
      canStack: item.canStack,
      stackSize: item.stackSize,
      trackHistory: item.trackHistory,
      stackId: userItem.id,
      quantity: userItem.quantity,
    })
    .from(item)
    .leftJoin(
      userItem,
      and(eq(userItem.itemId, item.id), grantableUserItemWhere(userId, now)),
    )
    .where(inArray(item.id, itemIds));

/**
 * Build the top-up adding granted items to one listed stack. The stack is re-checked against
 * the granted item, listing rules, the quantity it was listed with and stack size, so an
 * evolved stack cannot change the reward and the stack holds the listed quantity plus it.
 */
export const updateUserItemForGrantUserItems = (
  client: Pick<DrizzleClient, "update">,
  userId: string,
  itemId: string,
  stack: { id: string; quantity: number },
  quantity: number,
  now: Date,
) =>
  client
    .update(userItem)
    .set({
      quantity: sql`${userItem.quantity} + ${quantity}`,
      receivedAt: now,
      updatedAt: nextSnapshotSql(userItem.updatedAt),
    })
    .where(
      and(
        eq(userItem.id, stack.id),
        eq(userItem.itemId, itemId),
        eq(userItem.quantity, stack.quantity),
        grantableUserItemWhere(userId, now),
        sql`${userItem.quantity} + ${quantity} <= ${effectiveStackSizeSql(userItem.itemId)}`,
      ),
    );

/**
 * Build the top-up adding dropped units of one item to the fullest joinable backpack stack
 * with room for them. Settlement runs while the owner is still in that battle, so the
 * stacks it writes back are excluded by ID instead of waiting for the battle to end.
 */
export const updateUserItemForBattleDrop = (
  client: Pick<DrizzleClient, "update">,
  userId: string,
  itemId: string,
  quantity: number,
  battleUserItemIds: string[],
  now: Date,
) =>
  client
    .update(userItem)
    .set({
      quantity: sql`${userItem.quantity} + ${quantity}`,
      receivedAt: now,
      updatedAt: nextSnapshotSql(userItem.updatedAt),
    })
    .where(
      and(
        eq(userItem.itemId, itemId),
        joinableUserItemWhere(userId, now),
        battleUserItemIds.length > 0
          ? notInArray(userItem.id, battleUserItemIds)
          : undefined,
        sql`${userItem.quantity} + ${quantity} <= ${effectiveStackSizeSql(userItem.itemId)}`,
      ),
    )
    .orderBy(desc(userItem.quantity), asc(userItem.id))
    .limit(1);

/** Build insertion of caller-prepared inventory rows. */
export const insertUserItems = (
  client: Pick<DrizzleClient, "insert">,
  craftingItemValues: (typeof userItem.$inferInsert)[],
) => client.insert(userItem).values(craftingItemValues);

/** Build the `item` listing, using predicates on `id`. */
export const listItemsByIds = (
  client: Pick<DrizzleClient, "query">,
  itemIds: string[],
) => client.query.item.findMany({ where: inArray(item.id, itemIds) });

/** Build the `userItem` deletion, using predicates on `id` and `quantity`. */
export const deleteUserItemsWithPositiveQuantity = (
  client: Pick<DrizzleClient, "delete">,
  deleteItems: string[],
) =>
  client
    .delete(userItem)
    .where(and(inArray(userItem.id, deleteItems), gt(userItem.quantity, 0)));

/** Build the `actionLog` insert for `commitCacheConsumption`. */
export const insertActionLogForCommitCacheConsumption = (
  client: Pick<DrizzleClient, "insert">,
  receiptId: string,
  userId: string,
  itemId: string,
  relatedMsg: string,
) =>
  client.insert(actionLog).ignore().values({
    id: receiptId,
    userId,
    tableName: "userItem",
    relatedId: itemId,
    relatedMsg,
    changes: [],
  });

/** Build the `actionLog` deletion for `commitCacheConsumption`, using predicates on `id`. */
export const deleteActionLogForCommitCacheConsumption = (
  client: Pick<DrizzleClient, "delete">,
  receiptId: string,
) => client.delete(actionLog).where(eq(actionLog.id, receiptId));

/** Build the `actionLog` update for `commitCacheConsumption`, setting `changes`, using predicates on `id`. */
export const updateActionLogForCommitCacheConsumption = (
  client: Pick<DrizzleClient, "update">,
  userItemId: string,
  response: z.infer<typeof cacheConsumptionResponseSchema>,
  selections: unknown,
  receiptId: string,
) =>
  client
    .update(actionLog)
    // ActionLog readers expect string arrays; the receipt retains its structured payload as JSON.
    .set({ changes: [JSON.stringify({ userItemId, response, selections })] })
    .where(eq(actionLog.id, receiptId));

/** Execute the database statement for `settleCookingExperience`. */
export const executeRowsForSettleCookingExperience = (
  client: Pick<DrizzleClient, "execute">,
  job: { experience: number; id: string },
  userId: string,
  now: Date,
) =>
  client.execute(sql`
          UPDATE ${userData}
          INNER JOIN ${userCookingJob} ON ${userCookingJob.userId} = ${userData.userId}
          SET ${userData.cookingExperience} = ${userData.cookingExperience} + ${job.experience},
              ${userData.updatedAt} = ${nextSnapshotSql(userData.updatedAt)},
              ${userCookingJob.experience} = 0
          WHERE ${userData.userId} = ${userId}
            AND ${userCookingJob.id} = ${job.id}
            AND ${userCookingJob.userId} = ${userId}
            AND ${userCookingJob.finishesAt} <= ${now}
            AND ${userCookingJob.experience} = ${job.experience}
            AND ${userCookingJob.experience} > 0
        `);

/**
 * Build the `userCookingJob` deletion for `settleCookingExperience`, using predicates
 * on `userId`, `finishesAt`, `experience`.
 */
export const deleteUserCookingJobForSettleCookingExperience = (
  client: Pick<DrizzleClient, "delete">,
  userId: string,
  now: Date,
) =>
  client
    .delete(userCookingJob)
    .where(
      and(
        eq(userCookingJob.userId, userId),
        lte(userCookingJob.finishesAt, now),
        eq(userCookingJob.experience, 0),
      ),
    );

/** Build the `userRaidBuff` insert for `consumeMeal`, updating duplicate keys. */
export const insertUserRaidBuffForConsumeMeal = (
  client: Pick<DrizzleClient, "insert">,
  id: string,
  user: { userId: string },
  now: Date,
) =>
  client
    .insert(userRaidBuff)
    .values({
      id,
      userId: user.userId,
      itemId: null,
      questId: null,
      effects: [],
      expiresAt: now,
      createdAt: now,
    })
    .onDuplicateKeyUpdate({ set: { id: sql`id` } });

/** Execute the database statement for `consumeMeal`. */
export const executeConsumedForConsumeMeal = (
  client: Pick<DrizzleClient, "execute">,
  user: { updatedAt: Date; userId: string },
  now: Date,
  expectedQuantity: number,
  owned: {
    itemId: string;
    item: { effects: import("@/validators/combat").ZodAllTags[] };
    id: string;
  },
  expiresAt: Date,
  createdAt: Date,
  id: string,
  readiness?: ActionReadinessWrite,
) =>
  client.execute(sql`
      UPDATE ${userData}
      INNER JOIN ${userItem} ON ${userItem.userId} = ${userData.userId}
      INNER JOIN ${userRaidBuff} ON ${userRaidBuff.userId} = ${userData.userId}
      SET ${actionReadinessSqlSet(readiness, [])} ${userData.updatedAt} = ${getNextUserSnapshotAt(user.updatedAt, now)},
          ${userItem.quantity} = ${expectedQuantity - 1},
          ${userRaidBuff.itemId} = ${owned.itemId},
          ${userRaidBuff.questId} = NULL,
          ${userRaidBuff.effects} = ${JSON.stringify(owned.item.effects)},
          ${userRaidBuff.expiresAt} = ${expiresAt},
          ${userRaidBuff.createdAt} = ${createdAt}
      WHERE ${userData.userId} = ${user.userId}
        AND ${userData.updatedAt} = ${user.updatedAt}
        AND ${readiness?.where ?? eq(userData.status, "AWAKE")}
        AND ${userData.battleId} IS NULL
        AND ${userItem.id} = ${owned.id}
        AND ${userItem.userId} = ${user.userId}
        AND ${userItem.itemId} = ${owned.itemId}
        AND ${userItem.quantity} = ${expectedQuantity}
        AND ${userItem.quantity} > 0
        AND ${userItem.storedAtHome} = FALSE
        AND ${userItem.isInAuction} = FALSE
        AND ${userItem.equipped} = 'NONE'
        AND (${userItem.craftingFinishedAt} IS NULL OR ${userItem.craftingFinishedAt} <= ${now})
        AND ${userRaidBuff.id} = ${id}
        AND ${userRaidBuff.userId} = ${user.userId}
    `);

/** Match the loaded inventory bucket, quantity, receipt and star before claiming or publishing a merge. */
const mergeStackRowGuard = (
  userId: string,
  item: UserItemMergeBucketRow,
  quantity: number,
) =>
  and(
    eq(userItem.id, item.id),
    isNull(userItem.fortification),
    eq(userItem.userId, userId),
    eq(userItem.isInAuction, false),
    eq(userItem.quantity, quantity),
    eq(userItem.receivedAt, item.receivedAt),
    eq(userItem.isFavorite, item.isFavorite),
    eq(userItem.equipped, item.equipped),
    eq(userItem.storedAtHome, item.storedAtHome),
  );

/** List token-unlockable variant choices with parent item names for content authoring. */
export const listVariantNames = (client: Pick<DrizzleClient, "select">) =>
  client
    .select({
      id: itemVariant.id,
      name: sql<string>`concat(${item.name}, ": ", ${itemVariant.name})`,
    })
    .from(itemVariant)
    .innerJoin(item, eq(item.id, itemVariant.itemId))
    .where(eq(itemVariant.costType, "VARIANT_TOKEN"));

/** Debit a variant token and recover its owner together before delivering its unlock. */
export const consumeVariantTokenForAction = (
  client: Pick<DrizzleClient, "execute">,
  userId: string,
  token: { id: string; quantity: number; itemId: string },
  readiness: ActionReadiness,
) =>
  client.execute(sql`
  UPDATE ${userData}
  INNER JOIN ${userItem} ON ${eq(userItem.userId, userData.userId)}
  SET ${actionReadinessSqlSet(readiness, [])}
      ${userData.updatedAt} = ${getNextUserSnapshotAt(readiness.initial.updatedAt)},
      ${userItem.quantity} = ${token.quantity - 1}
  WHERE ${and(
    eq(userData.userId, userId),
    readiness.where ?? eq(userData.status, "AWAKE"),
    eq(userItem.id, token.id),
    eq(userItem.itemId, token.itemId),
    eq(userItem.quantity, token.quantity),
    gt(userItem.quantity, 0),
    eq(userItem.isInAuction, false),
    eq(userItem.storedAtHome, false),
    or(
      isNull(userItem.craftingFinishedAt),
      lte(userItem.craftingFinishedAt, new Date()),
    ),
    hasNoHuntingBattle(userId),
  )}
`);
