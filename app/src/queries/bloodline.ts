/**
 * Database access for bloodline; authorization and transaction scopes stay in callers.
 */
import type { SQL } from "drizzle-orm";
import { and, eq, getTableColumns, gt, gte, isNotNull, or } from "drizzle-orm";
import { alias, type MySqlUpdateSetSource } from "drizzle-orm/mysql-core";
import type { z } from "zod";
import type {
  BloodlineDifficultyRating,
  LetterRank,
  StatType,
} from "@/drizzle/constants";
import {
  BLOODLINE_SWAP_FREE_DAYS,
  DIAMOND_RENEWAL_GRACE_DAYS,
  PAYPAL_PAID_PERIOD_DAYS,
} from "@/drizzle/constants";
import type { Bloodline } from "@/drizzle/schema";
import {
  actionLog,
  bloodline,
  bloodlineReskin,
  bloodlineRolls,
  paypalSubscription,
  staffAudit,
  storePurchase,
  stripePayment,
  userItem,
  userSkill,
} from "@/drizzle/schema";
import {
  type ContentAuditReceipt,
  updateContentWithAudit,
} from "@/queries/contentAudit";
import { liveStaffAuditParticipantJoins } from "@/queries/staffAudit";
import type { DrizzleClient } from "@/server/db";
import {
  completedQuestHistoryRelation,
  userQuestHistoryRelation,
} from "@/server/utils/achievementObjectives";
import { clampActionLogText } from "@/utils/actionLog";
import { getUnique } from "@/utils/grouping";
import { DAY_S, secondsFromDate } from "@/utils/time";
import type { reskinBaseSchema } from "@/validators/bloodline";

/** Load a reskin and its bloodline by reskin ID; no match yields undefined. */
export const fetchBloodlineReskin = async (client: DrizzleClient, reskinId: string) => {
  return await client.query.bloodlineReskin.findFirst({
    where: eq(bloodlineReskin.id, reskinId),
    with: { bloodline: true },
  });
};

/**
 * Fetch natural bloodline roll of a user
 * @param client Drizzle client
 * @param userId User ID
 * @returns Natural bloodline roll
 */
export const fetchNaturalBloodlineRoll = async (
  client: DrizzleClient,
  userId: string,
) => {
  return await client.query.bloodlineRolls.findFirst({
    where: and(eq(bloodlineRolls.userId, userId), eq(bloodlineRolls.type, "NATURAL")),
    with: { bloodline: true },
  });
};

/**
 * Fetch item bloodline rolls of a user
 * @param client Drizzle client
 * @param userId User ID
 * @returns Item bloodline rolls
 */
export const fetchItemBloodlineRolls = async (
  client: DrizzleClient,
  userId: string,
) => {
  return await client.query.bloodlineRolls.findMany({
    where: and(eq(bloodlineRolls.userId, userId), eq(bloodlineRolls.type, "ITEM")),
    with: { bloodline: true },
  });
};

/**
 * Fetch user's historic bloodlines
 * @param client Drizzle client
 * @param userId User ID
 * @returns User's historic bloodlines
 */
export const fetchUserHistoricBloodlines = async (
  client: DrizzleClient,
  userId: string,
) => {
  // Get all unique bloodlineIds the user has ever rolled
  const userRolls = await client.query.bloodlineRolls.findMany({
    where: and(
      eq(bloodlineRolls.userId, userId),
      isNotNull(bloodlineRolls.bloodlineId),
    ),
    with: { bloodline: { with: { village: true } } },
  });
  const userBloodlines = getUnique(userRolls, "bloodlineId")
    .filter(
      (roll): roll is typeof roll & { bloodline: NonNullable<typeof roll.bloodline> } =>
        !!roll.bloodline,
    )
    .map((roll) => roll.bloodline);
  // Return array of bloodline objects
  return userBloodlines;
};

/**
 * Load this user's bloodline-swap log IDs and timestamps since the rolling
 * BLOODLINE_SWAP_FREE_DAYS cutoff; return an empty array when none match.
 */
export const fetchMonthlyBloodlineSwaps = async (
  client: DrizzleClient,
  userId: string,
) => {
  const results = await client.query.actionLog.findMany({
    where: and(
      eq(actionLog.userId, userId),
      eq(actionLog.tableName, "bloodlineSwap"),
      gte(
        actionLog.createdAt,
        secondsFromDate(-BLOODLINE_SWAP_FREE_DAYS * DAY_S, new Date()),
      ),
    ),
    columns: { id: true, createdAt: true },
  });
  return results;
};

/** Load a bloodline definition by ID; a missing definition yields undefined. */
export const fetchBloodline = async (client: DrizzleClient, bloodlineId: string) => {
  return await client.query.bloodline.findFirst({
    where: eq(bloodline.id, bloodlineId),
  });
};

