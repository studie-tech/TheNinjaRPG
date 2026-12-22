import { nextSnapshotSql } from "@/queries/concurrency";
import type { ActionReadinessWrite } from "@/server/utils/actionReadiness";
/**
 * Database access for occupation; authorization and transaction scopes stay in callers.
 */

import { and, asc, eq, exists, gt, inArray, isNull, ne, or, sql } from "drizzle-orm";
import { nanoid } from "nanoid";
import { MAP_WAKE_ISLAND_SECTOR } from "@/drizzle/constants";
import {
  craftingRequirement,
  item,
  userCookingJob,
  userCraftingRecipe,
  userData,
  userItem,
  userItemImbuement,
  userQueue,
} from "@/drizzle/schema";
import type { DrizzleClient } from "@/server/db";

const visibleCraftableItem = () =>
  and(eq(item.canBeCrafted, true), eq(item.hidden, false), ne(item.itemType, "MEAL"));

/** The public manual lists all visible crafts. A player's book includes only usable recipes. */
export const listItemForGetCraftableItems = (client: DrizzleClient, userId?: string) =>
  client.query.item.findMany({
    where:
      userId === undefined
        ? visibleCraftableItem()
        : availableRecipeFilter(client, userId),
    with: {
      craftingRequirements: {
        with: {
          requirementItem: { columns: { name: true, image: true, rarity: true } },
        },
      },
    },
  });

/** Build the `item` listing for `getCookingRecipes`, using predicates on `canBeCrafted`, `hidden`, `itemType`. */
export const listItemForGetCookingRecipes = (client: Pick<DrizzleClient, "query">) =>
  client.query.item.findMany({
    where: and(
      eq(item.canBeCrafted, true),
      eq(item.hidden, false),
      eq(item.itemType, "MEAL"),
    ),
    with: { craftingRequirements: { with: { requirementItem: true } } },
  });

/**
 * Build the `userData` update for `selectOccupation`, setting `occupation` and
 * `occupationSignupAt`, using predicates on `userId`, `occupation`,
 * `occupationSignupAt`.
 */
export const updateUserDataForSelectOccupation = (
  client: Pick<DrizzleClient, "update">,
  input: { occupation: "GATHERING" | "HUNTER" | "CRAFTING" },
  occupationSignupAt: Date,
  ctx: { userId: string },
  user: {
    occupation: null | "GATHERING" | "HUNTER" | "CRAFTING";
    occupationSignupAt: null | Date;
  },
) =>
  client
    .update(userData)
    .set({ occupation: input.occupation, occupationSignupAt })
    .where(
      and(
        eq(userData.userId, ctx.userId),
        user.occupation === null
          ? isNull(userData.occupation)
          : eq(userData.occupation, user.occupation),
        user.occupationSignupAt === null
          ? isNull(userData.occupationSignupAt)
          : eq(userData.occupationSignupAt, user.occupationSignupAt),
      ),
    );

/** Build the `userData` update for `craftItem`, including predicates on `userId`, `updatedAt`, `status`. */
export const updateUserDataForCraftItem = (
  client: Pick<DrizzleClient, "update">,
  user: { updatedAt: Date },
  expGain: number,
  questDataForDb: import("@/validators/objectives").QuestTrackerType[],
  ctx: { userId: string },
  updatedAt: Date,
  readiness?: ActionReadinessWrite,
) =>
  client
    .update(userData)
    .set({
      ...readiness?.set,
      updatedAt,
      craftingExperience: sql`${userData.craftingExperience} + ${expGain}`,
      questData: questDataForDb,
    })
    .where(
      and(
        eq(userData.userId, ctx.userId),
        eq(userData.updatedAt, user.updatedAt),
        readiness?.where ?? eq(userData.status, "AWAKE"),
        or(isNull(userData.sector), ne(userData.sector, MAP_WAKE_ISLAND_SECTOR)),
      ),
    );

/** Build the `userCookingJob` insert for `craftItem`. */
export const insertUserCookingJobForCraftItem = (
  client: Pick<DrizzleClient, "insert">,
  job: typeof userCookingJob.$inferInsert,
) => client.insert(userCookingJob).values(job);