/** Load the identity, rank and village of every non-hidden bloodline, as roll pools need. */
export const fetchRollableBloodlines = (client: Pick<DrizzleClient, "query">) =>
  client.query.bloodline.findMany({
    columns: { id: true, name: true, rank: true, villageId: true },
    where: eq(bloodline.hidden, false),
  });

/** Load all non-hidden bloodline definitions. */
export const fetchBloodlines = async (client: DrizzleClient) => {
  return await client.query.bloodline.findMany({ where: eq(bloodline.hidden, false) });
};

import { count, desc, inArray, isNull, ne, sql } from "drizzle-orm";
import { nanoid } from "nanoid";
import { IMG_AVATAR_DEFAULT } from "@/drizzle/constants";
import { jutsu, userData, userJutsu } from "@/drizzle/schema";
import { bloodrightSwapRefund } from "@/libs/bloodright";

/**
 * Build the `bloodline` listing for `getAllNames`. Hidden bloodlines are included only when
 * `allowHidden` (content staff, `fetchCanListHiddenContent`).
 */
export const listBloodlineForGetAllNames = (
  client: Pick<DrizzleClient, "query">,
  allowHidden: boolean,
) =>
  client.query.bloodline.findMany({
    where: allowHidden ? undefined : eq(bloodline.hidden, false),
    columns: { id: true, name: true, image: true },
    orderBy: (table, { asc }) => [asc(table.name)],
  });

/** Build the `bloodline` listing for `getAll`, using the configured predicates. */
export const listBloodlineForGetAll = (
  client: Pick<DrizzleClient, "query">,
  baseFilters: (undefined | SQL<unknown>)[],
  skip: number,
  input: { limit: number },
) =>
  client.query.bloodline.findMany({
    with: { village: { columns: { name: true } } },
    where: and(...baseFilters),
    offset: skip,
    limit: input.limit,
  });

/** Build the `bloodline` insert for `create`. */
export const insertBloodlineForCreate = (
  client: Pick<DrizzleClient, "insert">,
  id: string,
) =>
  client.insert(bloodline).values({
    id: id,
    name: `New Bloodline - ${id}`,
    image: IMG_AVATAR_DEFAULT,
    description: "New bloodline description",
    effects: [],
    rank: "D",
    statClassification: "None",
    hidden: true,
  });

/** Build the `actionLog` lookup for `swapBloodline`, using predicates on `userId`, `tableName`, `relatedMsg`. */
export const findActionLogForSwapBloodline = (
  client: Pick<DrizzleClient, "query">,
  ctx: { userId: string },
) =>
  client.query.actionLog.findFirst({
    where: and(
      eq(actionLog.userId, ctx.userId),
      eq(actionLog.tableName, "user"),
      eq(actionLog.relatedMsg, "Bloodline Changed"),
    ),
    orderBy: (table, { desc }) => [desc(table.createdAt)],
  });

/** Build the `actionLog` insert for `swapBloodline`. */
export const insertActionLogForSwapBloodline = (
  client: Pick<DrizzleClient, "insert">,
  ctx: { userId: string },
  federalStatus: import("@/drizzle/schema").FederalStatus,
  line: { id: string },
  user: { avatarLight: null | string },
) =>
  client.insert(actionLog).values({
    id: nanoid(),
    userId: ctx.userId,
    tableName: "bloodlineSwap",
    changes: [
      `Bloodline swap (free ${federalStatus} - ${BLOODLINE_SWAP_FREE_DAYS} days)`,
    ],
    relatedId: line.id,
    relatedMsg: `Free swap for Silver/Gold supporter (${BLOODLINE_SWAP_FREE_DAYS} day cooldown)`,
    relatedImage: user.avatarLight,
    relatedValue: 0,
  });

/** Build the `bloodlineReskin` insert for `createReskin`. */
export const insertBloodlineReskinForCreateReskin = (
  client: Pick<DrizzleClient, "insert">,
  id: string,
  base: { id: string; name: string; description: string },
  input: { name?: undefined | string; description?: undefined | string },
  resolvedImage: string,
  ctx: { userId: string },
) =>
  client.insert(bloodlineReskin).values([
    {
      id: id,
      bloodlineId: base.id,
      name: input.name ?? base.name,
      description: input.description ?? base.description,
      image: resolvedImage,
      createdBy: ctx.userId,
      createdAt: new Date(),
      updatedAt: new Date(),
    },
  ]);

/** Build the `actionLog` insert for `createReskin`. */
export const insertActionLogForCreateReskin = (
  client: Pick<DrizzleClient, "insert">,
  ctx: { userId: string },
  base: { name: string; id: string },
  input: { name?: undefined | string },
  resolvedImage: string,
) =>
  client.insert(actionLog).values({
    id: nanoid(),
    userId: ctx.userId,
    tableName: "bloodline",
    changes: [`Reskin created for ${base.name}: ${input.name}`],
    relatedId: base.id,
    relatedMsg: `Reskin created: ${input.name}`,
    relatedImage: resolvedImage,
  });

/**
 * Build the `bloodlineReskin` lookup for `updateReskin`, selecting only `name` and
 * `id`, using predicates on `name`, `bloodlineId`, `id`.
 */
export const findBloodlineReskinForUpdateReskin = (
  client: Pick<DrizzleClient, "query" | "select">,
  input: { data: { name: string }; reskinId: string },
) =>
  client.query.bloodlineReskin.findFirst({
    columns: { name: true, id: true },
    where: and(
      eq(bloodlineReskin.name, input.data.name),
      eq(
        bloodlineReskin.bloodlineId,
        client
          .select({ bloodlineId: bloodlineReskin.bloodlineId })
          .from(bloodlineReskin)
          .where(eq(bloodlineReskin.id, input.reskinId)),
      ),
    ),
  });

/** Build the `actionLog` insert for `updateReskin`. */
export const insertActionLogForUpdateReskin = (
  client: Pick<DrizzleClient, "insert">,
  ctx: { userId: string },
  reskin: { bloodlineId: string; image: string },
  reason: string,
) =>
  client.insert(actionLog).values({
    id: nanoid(),
    userId: ctx.userId,
    tableName: "bloodline",
    // relatedMsg is clamped to the column width; keep the full reason here.
    changes: [`Rejected reason: ${reason}`],
    relatedId: reskin.bloodlineId,
    relatedMsg: clampActionLogText(`Reskin update rejected by AI: ${reason}`),
    relatedImage: reskin.image,
  });

/** Build the `bloodlineReskin` update for `updateReskin`, using predicates on `id`. */
export const updateBloodlineReskinForUpdateReskin = (
  client: Pick<DrizzleClient, "update" | "execute">,
  newData: z.infer<typeof reskinBaseSchema>,
  reskin: { image: string; id: string },
  audit?: ContentAuditReceipt,
) => {
  const data = {
    name: newData.name,
    description: newData.description,
    image: newData.image ?? reskin.image,
    updatedAt: new Date(),
  };
  return audit
    ? updateContentWithAudit(
        client,
        bloodlineReskin,
        data,
        eq(bloodlineReskin.id, reskin.id),
        audit,
      )
    : client.update(bloodlineReskin).set(data).where(eq(bloodlineReskin.id, reskin.id));
};

/** Build the `actionLog` insert for `updateReskin`. */
export const insertActionLogForUpdateReskin2 = (
  client: Pick<DrizzleClient, "insert">,
  ctx: { userId: string },
  diff: string[],
  reskin: { bloodlineId: string; name: string; image: string },
  newData: { image?: undefined | string },
) =>
  client.insert(actionLog).values({
    id: nanoid(),
    userId: ctx.userId,
    tableName: "bloodline",
    changes: diff,
    relatedId: reskin.bloodlineId,
    relatedMsg: `Reskin updated: ${reskin.name}`,
    relatedImage: newData.image ?? reskin.image,
  });

/** Build the `jutsu` listing for `deleteReskin`, selecting only `id`, using predicates on `bloodlineReskinId`. */
export const listJutsuForDeleteReskin = (
  client: Pick<DrizzleClient, "query">,
  input: { reskinId: string },
) =>
  client.query.jutsu.findMany({
    columns: { id: true },
    where: eq(jutsu.bloodlineReskinId, input.reskinId),
  });

/** Build the reskin locking lookup for deletion; the caller owns the transaction and dependent content writes. */
export const selectBloodlineReskinForDeleteReskin = (
  client: Pick<DrizzleClient, "select">,
  input: { reskinId: string },
) =>
  client
    .select({ id: bloodlineReskin.id })
    .from(bloodlineReskin)
    .where(eq(bloodlineReskin.id, input.reskinId))
    .for("update");

/** Build the `jutsu` selection for `deleteReskin`, using predicates on `bloodlineReskinId`. */
export const selectJutsuForDeleteReskin = (
  client: Pick<DrizzleClient, "select">,
  input: { reskinId: string },
) =>
  client
    .select({ id: jutsu.id })
    .from(jutsu)
    .where(eq(jutsu.bloodlineReskinId, input.reskinId));

/** Build the `bloodlineReskin` deletion for `deleteReskin`, using predicates on `id`. */
export const deleteBloodlineReskinForDeleteReskin = (
  client: Pick<DrizzleClient, "delete">,
  input: { reskinId: string },
) => client.delete(bloodlineReskin).where(eq(bloodlineReskin.id, input.reskinId));

/** Build the `userData` update for `deleteReskin`, setting `bloodlineReskinId`, using predicates on `bloodlineReskinId`. */
export const updateUserDataForDeleteReskin = (
  client: Pick<DrizzleClient, "update">,
  input: { reskinId: string },
) =>
  client
    .update(userData)
    .set({ bloodlineReskinId: null })
    .where(eq(userData.bloodlineReskinId, input.reskinId));