/** Build the `userItem` update for `imbueItem`, setting `updatedAt`, including predicates on `id`, `userId`, `quantity`. */
export const updateUserItemForImbueItem = (
  client: Pick<DrizzleClient, "update">,
  input: { userItemId: string },
  ctx: { userId: string },
) =>
  client
    .update(userItem)
    .set({ updatedAt: nextSnapshotSql(userItem.updatedAt) })
    .where(
      and(
        eq(userItem.id, input.userItemId),
        eq(userItem.userId, ctx.userId),
        gt(userItem.quantity, 0),
        eq(userItem.isInAuction, false),
        eq(userItem.equipped, "NONE"),
        eq(userItem.storedAtHome, false),
      ),
    );

/** Build the `userItemImbuement` insert for `imbueItem`. */
export const insertUserItemImbuementForImbueItem = (
  client: Pick<DrizzleClient, "insert">,
  input: { userItemId: string },
  crystalItem: { id: string },
  finishTime: Date,
) =>
  client.insert(userItemImbuement).values({
    id: nanoid(),
    userItemId: input.userItemId,
    imbuementItemId: crystalItem.id,
    craftingFinishedAt: finishTime,
  });

/**
 * Build the `userData` update for `imbueItem`, setting `craftingExperience` and
 * `questData`, using predicates on `userId`, `status`, `sector`.
 */
export const updateUserDataForImbueItem = (
  client: Pick<DrizzleClient, "update">,
  expGain: number,
  questDataForDb: import("@/validators/objectives").QuestTrackerType[],
  ctx: { userId: string },
) =>
  client
    .update(userData)
    .set({
      craftingExperience: sql`${userData.craftingExperience} + ${expGain}`,
      questData: questDataForDb,
    })
    .where(
      and(
        eq(userData.userId, ctx.userId),
        eq(userData.status, "AWAKE"),
        or(isNull(userData.sector), ne(userData.sector, MAP_WAKE_ISLAND_SECTOR)),
      ),
    );

/**
 * Build the `userItem` update for `finishCraftingImmediately`, setting `craftingFinishedAt`
 * and `receivedAt` (the output reaches the backpack now). Positive quantity excludes
 * merge claims and tombstones; matching the loaded times preserves acknowledged crafts
 * and receipts granted while completion was pending.
 */
export const updateUserItemForFinishCraftingImmediately = (
  client: Pick<DrizzleClient, "update">,
  input: { userItemId: string },
  expected: { craftingFinishedAt: Date; receivedAt: Date },
) => {
  const now = new Date();
  return client
    .update(userItem)
    .set({ craftingFinishedAt: now, receivedAt: now })
    .where(
      and(
        eq(userItem.id, input.userItemId),
        gt(userItem.quantity, 0),
        eq(userItem.craftingFinishedAt, expected.craftingFinishedAt),
        eq(userItem.receivedAt, expected.receivedAt),
      ),
    );
};

/**
 * Build the `userCookingJob` update for `finishCraftingImmediately`, setting
 * `finishesAt`, using predicates on `userId` and `finishesAt`.
 */
export const updateUserCookingJobForFinishCraftingImmediately = (
  client: Pick<DrizzleClient, "update">,
  ctx: { userId: string },
  craftingItem: { craftingFinishedAt: Date },
) =>
  client
    .update(userCookingJob)
    .set({ finishesAt: new Date() })
    .where(
      and(
        eq(userCookingJob.userId, ctx.userId),
        eq(userCookingJob.finishesAt, craftingItem.craftingFinishedAt),
      ),
    );

/**
 * Build the `userItemImbuement` update for `finishImbuingImmediately`, setting
 * `craftingFinishedAt`, using predicates on `id`.
 */
export const updateUserItemImbuementForFinishImbuingImmediately = (
  client: Pick<DrizzleClient, "update">,
  input: { userItemImbuementId: string },
) =>
  client
    .update(userItemImbuement)
    .set({ craftingFinishedAt: new Date() })
    .where(eq(userItemImbuement.id, input.userItemImbuementId));