/** Build the `actionLog` insert for `deleteReskin`. */
export const insertActionLogForDeleteReskin = (
  client: Pick<DrizzleClient, "insert">,
  ctx: { userId: string },
  reskin: { bloodlineId: string; name: string; image: string },
) =>
  client.insert(actionLog).values({
    id: nanoid(),
    userId: ctx.userId,
    tableName: "bloodline",
    changes: ["Reskin deleted"],
    relatedId: reskin.bloodlineId,
    relatedMsg: `Reskin deleted: ${reskin.name}`,
    relatedImage: reskin.image,
  });

/** Build the `actionLog` insert for `removeBloodlineFromPool`. */
export const insertActionLogForRemoveBloodlineFromPool = (
  client: Pick<DrizzleClient, "insert">,
  ctx: { userId: string },
  target: { userId: string; avatarLight: null | string },
  input: { reason: string },
) =>
  client.insert(actionLog).values({
    id: nanoid(),
    userId: ctx.userId,
    tableName: "bloodline",
    changes: [],
    relatedId: target.userId,
    relatedMsg: clampActionLogText(
      `Bloodline pool removal rejected by AI: ${input.reason}`,
    ),
    relatedImage: target.avatarLight,
  });

/** Build the `actionLog` insert for `removeBloodlineFromPool`. */
export const insertActionLogForRemoveBloodlineFromPool2 = (
  client: Pick<DrizzleClient, "insert">,
  ctx: { userId: string },
  change: string,
  target: { userId: string; avatarLight: null | string },
  input: { reason: string },
) =>
  client.insert(actionLog).values({
    id: nanoid(),
    userId: ctx.userId,
    tableName: "bloodline",
    changes: [change],
    relatedId: target.userId,
    relatedMsg: clampActionLogText(input.reason),
    relatedImage: target.avatarLight,
  });

/** Build the `bloodlineReskin` listing for `getReskinsForBloodline`, using predicates on `bloodlineId`. */
export const listBloodlineReskinForGetReskinsForBloodline = (
  client: Pick<DrizzleClient, "query">,
  input: { bloodlineId: string },
) =>
  client.query.bloodlineReskin.findMany({
    where: eq(bloodlineReskin.bloodlineId, input.bloodlineId),
    orderBy: (table, { desc }) => [desc(table.name)],
  });

/** Build the `bloodlineReskin` selection for `getAllReskins`, using the configured predicates. */
export const selectBloodlineReskinForGetAllReskins = (
  client: Pick<DrizzleClient, "select">,
  baseFilters: (undefined | SQL<unknown>)[],
  skip: number,
  input: { limit: number },
) =>
  client
    .select({
      reskin: bloodlineReskin,
      base: bloodline,
      userUsername: userData.username,
    })
    .from(bloodlineReskin)
    .innerJoin(bloodline, eq(bloodlineReskin.bloodlineId, bloodline.id))
    .innerJoin(userData, eq(bloodlineReskin.createdBy, userData.userId))
    .where(and(...baseFilters))
    .orderBy(desc(bloodlineReskin.updatedAt))
    .offset(skip)
    .limit(input.limit);

/** Build the `userData` listing for `delete`, using predicates on `bloodlineId` and `isAi`. */
export const listUserDataForDelete = (
  client: Pick<DrizzleClient, "query">,
  input: { id: string },
) =>
  client.query.userData.findMany({
    where: and(eq(userData.bloodlineId, input.id), eq(userData.isAi, false)),
  });

/** Build the `bloodline` deletion for `delete`, using predicates on `id`. */
export const deleteBloodlineForDelete = (
  client: Pick<DrizzleClient, "delete">,
  input: { id: string; updatedAt?: Date },
) =>
  client
    .delete(bloodline)
    .where(
      and(
        eq(bloodline.id, input.id),
        input.updatedAt ? eq(bloodline.updatedAt, input.updatedAt) : undefined,
      ),
    );

/** Build the `userData` update for `delete`, using predicates on `bloodlineId`. */
export const updateUserDataForDelete = (
  client: Pick<DrizzleClient, "update">,
  bloodrightRefund: {
    seichiSilver: SQL<unknown>;
    bloodright: SQL<unknown>;
    bloodrightSpent: SQL<unknown>;
  },
  input: { id: string },
) =>
  client
    .update(userData)
    .set({
      // Combat retains preloaded tiers; preserve their saved refund until the battle ends.
      seichiSilver: sql`IF(${userData.status} = 'BATTLE', ${userData.seichiSilver}, ${bloodrightRefund.seichiSilver})`,
      bloodright: sql`IF(${userData.status} = 'BATTLE', ${userData.bloodright}, ${bloodrightRefund.bloodright})`,
      bloodrightSpent: sql`IF(${userData.status} = 'BATTLE', ${userData.bloodrightSpent}, ${bloodrightRefund.bloodrightSpent})`,
      bloodlineId: null,
    })
    .where(eq(userData.bloodlineId, input.id));

/** Build the `actionLog` insert for `delete`. */
export const insertActionLogForDelete = (
  client: Pick<DrizzleClient, "insert">,
  ctx: { userId: string },
  entry: { name: string; id: string; image: string },
) =>
  client.insert(actionLog).values({
    id: nanoid(),
    userId: ctx.userId,
    tableName: "bloodline",
    changes: [`Deleted: ${entry.name}`],
    relatedId: entry.id,
    relatedMsg: `Delete: ${entry.name}`,
    relatedImage: entry.image,
  });

/** Build the `bloodline` lookup for `update`, selecting only `name` and `id`, using predicates on `name`. */
export const findBloodlineForUpdate = (
  client: Pick<DrizzleClient, "query">,
  input: { data: { name: string } },
) =>
  client.query.bloodline.findFirst({
    columns: { name: true, id: true },
    where: eq(bloodline.name, input.data.name),
  });

/** Build the `bloodline` update for `update`, using predicates on `id`. */
export const updateBloodlineForUpdate = (
  client: Pick<DrizzleClient, "update" | "execute">,
  newData: Pick<
    Bloodline,
    | "name"
    | "description"
    | "image"
    | "villageId"
    | "rank"
    | "effects"
    | "regenIncrease"
  > & {
    statClassification: StatType;
    hidden?: undefined | false | true;
    difficulty?: BloodlineDifficultyRating | undefined | null;
    traits?: undefined | null | string;
  },
  input: { id: string },
  audit?: ContentAuditReceipt,
) =>
  audit
    ? updateContentWithAudit(
        client,
        bloodline,
        newData,
        eq(bloodline.id, input.id),
        audit,
      )
    : client.update(bloodline).set(newData).where(eq(bloodline.id, input.id));

/** Build the `actionLog` insert for `update`. */
export const insertActionLogForUpdate = (
  client: Pick<DrizzleClient, "insert">,
  ctx: { userId: string },
  diff: string[],
  entry: { id: string; name: string; image: string },
) =>
  client.insert(actionLog).values({
    id: nanoid(),
    userId: ctx.userId,
    tableName: "bloodline",
    changes: diff,
    relatedId: entry.id,
    relatedMsg: `Update: ${entry.name}`,
    relatedImage: entry.image,
  });

/** Build the `bloodlineRolls` selection for `getNaturalRollStatistics`, using predicates on `type`. */
export const selectBloodlineRollsForGetNaturalRollStatistics = (
  client: Pick<DrizzleClient, "select">,
) =>
  client
    .select({
      rank: bloodline.rank,
      count: count(bloodlineRolls.id),
    })
    .from(bloodlineRolls)
    .leftJoin(bloodline, eq(bloodlineRolls.bloodlineId, bloodline.id))
    .where(eq(bloodlineRolls.type, "NATURAL"))
    .groupBy(bloodline.rank);

/** Build the `bloodlineRolls` selection for `getNaturalRollStatistics`, using predicates on `type` and `bloodlineId`. */
export const selectBloodlineRollsForGetNaturalRollStatistics2 = (
  client: Pick<DrizzleClient, "select">,
) =>
  client
    .select({
      count: count(bloodlineRolls.id),
    })
    .from(bloodlineRolls)
    .where(and(eq(bloodlineRolls.type, "NATURAL"), isNull(bloodlineRolls.bloodlineId)));

/** Build the `bloodlineRolls` lookup for `roll`, selecting only `bloodlineId`, using predicates on `userId` and `type`. */
export const findBloodlineRollsForRoll = (
  client: Pick<DrizzleClient, "query">,
  ctx: { userId: string },
) =>
  client.query.bloodlineRolls.findFirst({
    where: and(
      eq(bloodlineRolls.userId, ctx.userId),
      eq(bloodlineRolls.type, "REGISTRATION"),
    ),
    columns: { bloodlineId: true },
  });

/** Build the `userData` update for `doRoll`, setting `bloodlineId`, using predicates on `userId` and `bloodlineId`. */
export const updateUserDataForDoRoll = (
  client: Pick<DrizzleClient, "update">,
  randomBloodline: { id: string },
  ctx: { userId: string },
  starterBloodlineId: null | string,
) =>
  client
    .update(userData)
    .set({
      ...bloodrightSwapRefund(randomBloodline.id),
      bloodlineId: randomBloodline.id,
    })
    .where(
      and(
        eq(userData.userId, ctx.userId),
        starterBloodlineId
          ? eq(userData.bloodlineId, starterBloodlineId)
          : isNull(userData.bloodlineId),
      ),
    );

/** Build the natural `bloodlineRolls` insert; an empty roll leaves `bloodlineId` unset. */
export const insertBloodlineRollsForDoRoll = (
  client: Pick<DrizzleClient, "insert">,
  ctx: { userId: string },
  bloodlineId: string | undefined,
) =>
  client.insert(bloodlineRolls).values({
    id: nanoid(),
    userId: ctx.userId,
    used: 0,
    pityRolls: 0,
    type: "NATURAL",
    bloodlineId,
  });