/** Build the `userItemImbuement` lookup for `removeImbuement`, using predicates on `id`. */
export const findUserItemImbuementForRemoveImbuement = (
  client: Pick<DrizzleClient, "query">,
  input: { userItemImbuementId: string },
) =>
  client.query.userItemImbuement.findFirst({
    where: eq(userItemImbuement.id, input.userItemImbuementId),
    with: { item: true },
  });

/** Build the `userItemImbuement` deletion for `removeImbuement`, using predicates on `id` and `userItemId`. */
export const deleteUserItemImbuementForRemoveImbuement = (
  client: Pick<DrizzleClient, "delete" | "select">,
  input: { userItemImbuementId: string },
  ownedUserItem: { id: string },
  ctx: { userId: string },
) =>
  client.delete(userItemImbuement).where(
    and(
      eq(userItemImbuement.id, input.userItemImbuementId),
      eq(userItemImbuement.userItemId, ownedUserItem.id),
      exists(
        client
          .select({ id: userItem.id })
          .from(userItem)
          .where(
            and(
              eq(userItem.id, ownedUserItem.id),
              eq(userItem.userId, ctx.userId),
              eq(userItem.isInAuction, false),
              eq(userItem.equipped, "NONE"),
            ),
          ),
      ),
    ),
  );

/** Build the `userItem` insert for `removeImbuement`. */
export const insertUserItemForRemoveImbuement = (
  client: Pick<DrizzleClient, "insert">,
  ctx: { userId: string },
  imbuement: { imbuementItemId: string },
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

/** Load the cancellation receipt and complete queue in the same opening statement. */
export const findCraftingQueueState = (client: DrizzleClient, userId: string) =>
  client.query.userData.findFirst({
    where: eq(userData.userId, userId),
    columns: { userId: true },
    with: {
      queue: { orderBy: asc(userQueue.position), with: { item: true } },
      items: {
        columns: { id: true },
        where: and(ne(userItem.equipped, "NONE"), gt(userItem.quantity, 0)),
      },
    },
  });

/** Retain learned recipes when an editor makes an item freely craftable. */
export const learnedRecipes = (
  client: Pick<DrizzleClient, "select">,
  userId: string,
  itemIds?: string[],
) =>
  client
    .select({ itemId: userCraftingRecipe.itemId })
    .from(userCraftingRecipe)
    .where(
      and(
        eq(userCraftingRecipe.userId, userId),
        itemIds ? inArray(userCraftingRecipe.itemId, itemIds) : undefined,
      ),
    );

const recipeTargetFilter = (client: DrizzleClient, ids?: string[]) =>
  and(
    ids ? inArray(item.id, ids) : undefined,
    visibleCraftableItem(),
    isNull(item.parentItemId),
    inArray(
      item.id,
      client.select({ id: craftingRequirement.craftItemId }).from(craftingRequirement),
    ),
  );

/** Restrict the recipe book and profession tasks to free recipes and those the player learned. */
export const availableRecipeFilter = (client: DrizzleClient, userId: string) =>
  and(
    recipeTargetFilter(client),
    or(
      eq(item.requiresRecipe, false),
      inArray(item.id, learnedRecipes(client, userId)),
    ),
  );

/** Validate scroll targets and distinguish freely available recipes from locked ones. */
export const recipeTargets = (client: DrizzleClient, ids: string[]) =>
  ids.length
    ? client
        .select({ id: item.id, name: item.name, requiresRecipe: item.requiresRecipe })
        .from(item)
        .where(recipeTargetFilter(client, ids))
    : [];

/** A target removed or made free before the grant must roll back the debit. */
export const learnRecipes = (client: DrizzleClient, userId: string, ids: string[]) =>
  client
    .insert(userCraftingRecipe)
    .ignore()
    .select(
      client
        .select({
          userId: sql<string>`${userId}`.as("userId"),
          itemId: item.id,
          createdAt: sql<Date>`CURRENT_TIMESTAMP(3)`.as("createdAt"),
        })
        .from(item)
        .where(and(recipeTargetFilter(client, ids), eq(item.requiresRecipe, true))),
    );