/** Build the `bloodlineRolls` insert for `pityRoll`. */
export const insertBloodlineRollsForPityRoll = (
  client: Pick<DrizzleClient, "insert">,
  ctx: { userId: string },
  randomBloodline: { id: string },
  input: { rank?: LetterRank | undefined | null },
) =>
  client.insert(bloodlineRolls).values({
    id: nanoid(),
    userId: ctx.userId,
    type: "PITY",
    bloodlineId: randomBloodline.id,
    goal: input.rank,
    used: 1,
    pityRolls: 0,
  });

/** Build the `bloodlineRolls` insert for `purchaseBloodline`. */
export const insertBloodlineRollsForPurchaseBloodline = (
  client: Pick<DrizzleClient, "insert">,
  ctx: { userId: string },
  line: { id: string; rank: import("@/drizzle/schema").BloodlineRank },
) =>
  client.insert(bloodlineRolls).values({
    id: nanoid(),
    userId: ctx.userId,
    type: "DIRECT",
    bloodlineId: line.id,
    goal: line.rank,
    used: 1,
    pityRolls: 0,
  });

/** Build the `jutsu` listing for `updateBloodline`, selecting only `id`, using predicates on `bloodlineId`. */
export const listJutsuForUpdateBloodline = (
  client: Pick<DrizzleClient, "query">,
  user: { bloodlineId: string },
) =>
  client.query.jutsu.findMany({
    columns: { id: true },
    where: eq(jutsu.bloodlineId, user.bloodlineId),
  });

/**
 * The player's current bloodline with its jutsu ids, one row per jutsu (a single row with a
 * null `jutsuId` when it has none), so a swap can prefetch what `updateBloodline` unequips.
 */
export const listJutsuForSwapDiamondBloodline = (
  client: Pick<DrizzleClient, "select">,
  userId: string,
) =>
  client
    .select({ bloodlineId: userData.bloodlineId, jutsuId: jutsu.id })
    .from(userData)
    .leftJoin(jutsu, eq(jutsu.bloodlineId, userData.bloodlineId))
    .where(eq(userData.userId, userId));

/**
 * Build the `userData` update for `updateBloodline`, including predicates on `userId`,
 * `status`, `reputationPoints`. `extra` adds columns and guards that must change in the
 * same statement, such as Diamond swap bookkeeping.
 */
export const updateUserDataForUpdateBloodline = (
  client: Pick<DrizzleClient, "update" | "execute">,
  bloodline: { id: undefined | string } | null,
  repCost: number,
  user: { userId: string; bloodlineId: null | string; bloodrightSpent?: number },
  updatedAt = new Date(),
  extra?: { set?: MySqlUpdateSetSource<typeof userData>; where?: SQL },
  receiptId?: string,
) => {
  const values = {
    ...bloodrightSwapRefund(bloodline?.id || null),
    // Multi-table UPDATE assignments have no ordering guarantee. Pin refund inputs
    // to the reviewed snapshot instead of reading fields another assignment resets.
    ...(receiptId
      ? {
          seichiSilver: sql`${userData.seichiSilver} + ${user.bloodlineId !== (bloodline?.id || null) ? (user.bloodrightSpent ?? 0) : 0}`,
          bloodright:
            user.bloodlineId !== (bloodline?.id || null)
              ? sql`JSON_ARRAY()`
              : sql`${userData.bloodright}`,
          bloodrightSpent:
            user.bloodlineId !== (bloodline?.id || null)
              ? 0
              : sql`${userData.bloodrightSpent}`,
        }
      : {}),
    bloodlineId: bloodline?.id || null,
    bloodlineReskinId: null,
    reputationPoints: sql`${userData.reputationPoints} - ${repCost}`,
    ...extra?.set,
    // Advance the whole-user version so a concurrent claimUserSnapshot CAS detects this write.
    updatedAt,
  };
  const guard = and(
    eq(userData.userId, user.userId),
    // Battle effects are fixed at initiation; prevent refunding an active path mid-fight.
    ne(userData.status, "BATTLE"),
    gte(userData.reputationPoints, repCost),
    user.bloodlineId
      ? eq(userData.bloodlineId, user.bloodlineId)
      : isNull(userData.bloodlineId),
    receiptId
      ? user.bloodrightSpent === undefined
        ? sql`false`
        : eq(userData.bloodrightSpent, user.bloodrightSpent)
      : undefined,
    extra?.where,
  );
  if (!receiptId) return client.update(userData).set(values).where(guard);
  const columns = getTableColumns(userData);
  const assignments = Object.entries(values)
    .filter(([, value]) => value !== undefined)
    .map(([field, value]) => sql`${columns[field as keyof typeof columns]} = ${value}`);
  return client.execute(sql`UPDATE ${userData}
    JOIN ${staffAudit} ON ${staffAudit.id} = ${receiptId} AND ${staffAudit.targetId} = ${userData.userId} AND ${staffAudit.appliedAt} IS NULL
    ${liveStaffAuditParticipantJoins()}
    SET ${sql.join(assignments, sql`, `)}, ${staffAudit.appliedAt} = CURRENT_TIMESTAMP(3)
    WHERE ${guard}`);
};

/**
 * Columns and guards a Diamond swap writes with its bloodline change: the player must still
 * have Diamond benefits, and the bloodline to restore is remembered when asked.
 */
export const diamondSwapUserUpdate = (info: {
  user: { diamondBloodlineActive: boolean; bloodlineId: string | null };
  rememberCurrent: boolean;
}): { set: MySqlUpdateSetSource<typeof userData>; where: SQL } => ({
  set: {
    diamondBloodlineActive: true,
    ...(info.rememberCurrent ? { preDiamondBloodlineId: info.user.bloodlineId } : {}),
  },
  where: and(
    or(eq(userData.federalStatus, "DIAMOND"), eq(userData.staffAccount, true)),
    // The remember decision was made from this flag; a concurrent change must re-read it.
    eq(userData.diamondBloodlineActive, info.user.diamondBloodlineActive),
  ) as SQL,
});

/**
 * Whether a Diamond payment ended recently enough that its renewal may simply not have been
 * confirmed yet: an ACTIVE PayPal subscription past its paid period, or a granted Stripe
 * period or accepted, unrevoked store receipt that expired within the grace. PayPal rows
 * record no period end, so `updatedAt` (the last payment) plus the paid period stands in.
 * There is no sandbox filter: the grace only delays a revert and never grants anything.
 */
const pendingDiamondRenewal = () => sql`(EXISTS (
  SELECT 1 FROM ${paypalSubscription}
  WHERE ${paypalSubscription.affectedUserId} = ${userData.userId}
    AND ${paypalSubscription.status} = 'ACTIVE'
    AND ${paypalSubscription.federalStatus} = 'DIAMOND'
    AND ${paypalSubscription.updatedAt} >= CURRENT_TIMESTAMP(3) - INTERVAL ${PAYPAL_PAID_PERIOD_DAYS + DIAMOND_RENEWAL_GRACE_DAYS} DAY
) OR EXISTS (
  SELECT 1 FROM ${stripePayment}
  WHERE ${stripePayment.affectedUserId} = ${userData.userId}
    AND ${stripePayment.grantedAt} IS NOT NULL
    AND COALESCE(${stripePayment.federalStatusOverride}, ${stripePayment.federalStatus}) = 'DIAMOND'
    AND ${stripePayment.expiresAt} >= CURRENT_TIMESTAMP(3) - INTERVAL ${DIAMOND_RENEWAL_GRACE_DAYS} DAY
) OR EXISTS (
  SELECT 1 FROM ${storePurchase}
  WHERE ${storePurchase.userId} = ${userData.userId}
    AND ${storePurchase.acceptedAt} IS NOT NULL
    AND ${storePurchase.revokedAt} IS NULL
    AND ${storePurchase.federalStatus} = 'DIAMOND'
    AND ${storePurchase.expiresAt} >= CURRENT_TIMESTAMP(3) - INTERVAL ${DIAMOND_RENEWAL_GRACE_DAYS} DAY
))`;

/** Table alias for the remembered pre-Diamond bloodline, joined beside the current one. */
const preDiamondLine = alias(bloodline, "preDiamondLine");

/**
 * Lapsed Diamond supporters still holding a remembered pre-Diamond bloodline. A core select
 * rather than a relational query, whose root alias would rename the correlated subquery's
 * columns in `lapsedDiamondGuard`.
 */
export const listUserDataForDiamondBloodlineRevert = (
  client: Pick<DrizzleClient, "select">,
  limit: number,
) =>
  client
    .select({
      userId: userData.userId,
      bloodlineId: userData.bloodlineId,
      bloodlineName: bloodline.name,
      preDiamondBloodlineId: userData.preDiamondBloodlineId,
      preDiamondBloodlineName: preDiamondLine.name,
      avatar: userData.avatar,
      avatarLight: userData.avatarLight,
    })
    .from(userData)
    .leftJoin(bloodline, eq(bloodline.id, userData.bloodlineId))
    .leftJoin(preDiamondLine, eq(preDiamondLine.id, userData.preDiamondBloodlineId))
    .where(
      and(
        lapsedDiamondGuard(),
        // The restore write skips players in battle; keep them from filling the batch.
        ne(userData.status, "BATTLE"),
      ),
    )
    .limit(limit);

/** Owned (rolled, bought or granted) bloodline ids of the given players. */
export const listBloodlineRollsForDiamondBloodlineRevert = (
  client: Pick<DrizzleClient, "query">,
  userIds: string[],
) =>
  client.query.bloodlineRolls.findMany({
    columns: { userId: true, bloodlineId: true },
    where: and(
      inArray(bloodlineRolls.userId, userIds),
      isNotNull(bloodlineRolls.bloodlineId),
    ),
  });

/** The jutsu of the given bloodlines, refunded from a player whose bloodline is reverted. */
export const listJutsuForDiamondBloodlineRevert = (
  client: Pick<DrizzleClient, "query">,
  bloodlineIds: string[],
) =>
  client.query.jutsu.findMany({
    columns: { id: true, bloodlineId: true },
    where: inArray(jutsu.bloodlineId, bloodlineIds),
  });

/**
 * Guards a revert or marker clear to a player who is still a lapsed Diamond supporter:
 * a remembered bloodline, no Diamond status and no Diamond renewal still pending.
 */
export const lapsedDiamondGuard = () =>
  and(
    eq(userData.diamondBloodlineActive, true),
    ne(userData.federalStatus, "DIAMOND"),
    eq(userData.staffAccount, false),
    sql`NOT ${pendingDiamondRenewal()}`,
  ) as SQL;

/** Guards a restore to a current bloodline the player still does not own at write time. */
export const currentBloodlineNotOwnedGuard = () => sql`NOT EXISTS (
  SELECT 1 FROM ${bloodlineRolls}
  WHERE ${bloodlineRolls.userId} = ${userData.userId}
    AND ${bloodlineRolls.bloodlineId} = ${userData.bloodlineId}
)`;

/** Forget the remembered bloodline without changing the current one. */
export const clearDiamondBloodlineSet = {
  diamondBloodlineActive: false,
  preDiamondBloodlineId: null,
} satisfies MySqlUpdateSetSource<typeof userData>;

/** Build the `userData` update that forgets lapsed supporters' remembered bloodlines. */
export const updateUserDataForClearDiamondBloodline = (
  client: Pick<DrizzleClient, "update">,
  userIds: string[],
) =>
  client
    .update(userData)
    .set(clearDiamondBloodlineSet)
    .where(and(inArray(userData.userId, userIds), lapsedDiamondGuard()));

/**
 * Build the `actionLog` insert recording a bloodline restored when Diamond support ended.
 * Its own `relatedMsg`, not "Bloodline Changed", keeps the revert from starting the swap
 * cooldown.
 */
export const insertActionLogForDiamondBloodlineRevert = (
  client: Pick<DrizzleClient, "insert">,
  user: { userId: string; avatarLight: null | string; avatar: null | string },
  change: string,
  restoredBloodlineId: string | null,
) =>
  client.insert(actionLog).values({
    id: nanoid(),
    userId: user.userId,
    tableName: "user",
    changes: [clampActionLogText(change)],
    relatedId: restoredBloodlineId ?? user.userId,
    relatedMsg: "Diamond Bloodline Reverted",
    relatedImage: user.avatarLight || user.avatar || IMG_AVATAR_DEFAULT,
  });

/** Build the `userJutsu` update for `updateBloodline`, using predicates on `userId` and `jutsuId`. */
export const updateUserJutsuForUpdateBloodline = (
  client: Pick<DrizzleClient, "update">,
  user: { userId: string },
  bloodlineJutsus: string[],
) =>
  client
    .update(userJutsu)
    .set({
      level: sql`CASE WHEN ${userJutsu.finishTraining} > NOW() THEN ${userJutsu.level} - 1 ELSE ${userJutsu.level} END`,
      finishTraining: null,
      equipped: false,
    })
    .where(
      and(
        eq(userJutsu.userId, user.userId),
        inArray(userJutsu.jutsuId, bloodlineJutsus),
      ),
    );

/** Build the `actionLog` insert for `updateBloodline`. */
export const insertActionLogForUpdateBloodline = (
  client: Pick<DrizzleClient, "insert">,
  user: { userId: string; avatarLight: null | string; avatar: null | string },
  logMsg: string,
) =>
  client.insert(actionLog).values({
    id: nanoid(),
    userId: user.userId,
    tableName: "user",
    changes: [logMsg],
    relatedId: user.userId,
    relatedMsg: "Bloodline Changed",
    relatedImage: user.avatarLight || user.avatar || IMG_AVATAR_DEFAULT,
  });

/** Load quest eligibility alongside passive sources for a lineage change. */
export const fetchBloodlineProgressionUser = (client: DrizzleClient, userId: string) =>
  client.query.userData.findFirst({
    where: eq(userData.userId, userId),
    with: {
      bloodline: true,
      activeReskin: true,
      clan: true,
      village: { with: { structures: true } },
      raidBuffs: true,
      titles: true,
      userSkills: { where: eq(userSkill.activated, true), with: { skill: true } },
      items: {
        where: and(ne(userItem.equipped, "NONE"), gt(userItem.quantity, 0)),
        with: { item: true, imbuements: { with: { item: true } } },
      },
      userQuests: userQuestHistoryRelation,
      completedQuests: completedQuestHistoryRelation,
    },
  });
