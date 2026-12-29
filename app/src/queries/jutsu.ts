/**
 * Database access for jutsu; authorization and transaction scopes stay in callers.
 */
import {
  and,
  asc,
  desc,
  eq,
  exists,
  getTableColumns,
  gte,
  inArray,
  isNotNull,
  isNull,
  ne,
  notExists,
  or,
  type SQL,
  sql,
} from "drizzle-orm";
import type { AnyMySqlColumn } from "drizzle-orm/mysql-core";
import { alias } from "drizzle-orm/mysql-core";
import { nanoid } from "nanoid";
import type { z } from "zod";
import {
  COST_RESKIN_JUTSU,
  IMG_AVATAR_DEFAULT,
  JUTSU_TRANSFER_DAYS,
  JUTSU_TRANSFER_MAX_LEVEL,
} from "@/drizzle/constants";
import type { UserData } from "@/drizzle/schema";
import {
  actionLog,
  aiProfile,
  bloodline,
  bloodlineReskin,
  bloodrightOption,
  item,
  jutsu,
  jutsuLoadout,
  jutsuReskin,
  petSpecies,
  quest,
  skillTree,
  userData,
  userJutsu,
  userQueue,
} from "@/drizzle/schema";
import type { JutsuCapFlags, JutsuEquipCap } from "@/libs/jutsu";
import { JUTSU_FREE_TRANSFER_MARKER } from "@/libs/jutsu";
import type { getJutsuReskinMechanics } from "@/libs/jutsu/reskins";
import { actionReadinessSqlSet } from "@/queries/actionReadiness";
import { insertValuesWhere } from "@/queries/concurrency";
import { revisionSql } from "@/queries/definitionRevisions";
import type { DrizzleClient } from "@/server/db";
import type {
  ActionReadiness,
  ActionReadinessWrite,
} from "@/server/utils/actionReadiness";
import { clampActionLogText } from "@/utils/actionLog";
import { calculateContentDiff } from "@/utils/diff";
import { DAY_S, getNextUserSnapshotAt, secondsFromDate } from "@/utils/time";
import type { jutsuReskinBaseSchema } from "@/validators/jutsu";
import type { QuestTrackerType } from "@/validators/objectives";

/** Fetch the stable slot order used for both display and allowance checks. */
export const fetchJutsuLoadouts = async (client: DrizzleClient, userId: string) => {
  return await client.query.jutsuLoadout.findMany({
    where: eq(jutsuLoadout.userId, userId),
    with: { aiProfile: { columns: { id: true } } },
    // id is the deterministic tie-breaker so ties on createdAt (possible after a
    // batched backfill) keep a stable order across reads.
    orderBy: (table) => [asc(table.createdAt), asc(table.id)],
  });
};

/**
 * Fetch a jutsu by id
 * @param client - The database client
 * @param id - The ID of the jutsu to fetch
 * @returns A promise that resolves to the result of the select
 */
export const fetchJutsu = async (client: DrizzleClient, id: string) => {
  return await client.query.jutsu.findFirst({
    where: eq(jutsu.id, id),
  });
};

/**
 * Fetch a reskin by ID, regardless of owner. Callers decide who may access it.
 * @param client - The database client
 * @param reskinId - The ID of the reskin to fetch
 * @returns A promise that resolves to the result of the select
 */
export const fetchReskin = async (client: DrizzleClient, reskinId: string) => {
  return await client.query.jutsuReskin.findFirst({
    where: eq(jutsuReskin.id, reskinId),
    with: {
      jutsu: {
        with: {
          bloodline: {
            columns: {
              name: true,
            },
          },
        },
      },
      user: {
        columns: {
          username: true,
        },
      },
    },
  });
};

/**
 * Fetch all reskins for a user whose base jutsu still exists
 * @param client - The database client
 * @param userId - The ID of the user to fetch reskins for
 * @returns A promise that resolves to the result of the select
 */
export const fetchUserReskins = async (client: DrizzleClient, userId: string) => {
  // Inner join so reskins whose base jutsu was deleted do not occupy reskin slots
  return await client
    .select(getTableColumns(jutsuReskin))
    .from(jutsuReskin)
    .innerJoin(jutsu, eq(jutsuReskin.jutsuId, jutsu.id))
    .where(eq(jutsuReskin.userId, userId));
};

/** Load variants only for the player's selected reskin and current underlying bloodline. */
export const fetchBloodlineJutsuReskins = async (
  client: DrizzleClient,
  userIds: string[],
) => {
  if (!userIds.length) return [];
  return client
    .select({ userId: userData.userId, jutsu })
    .from(userData)
    .innerJoin(
      jutsu,
      and(
        eq(jutsu.bloodlineReskinId, userData.bloodlineReskinId),
        eq(jutsu.bloodlineId, userData.bloodlineId),
      ),
    )
    .where(inArray(userData.userId, userIds))
    .orderBy(desc(jutsu.updatedAt), asc(jutsu.id));
};

/** Active loadout's jutsuIds, or null when the user has no pointer / join miss. */
export const fetchActiveLoadoutJutsuIds = async (
  client: DrizzleClient,
  userId: string,
): Promise<string[] | null> => {
  const [active] = await client
    .select({ jutsuIds: jutsuLoadout.jutsuIds })
    .from(userData)
    .innerJoin(jutsuLoadout, eq(jutsuLoadout.id, userData.jutsuLoadout))
    .where(and(eq(userData.userId, userId), eq(jutsuLoadout.userId, userId)))
    .limit(1);
  return active?.jutsuIds ?? null;
};

/** Table alias for linked reskin alias joins, keeping its columns distinct from other participants. */
const linkedReskinAlias = alias(jutsu, "linkedReskinName");

/** Table alias for parent jutsu alias joins, keeping its columns distinct from other participants. */
const parentJutsuAlias = alias(jutsu, "parentJutsu");
/** The user's jutsu level transfers inside the quota window; transfers are always logged against `userjutsu`. */
const recentTransfersWhere = (userId: string) =>
  and(
    eq(actionLog.userId, userId),
    eq(actionLog.tableName, "userjutsu"),
    eq(actionLog.relatedMsg, "JutsuLevelTransfer"),
    gte(actionLog.createdAt, secondsFromDate(-JUTSU_TRANSFER_DAYS * DAY_S, new Date())),
  );

/**
 * Build the `actionLog` listing for `getRecentTransfers`, using predicates on `userId`,
 * `tableName`, `relatedMsg` and `createdAt`.
 */
export const listActionLogForGetRecentTransfers = (
  client: Pick<DrizzleClient, "query">,
  ctx: { userId: string },
) => client.query.actionLog.findMany({ where: recentTransfersWhere(ctx.userId) });

/** Execute the database statement for `transferLevel`. */
export const executeTransferredForTransferLevel = (
  client: Pick<DrizzleClient, "execute">,
  toUserJutsu: { id: string; level: number },
  transfer: number,
  cost: 0 | 20,
  user: { updatedAt: Date },
  fromUserJutsu: { id: string; level: number },
  ctx: { userId: string },
) =>
  client.execute(sql`
        UPDATE ${userJutsu} source
        INNER JOIN ${userJutsu} target ON target.id = ${toUserJutsu.id}
        INNER JOIN ${userData} owner ON owner.userId = source.userId
        SET source.level = source.level - ${transfer},
            target.level = target.level + ${transfer},
            owner.reputationPoints = owner.reputationPoints - ${cost},
            owner.updatedAt = ${getNextUserSnapshotAt(user.updatedAt)}
        WHERE source.id = ${fromUserJutsu.id}
          AND source.userId = ${ctx.userId} AND target.userId = ${ctx.userId}
          AND source.level = ${fromUserJutsu.level} AND target.level = ${toUserJutsu.level}
          AND source.level - ${transfer} >= 1
          AND target.level + ${transfer} <= ${JUTSU_TRANSFER_MAX_LEVEL}
          AND (source.finishTraining IS NULL OR source.finishTraining <= NOW(3))
          AND (target.finishTraining IS NULL OR target.finishTraining <= NOW(3))
          AND owner.updatedAt = ${user.updatedAt}
          AND owner.reputationPoints >= ${cost}
      `);

/**
 * Record a jutsu level transfer before its levels move. A free transfer (`freeTransfers`
 * set) is recorded only while fewer than that many free transfers sit in the quota
 * window when the insert runs, so the record claims the free slot and concurrent
 * transfers cannot share one; check `rowsAffected`. The free count is an aggregate in a
 * derived table, which MySQL materializes, so the insert may consult its own table.
 */
export const insertActionLogForTransferLevel = (
  client: Pick<DrizzleClient, "execute">,
  id: string,
  ctx: { userId: string },
  transfer: number,
  fromJutsu: { name: string },
  fromUserJutsu: { level: number },
  toJutsu: { name: string },
  toUserJutsu: { level: number },
  freeTransfers: number | null,
  user: { avatarLight: null | string },
) =>
  insertValuesWhere(
    client,
    actionLog,
    {
      id,
      userId: ctx.userId,
      tableName: "userjutsu",
      changes: [
        `Transferred ${transfer} level(s) from ${fromJutsu.name} (new level: ${fromUserJutsu.level - transfer}) to ${toJutsu.name} (new level: ${toUserJutsu.level + transfer}). ${freeTransfers !== null ? ` ${JUTSU_FREE_TRANSFER_MARKER}` : ""}`,
      ],
      relatedId: ctx.userId,
      relatedMsg: "JutsuLevelTransfer",
      relatedImage: user.avatarLight,
    },
    freeTransfers === null
      ? sql`TRUE`
      : sql`(
          SELECT used.total FROM (
            SELECT COUNT(*) AS total FROM ${actionLog}
            WHERE ${recentTransfersWhere(ctx.userId)}
              AND JSON_SEARCH(${actionLog.changes}, 'one', ${`%${JUTSU_FREE_TRANSFER_MARKER}%`}) IS NOT NULL
          ) AS used
        ) < ${freeTransfers}`,
  );

/** Withdraw the record of a transfer whose levels did not move, returning any free slot it claimed. */
export const deleteActionLogForTransferLevel = (
  client: Pick<DrizzleClient, "delete">,
  id: string,
  ctx: { userId: string },
) =>
  client
    .delete(actionLog)
    .where(and(eq(actionLog.id, id), eq(actionLog.userId, ctx.userId)));

/**
 * Build the `jutsu` listing for `getAllNames`. Hidden jutsu are included only when
 * `allowHidden` (content staff, `fetchCanListHiddenContent`).
 */
export const listJutsuForGetAllNames = (
  client: Pick<DrizzleClient, "query">,
  allowHidden: boolean,
) =>
  client.query.jutsu.findMany({
    where: allowHidden ? undefined : eq(jutsu.hidden, false),
    columns: { id: true, name: true, image: true, injectableInBattle: true },
    orderBy: (table, { asc }) => [asc(table.name)],
  });

/**
 * Build the `jutsu` listing for `getAll` as revisions, whose complete definitions the
 * router attaches from `jutsuDefinitions`. Uses predicates on `jutsuType`. `favoriteIds`
 * come first, then the opening active/queued IDs, then with an `ownerId` that player's
 * jutsu. The owned block keeps catalogue order, so training levels never move rows across
 * offset pages; only a newly owned jutsu shifts them, which callers mark stale.
 */
export const listJutsuRevisionsForGetAll = (
  client: Pick<DrizzleClient, "query">,
  ...listing: GetAllListing
) =>
  client.query.jutsu.findMany({
    ...getAllListingConfig(...listing),
    columns: { id: true },
    extras: (table) => ({ revision: jutsuRevisionSql(table).as("revision") }),
  });

/**
 * Build the `getAll` listing of `listJutsuRevisionsForGetAll` with complete definitions,
 * when a concurrent edit prevents hydration.
 */
export const listJutsuForGetAll = (
  client: Pick<DrizzleClient, "query">,
  ...listing: GetAllListing
) => client.query.jutsu.findMany(getAllListingConfig(...listing));

type GetAllListing = [
  baseFilters: (undefined | SQL<unknown>)[],
  input: { hideAi?: undefined | false | true; limit: number },
  skip: number,
  priority?: { ownerId?: string; favoriteIds?: string[]; trainingIds?: string[] },
];

const getAllListingConfig = (
  ...[baseFilters, input, skip, priority = {}]: GetAllListing
) => {
  const { ownerId, favoriteIds, trainingIds } = priority;
  const owned = sql.identifier("ownedJutsu");
  return {
    where: and(...baseFilters, ...(input.hideAi ? [ne(jutsu.jutsuType, "AI")] : [])),
    // The id breaks updatedAt ties for deterministic offset pages.
    orderBy: (table: (typeof jutsu)["_"]["columns"]) => [
      ...(favoriteIds?.length ? [desc(inArray(table.id, favoriteIds))] : []),
      ...(trainingIds?.length ? [desc(inArray(table.id, trainingIds))] : []),
      ...(ownerId
        ? [
            desc(
              // Relational queries re-alias table columns, so the subquery names its own.
              sql`exists (select 1 from ${userJutsu} ${owned} where ${owned}.${sql.identifier("userId")} = ${ownerId} and ${owned}.${sql.identifier("jutsuId")} = ${table.id})`,
            ),
          ]
        : []),
      desc(table.updatedAt),
      asc(table.id),
    ],
    offset: skip,
    with: { bloodline: { columns: { name: true } } },
    limit: input.limit,
  } as const;
};

/** Build the `jutsuLoadout` insert for `insertMissing`, updating duplicate keys. */
export const insertJutsuLoadoutForInsertMissing = (
  client: Pick<DrizzleClient, "insert">,
  rows: import("@/drizzle/schema").JutsuLoadout[],
) =>
  client
    .insert(jutsuLoadout)
    .values(rows)
    .onDuplicateKeyUpdate({ set: { id: sql`id` } });

/**
 * Build the update listing equipped jutsu in the player's active loadout while it is still
 * empty, so a loadout created or activated after the jutsu were equipped shows them.
 */
export const updateJutsuLoadoutForFillEmptyActive = (
  client: Pick<DrizzleClient, "update" | "select">,
  loadoutId: string,
  userId: string,
  jutsuIds: string[],
) =>
  client
    .update(jutsuLoadout)
    .set({ jutsuIds })
    .where(
      and(
        eq(jutsuLoadout.id, loadoutId),
        eq(jutsuLoadout.userId, userId),
        isActiveJutsuLoadout(client, userId, loadoutId),
        sql`JSON_LENGTH(${jutsuLoadout.jutsuIds}) = 0`,
      ),
    );

/**
 * Build the update giving a player without an active jutsu loadout their first one. AI rules
 * the loadout owns stay its rules; otherwise AI rules the player wrote before owning a loadout
 * become its rules. The loadout fights with them when the player did, and the profile points at
 * the rules the loadout now fights with.
 */
export const updateUserDataForWriteDefaultPointer = (
  client: Pick<DrizzleClient, "execute">,
  id: string,
  ctx: { userId: string },
) => {
  // MySQL may apply the profile pointer before the loadout flag reads it. Both assignments then
  // agree, because the new pointer gives the same answer: keep `fightsWithRules` a fixed point.
  const rules = sql`COALESCE(own.id, ${aiProfile.id})`;
  const fightsWithRules = sql`(${rules} IS NOT NULL AND ${rules} <=> ${userData.aiProfileId})`;
  return client.execute(sql`
    UPDATE ${userData}
    JOIN ${jutsuLoadout} ON ${jutsuLoadout.id} = ${id}
      AND ${jutsuLoadout.userId} = ${userData.userId}
    LEFT JOIN ${aiProfile} AS own ON own.jutsuLoadoutId = ${jutsuLoadout.id}
    LEFT JOIN (
      SELECT ${aiProfile.userId} AS userId, MIN(${aiProfile.id}) AS id FROM ${aiProfile}
      WHERE ${aiProfile.userId} = ${ctx.userId}
        AND ${aiProfile.jutsuLoadoutId} IS NULL AND ${aiProfile.id} <> 'Default'
      GROUP BY ${aiProfile.userId}
    ) AS spare ON spare.userId = ${userData.userId}
    LEFT JOIN ${aiProfile} ON own.id IS NULL
      AND ${aiProfile.userId} = ${userData.userId}
      AND ${aiProfile.jutsuLoadoutId} IS NULL
      AND ${aiProfile.id} = COALESCE(${userData.aiProfileId}, spare.id)
    SET ${userData.jutsuLoadout} = ${jutsuLoadout.id},
        ${userData.aiProfileId} = IF(${fightsWithRules}, ${rules}, NULL),
        ${aiProfile.jutsuLoadoutId} = ${jutsuLoadout.id},
        ${jutsuLoadout.customAi} = ${fightsWithRules}
    WHERE ${userData.userId} = ${ctx.userId} AND ${userData.jutsuLoadout} IS NULL
  `);
};

/** Build the `jutsuLoadout` selection for `importJutsuLoadout`, using the configured predicates. */
export const selectJutsuLoadoutForImportJutsuLoadout = (
  client: Pick<DrizzleClient, "select">,
  guard: undefined | SQL<unknown>,
) =>
  client
    .select({ id: jutsuLoadout.id, jutsuId: userJutsu.jutsuId })
    .from(jutsuLoadout)
    .innerJoin(userData, eq(userData.userId, jutsuLoadout.userId))
    .leftJoin(aiProfile, eq(aiProfile.jutsuLoadoutId, jutsuLoadout.id))
    .leftJoin(
      userJutsu,
      and(eq(userJutsu.userId, userData.userId), eq(userJutsu.equipped, true)),
    )
    .where(guard);

/** Execute the database statement for `importJutsuLoadout`. */
export const executeWriteForImportJutsuLoadout = (
  client: Pick<DrizzleClient, "execute">,
  isActive: boolean,
  preview: { jutsuIds: string[] },
  guard: SQL<unknown> | undefined,
) => {
  const savedIds = sql`CAST(${JSON.stringify(preview.jutsuIds)} AS JSON)`;
  const write = isActive
    ? sql`UPDATE ${jutsuLoadout}
            INNER JOIN ${userData} ON ${userData.userId} = ${jutsuLoadout.userId}
            LEFT JOIN ${aiProfile} ON ${aiProfile.jutsuLoadoutId} = ${jutsuLoadout.id}
            LEFT JOIN ${userJutsu} ON ${userJutsu.userId} = ${userData.userId}
            SET ${jutsuLoadout.jutsuIds} = ${savedIds},
                ${userJutsu.equipped} = CASE WHEN ${inArray(userJutsu.jutsuId, preview.jutsuIds)} THEN 1 ELSE 0 END
            WHERE ${guard}`
    : sql`UPDATE ${jutsuLoadout}
            INNER JOIN ${userData} ON ${userData.userId} = ${jutsuLoadout.userId}
            LEFT JOIN ${aiProfile} ON ${aiProfile.jutsuLoadoutId} = ${jutsuLoadout.id}
            SET ${jutsuLoadout.jutsuIds} = ${savedIds}
            WHERE ${guard}`;
  return client.execute(write);
};

/**
 * Build the minimal reskin-parent catalog, including visibility for the caller's
 * permission filter so the catalog and account can load in parallel.
 */
export const listJutsuForGetReskinParents = (client: Pick<DrizzleClient, "query">) =>
  client.query.jutsu.findMany({
    columns: { id: true, name: true, bloodlineId: true, hidden: true },
    where: and(isNull(jutsu.reskinParentJutsuId), ne(jutsu.jutsuRank, "H")),
    orderBy: asc(jutsu.name),
  });

/** Build the `jutsu` listing for `getLinkedReskins`, using predicates on `bloodlineReskinId`. */
export const listJutsuForGetLinkedReskins = (
  client: Pick<DrizzleClient, "query">,
  input: { id: string },
) =>
  client.query.jutsu.findMany({
    where: eq(jutsu.bloodlineReskinId, input.id),
    orderBy: asc(jutsu.name),
  });

/** Build a bloodline reskin lookup by ID. */
export const findBloodlineReskinById = (
  client: Pick<DrizzleClient, "query">,
  reskinId: string,
) =>
  client.query.bloodlineReskin.findFirst({
    where: eq(bloodlineReskin.id, reskinId),
  });

/** Build the parent-jutsu locking lookup used by the caller transaction when creating a linked reskin. */
export const selectJutsuForCreateLinkedReskin = (
  client: Pick<DrizzleClient, "select">,
  input: { parentId: string },
) => client.select().from(jutsu).where(eq(jutsu.id, input.parentId)).for("update");

/** Build a bloodline reskin lookup that locks the row in the caller’s transaction. */
export const selectBloodlineReskinForUpdate = (
  client: Pick<DrizzleClient, "select">,
  reskinId: string,
) =>
  client
    .select()
    .from(bloodlineReskin)
    .where(eq(bloodlineReskin.id, reskinId))
    .for("update");

/** Build the `jutsu` insert for `createLinkedReskin`. */
export const insertJutsuForCreateLinkedReskin = (
  client: Pick<DrizzleClient, "insert">,
  parent: import("@/drizzle/schema").Jutsu,
  id: string,
  name: string,
  reskin: { id: string },
) =>
  client.insert(jutsu).values({
    ...parent,
    id,
    name,
    createdAt: new Date(),
    updatedAt: new Date(),
    reskinParentJutsuId: parent.id,
    bloodlineReskinId: reskin.id,
    parentJutsuId: null,
    jutsuRank: "H",
    hidden: true,
  });

/** Build the `actionLog` insert for `createLinkedReskin`. */
export const insertActionLogForCreateLinkedReskin = (
  client: Pick<DrizzleClient, "insert">,
  ctx: { userId: string },
  id: string,
  parent: { name: string; image: string },
  reskin: { name: string },
  name: string,
) =>
  client.insert(actionLog).values({
    id: nanoid(),
    userId: ctx.userId,
    tableName: "jutsu",
    relatedId: id,
    changes: [`Created reskin of ${parent.name} for ${reskin.name}`],
    relatedMsg: `Create: ${name}`,
    relatedImage: parent.image,
  });

/** Build the `jutsu` insert for `create`. */
export const insertJutsuForCreate = (
  client: Pick<DrizzleClient, "insert">,
  id: string,
) =>
  client.insert(jutsu).values({
    id,
    name: `New Jutsu - ${id}`,
    description: "New jutsu description",
    battleDescription: "%user uses %jutsu on %target",
    effects: [],
    range: 1,
    requiredRank: "STUDENT",
    requiredLevel: 1,
    target: "OTHER_USER",
    jutsuType: "AI",
    statClassification: "None",
    elementClassification: "None",
    image: IMG_AVATAR_DEFAULT,
  });

/** Build the `jutsu` insert for `clone`. */
export const insertJutsuForClone = (
  client: Pick<DrizzleClient, "insert">,
  source: import("@/drizzle/schema").Jutsu,
  id: string,
  name: string,
) =>
  client.insert(jutsu).values({
    ...source,
    id,
    name,
    hidden: true,
    // Copies start independently; attaching them through the editor validates
    // evolution limits and synchronizes linked-reskin mechanics.
    parentJutsuId: null,
    reskinParentJutsuId: null,
    bloodlineReskinId: null,
    createdAt: new Date(),
    updatedAt: new Date(),
  });

/** Build the `actionLog` insert for `clone`. */
export const insertActionLogForClone = (
  client: Pick<DrizzleClient, "insert">,
  ctx: { userId: string },
  id: string,
  source: { name: string; image: string },
  name: string,
) =>
  client.insert(actionLog).values({
    id: nanoid(),
    userId: ctx.userId,
    tableName: "jutsu",
    relatedId: id,
    changes: [`Cloned from ${source.name}`],
    relatedMsg: `Clone: ${name}`.slice(0, 191),
    relatedImage: source.image,
  });

/** Build the jutsu locking lookup for deletion; the caller coordinates dependent content writes in its transaction. */
export const selectJutsuForDelete = (
  client: Pick<DrizzleClient, "select">,
  input: { id: string },
) =>
  client
    .select({ id: jutsu.id })
    .from(jutsu)
    .where(eq(jutsu.id, input.id))
    .for("update");

/** Build the `jutsu` selection for `delete`, using predicates on `reskinParentJutsuId`. */
export const selectJutsuForDelete2 = (
  client: Pick<DrizzleClient, "select">,
  input: { id: string },
) =>
  client
    .select({ id: jutsu.id })
    .from(jutsu)
    .where(eq(jutsu.reskinParentJutsuId, input.id));

/** Build the `jutsu` deletion for `delete`, using predicates on `id`. */
export const deleteJutsuForDelete = (
  client: Pick<DrizzleClient, "delete">,
  input: { id: string },
) =>
  client
    .delete(jutsu)
    .where(
      and(
        eq(jutsu.id, input.id),
        sql`NOT EXISTS (SELECT 1 FROM ${bloodrightOption} WHERE ${bloodrightOption.jutsuId} = ${input.id})`,
      ),
    );

/** List dependent Bloodright options that must be removed before their source jutsu. */
export const listBloodrightForJutsuRelations = (
  client: Pick<DrizzleClient, "select">,
  jutsuId: string,
) =>
  client
    .select({
      id: bloodrightOption.id,
      name: bloodrightOption.name,
      hidden: bloodrightOption.hidden,
      jutsuHidden: jutsu.hidden,
    })
    .from(bloodrightOption)
    .innerJoin(jutsu, eq(jutsu.id, bloodrightOption.jutsuId))
    .where(eq(bloodrightOption.jutsuId, jutsuId));

/** Build the `userJutsu` deletion for `delete`, using predicates on `jutsuId`. */
export const deleteUserJutsuForDelete = (
  client: Pick<DrizzleClient, "delete">,
  input: { id: string },
) => client.delete(userJutsu).where(eq(userJutsu.jutsuId, input.id));

/** Build the `actionLog` insert for `delete`. */
export const insertActionLogForDelete = (
  client: Pick<DrizzleClient, "insert">,
  ctx: { userId: string },
  entry: { name: string; id: string; image: string },
) =>
  client.insert(actionLog).values({
    id: nanoid(),
    userId: ctx.userId,
    tableName: "jutsu",
    changes: [`Deleted: ${entry.name}`],
    relatedId: entry.id,
    relatedMsg: `Delete: ${entry.name}`,
    relatedImage: entry.image,
  });

/**
 * Build the `userJutsu` deletion for `forget`: the caller's row by `id`, only while no
 * queued training targets its jutsu.
 */
export const deleteUserJutsuForForget = (
  client: Pick<DrizzleClient, "delete" | "select">,
  input: { id: string },
  ctx: { userId: string },
) =>
  client.delete(userJutsu).where(
    and(
      eq(userJutsu.id, input.id),
      eq(userJutsu.userId, ctx.userId),
      notExists(
        client
          .select({ one: sql`1` })
          .from(userQueue)
          .where(
            and(
              eq(userQueue.userId, ctx.userId),
              eq(userQueue.kind, "JUTSU"),
              eq(userQueue.jutsuId, userJutsu.jutsuId),
            ),
          ),
      ),
    ),
  );

/** Build the `userJutsu` lookup that explains a refused `forget`, selecting only `id`. */
export const findUserJutsuForForget = (
  client: Pick<DrizzleClient, "query">,
  input: { id: string },
  ctx: { userId: string },
) =>
  client.query.userJutsu.findFirst({
    columns: { id: true },
    where: and(eq(userJutsu.id, input.id), eq(userJutsu.userId, ctx.userId)),
  });

/** Build the `jutsu` listing for `getEvolutions`, using predicates on `parentJutsuId`. */
export const listJutsuForGetEvolutions = (
  client: Pick<DrizzleClient, "query">,
  input: { jutsuId: string },
) =>
  client.query.jutsu.findMany({
    where: eq(jutsu.parentJutsuId, input.jutsuId),
    orderBy: (table, { asc }) => [asc(table.requiredLevel)],
  });

/** Build the `jutsuReskin` lookup for `evolveJutsu`, selecting only `id`, using predicates on `userId` and `jutsuId`. */
export const findJutsuReskinForEvolveJutsu = (
  client: Pick<DrizzleClient, "query">,
  ctx: { userId: string },
  input: { evolutionJutsuId: string },
) =>
  client.query.jutsuReskin.findFirst({
    where: and(
      eq(jutsuReskin.userId, ctx.userId),
      eq(jutsuReskin.jutsuId, input.evolutionJutsuId),
    ),
    columns: { id: true },
  });

/** Evolve the owned jutsu, persist its quest progress and recover its actor in one guarded update. */
export const updateUserJutsuForEvolveJutsu = (
  client: Pick<DrizzleClient, "execute">,
  input: { evolutionJutsuId: string; userJutsuId: string },
  isRestrictedEquipType: boolean,
  userJutsuObj: { reskinId: null | string; jutsu: { id: string }; level: number },
  conflictingReskin: { id: string } | undefined,
  ctx: { userId: string },
  readiness: ActionReadiness,
  questDataForDb: QuestTrackerType[],
) =>
  client.execute(sql`
  UPDATE ${userData}
  INNER JOIN ${userJutsu} ON ${eq(userJutsu.userId, userData.userId)}
  SET ${actionReadinessSqlSet(readiness, [])}
      ${userData.questData} = CAST(${JSON.stringify(questDataForDb)} AS JSON),
      ${userData.updatedAt} = ${getNextUserSnapshotAt(readiness.initial.updatedAt)},
      ${userJutsu.jutsuId} = ${input.evolutionJutsuId},
      ${userJutsu.level} = 1,
      ${userJutsu.experience} = 0,
      ${userJutsu.finishTraining} = NULL,
      ${isRestrictedEquipType ? sql`${userJutsu.equipped} = FALSE,` : sql``}
      ${userJutsuObj.reskinId && conflictingReskin ? sql`${userJutsu.reskinId} = ${conflictingReskin.id},` : sql``}
      ${userJutsu.updatedAt} = NOW(3)
  WHERE ${and(
    eq(userData.userId, ctx.userId),
    eq(userData.updatedAt, readiness.initial.updatedAt),
    readiness.where ?? eq(userData.status, "AWAKE"),
    eq(userJutsu.id, input.userJutsuId),
    eq(userJutsu.jutsuId, userJutsuObj.jutsu.id),
    eq(userJutsu.level, userJutsuObj.level),
  )}
`);

/** Build the jutsu order update for one loadout. */
export const updateJutsuLoadoutIds = (
  client: Pick<DrizzleClient, "update">,
  jutsuIds: string[],
  loadoutId: string,
) =>
  client
    .update(jutsuLoadout)
    .set({ jutsuIds: jutsuIds })
    .where(eq(jutsuLoadout.id, loadoutId));

/**
 * Build the `jutsuReskin` update for `evolveJutsu`, setting `jutsuId` and `updatedAt`,
 * using predicates on `id` and `userId`.
 */
export const updateJutsuReskinForEvolveJutsu = (
  client: Pick<DrizzleClient, "update">,
  input: { evolutionJutsuId: string },
  userJutsuObj: { reskinId: string },
  ctx: { userId: string },
) =>
  client
    .update(jutsuReskin)
    .set({ jutsuId: input.evolutionJutsuId, updatedAt: new Date() })
    .where(
      and(
        eq(jutsuReskin.id, userJutsuObj.reskinId),
        eq(jutsuReskin.userId, ctx.userId),
      ),
    );

/** Build the `actionLog` insert for `evolveJutsu`. */
export const insertActionLogForEvolveJutsu = (
  client: Pick<DrizzleClient, "insert">,
  ctx: { userId: string },
  userJutsuObj: { jutsu: { name: string } },
  evolutionJutsu: { name: string; image: string },
  input: { evolutionJutsuId: string },
) =>
  client.insert(actionLog).values({
    id: nanoid(),
    userId: ctx.userId,
    tableName: "userJutsu",
    changes: [`Evolved ${userJutsuObj.jutsu.name} into ${evolutionJutsu.name}`],
    relatedId: input.evolutionJutsuId,
    relatedMsg: "JutsuEvolution",
    relatedImage: evolutionJutsu.image,
  });

/** Build the `jutsu` lookup for `update`, selecting only `name` and `id`, using predicates on `name`. */
export const findJutsuForUpdate = (
  client: Pick<DrizzleClient, "query">,
  input: { data: { name: string } },
) =>
  client.query.jutsu.findFirst({
    columns: { name: true, id: true },
    where: eq(jutsu.name, input.data.name),
  });

/** Build the `jutsu` listing for `update`, selecting only `id`, using predicates on `parentJutsuId`. */
export const listJutsuForUpdate = (
  client: Pick<DrizzleClient, "query">,
  input: { data: { parentJutsuId: string } },
) =>
  client.query.jutsu.findMany({
    columns: { id: true },
    where: eq(jutsu.parentJutsuId, input.data.parentJutsuId),
  });

/** Build the `jutsu` listing for `update`, selecting only `id` and `parentJutsuId`, using predicates on `parentJutsuId`. */
export const listJutsuForUpdate2 = (client: Pick<DrizzleClient, "query">) =>
  client.query.jutsu.findMany({
    columns: { id: true, parentJutsuId: true },
    where: isNotNull(jutsu.parentJutsuId),
  });

/** Build the `item` lookup for `update`, selecting only `id` and `bloodlineId`, using predicates on `id`. */
export const findItemForUpdate = (
  client: Pick<DrizzleClient, "query">,
  input: { data: { requiredBloodlineItemId: string } },
) =>
  client.query.item.findFirst({
    columns: { id: true, bloodlineId: true },
    where: eq(item.id, input.data.requiredBloodlineItemId),
  });

/** Build the `petSpecies` lookup for `update`, selecting only `id`, using predicates on `id`. */
export const findPetSpeciesForUpdate = (
  client: Pick<DrizzleClient, "query">,
  input: { data: { requiredPetSpeciesId: string } },
) =>
  client.query.petSpecies.findFirst({
    where: eq(petSpecies.id, input.data.requiredPetSpeciesId),
    columns: { id: true },
  });

/** Build the `petSpecies` listing for `update`, selecting only `id`, using predicates on `defaultJutsuIds`. */
export const listPetSpeciesForUpdate = (
  client: Pick<DrizzleClient, "query">,
  input: { id: string },
) =>
  client.query.petSpecies.findMany({
    // Retired species still keep defaults used by their owned companions.
    columns: { id: true },
    where: sql`JSON_CONTAINS(${petSpecies.defaultJutsuIds}, JSON_QUOTE(${input.id}))`,
  });

/** Build the `userJutsu` update for `update`, setting `equipped`, using predicates on `jutsuId`. */
export const updateUserJutsuForUpdate = (
  client: Pick<DrizzleClient, "update">,
  entry: { id: string },
) =>
  client
    .update(userJutsu)
    .set({ equipped: false })
    .where(eq(userJutsu.jutsuId, entry.id));

/** Build the `jutsuReskin` lookup for `adjustUserJutsu`, using predicates on `id` and `jutsuId`. */
export const findJutsuReskinForAdjustUserJutsu = (
  client: Pick<DrizzleClient, "query">,
  input: { reskinId: string; jutsuId: string },
) =>
  client.query.jutsuReskin.findFirst({
    where: and(
      eq(jutsuReskin.id, input.reskinId),
      eq(jutsuReskin.jutsuId, input.jutsuId),
    ),
  });

/** Build the `userJutsu` update for `adjustUserJutsu`, using predicates on `userId` and `jutsuId`. */
export const updateUserJutsuForAdjustUserJutsu = (
  client: Pick<DrizzleClient, "update">,
  updateFields: { level: number; updatedAt: Date; reskinId: undefined | null | string },
  input: { userId: string; jutsuId: string },
) =>
  client
    .update(userJutsu)
    .set(updateFields)
    .where(
      and(eq(userJutsu.userId, input.userId), eq(userJutsu.jutsuId, input.jutsuId)),
    );

/** Build the `actionLog` insert for `adjustUserJutsu`. */
export const insertActionLogForAdjustUserJutsu = (
  client: Pick<DrizzleClient, "insert">,
  ctx: { userId: string },
  changes: string[],
  input: { userId: string },
  userjutsu: { jutsu: { name: string; image: string } },
) =>
  client.insert(actionLog).values({
    id: nanoid(),
    userId: ctx.userId,
    tableName: "user",
    changes,
    relatedId: input.userId,
    relatedMsg: `Update: ${userjutsu.jutsu.name}`,
    relatedImage: userjutsu.jutsu.image,
  });

/**
 * Advance an owned jutsu one level and debit its training cost in one joined statement, so
 * a lost level race or balance leaves both rows unchanged. Both rows change on success,
 * except that a free level changes only the jutsu row; zero affected rows means a guard failed.
 */
export const trainOwnedJutsuLevelAtomically = (
  client: Pick<DrizzleClient, "execute">,
  trainingStartedAt: Date,
  finishTraining: Date,
  userjutsuObj: { id: string; level: number },
  cost: number,
  ctx: { userId: string },
  readiness?: ActionReadinessWrite,
) =>
  client.execute(sql`
    UPDATE ${userJutsu}
    INNER JOIN ${userData} ON ${userData.userId} = ${userJutsu.userId}
    SET ${actionReadinessSqlSet(readiness, [])}
        ${userJutsu.level} = ${userJutsu.level} + 1,
        ${userJutsu.trainingStartedAt} = ${trainingStartedAt},
        ${userJutsu.finishTraining} = ${finishTraining},
        ${userJutsu.updatedAt} = ${trainingStartedAt},
        ${userData.money} = ${userData.money} - ${cost}
    WHERE ${and(
      eq(userJutsu.id, userjutsuObj.id),
      eq(userJutsu.userId, ctx.userId),
      eq(userJutsu.level, userjutsuObj.level),
      gte(userData.money, cost),
      readiness?.where,
    )}
  `);

/** Build the `userJutsu` insert for `startTraining`, updating duplicate keys. */
export const insertUserJutsuForStartTraining = (
  client: Pick<DrizzleClient, "insert">,
  newUserJutsuId: string,
  ctx: { userId: string },
  input: { jutsuId: string },
  trainingStartedAt: Date,
  finishTraining: Date,
  canAutoEquip: false | true,
) =>
  client
    .insert(userJutsu)
    .values({
      id: newUserJutsuId,
      userId: ctx.userId,
      jutsuId: input.jutsuId,
      trainingStartedAt,
      finishTraining,
      equipped: canAutoEquip,
    })
    .onDuplicateKeyUpdate({ set: { id: sql`id` } });

/** Build the `userJutsu` selection for `startTraining`, using predicates on `userId` and `jutsuId`. */
export const selectUserJutsuForStartTraining = (
  client: Pick<DrizzleClient, "select">,
  ctx: { userId: string },
  input: { jutsuId: string },
) =>
  client
    .select({ id: userJutsu.id })
    .from(userJutsu)
    .where(and(eq(userJutsu.userId, ctx.userId), eq(userJutsu.jutsuId, input.jutsuId)))
    .limit(1);

/** Build the `userJutsu` update for `stopTraining`, using predicates on `id` and `userId`. */
export const updateUserJutsuForStopTraining = (
  client: Pick<DrizzleClient, "update">,
  userjutsuObj: { id: string },
  ctx: { userId: string },
) =>
  client
    .update(userJutsu)
    .set({
      level: sql`${userJutsu.level} - 1`,
      finishTraining: null,
      updatedAt: new Date(),
    })
    .where(and(eq(userJutsu.id, userjutsuObj.id), eq(userJutsu.userId, ctx.userId)));

/** Build the `userJutsu` selection for `fetchOwned`, using predicates on `userId`. */
export const selectUserJutsuForFetchOwned = (
  client: Pick<DrizzleClient, "select">,
  ctx: { userId: string },
) =>
  client
    .select({ jutsuId: userJutsu.jutsuId, level: userJutsu.level })
    .from(userJutsu)
    .where(eq(userJutsu.userId, ctx.userId));

/**
 * Clear equipped jutsu and the owner's active loadout together, so loadout selection
 * cannot commit between the equipment clear and the active-pointer lookup.
 * Join equipment before the shared loadout so every owned jutsu row is updated.
 */
export const executeUnequipAllJutsus = (
  client: Pick<DrizzleClient, "execute">,
  userId: string,
) =>
  client.execute(sql`
    UPDATE ${userData}
    LEFT JOIN ${userJutsu} ON ${userJutsu.userId} = ${userData.userId}
    LEFT JOIN ${jutsuLoadout}
      ON ${jutsuLoadout.id} = ${userData.jutsuLoadout}
      AND ${jutsuLoadout.userId} = ${userData.userId}
    SET ${userJutsu.equipped} = false, ${jutsuLoadout.jutsuIds} = JSON_ARRAY()
    WHERE ${userData.userId} = ${userId}
  `);

/**
 * Store a changed order of the active loadout and flip only the equipped flags it changes,
 * in one statement. It writes nothing unless the loadout is still active, still holds
 * `expectedJutsuIds`, exactly `expectedEquippedIds` are equipped, and the slot allowance
 * an equip was checked against is unchanged. The equipment count reads under lock, so a
 * concurrent equip is either seen here or sees this one.
 * The two affected jutsu join under their own aliases: the join yields a single row, so no
 * assignment can change what the guard of a further row reads.
 */
export const executeArrangeJutsuLoadout = (
  client: Pick<DrizzleClient, "execute">,
  input: {
    userId: string;
    loadoutId: string;
    expectedJutsuIds: string[];
    expectedEquippedIds: string[];
    jutsuIds: string[];
    equip?: {
      jutsuId: string;
      allowance: Pick<
        UserData,
        "rank" | "federalStatus" | "staffAccount" | "extraJutsuSlots"
      >;
    };
    unequipId?: string;
  },
) => {
  const { userId, equip, unequipId } = input;
  const joins = [
    sql`INNER JOIN ${userData} ON ${userData.userId} = ${jutsuLoadout.userId}`,
  ];
  const assignments = [
    sql`${jutsuLoadout.jutsuIds} = CAST(${JSON.stringify(input.jutsuIds)} AS JSON)`,
  ];
  if (equip) {
    joins.push(sql`INNER JOIN ${userJutsu} AS ${incomingUserJutsu}
      ON ${incomingUserJutsu.userId} = ${userData.userId}
      AND ${incomingUserJutsu.jutsuId} = ${equip.jutsuId}`);
    // updatedAt stays: an equip that waited for this write ranks itself later by it and
    // gives up the slot; see equipCapRollbackGuardSql.
    assignments.push(sql`${incomingUserJutsu.equipped} = true`);
  }
  if (unequipId !== undefined) {
    joins.push(sql`INNER JOIN ${userJutsu} AS ${outgoingUserJutsu}
      ON ${outgoingUserJutsu.userId} = ${userData.userId}
      AND ${outgoingUserJutsu.jutsuId} = ${unequipId}`);
    assignments.push(sql`${outgoingUserJutsu.equipped} = false`);
  }
  const guard = and(
    eq(jutsuLoadout.id, input.loadoutId),
    eq(userData.userId, userId),
    eq(userData.jutsuLoadout, input.loadoutId),
    sql`${jutsuLoadout.jutsuIds} = CAST(${JSON.stringify(input.expectedJutsuIds)} AS JSON)`,
    equippedJutsuMatchSql(userId, input.expectedEquippedIds),
    equip &&
      and(
        eq(userData.rank, equip.allowance.rank),
        eq(userData.federalStatus, equip.allowance.federalStatus),
        eq(userData.staffAccount, equip.allowance.staffAccount),
        eq(userData.extraJutsuSlots, equip.allowance.extraJutsuSlots),
      ),
  );
  return client.execute(sql`
    UPDATE ${jutsuLoadout}
    ${sql.join(joins, sql` `)}
    SET ${sql.join(assignments, sql`, `)}
    WHERE ${guard}
  `);
};

/** Build the `userJutsu` update for `toggleEquip`, setting `equipped`, using predicates on `id`, `userId`, `equipped`. */
export const updateUserJutsuForToggleEquip = (
  client: Pick<DrizzleClient, "update" | "select">,
  input: { userJutsuId: string },
  ctx: { userId: string },

  userjutsuObj: { jutsuId: string },
) =>
  client
    .update(userJutsu)
    .set({ equipped: false })
    .where(
      and(
        eq(userJutsu.id, input.userJutsuId),
        eq(userJutsu.userId, ctx.userId),
        eq(userJutsu.equipped, true),
        activeJutsuLoadoutLacksJutsu(client, ctx.userId, userjutsuObj.jutsuId),
      ),
    );

/** Build the `jutsuLoadout` update for `setLoadoutHotkeys`, using predicates on `id` and `userId`. */
export const updateJutsuLoadoutForSetLoadoutHotkeys = (
  client: Pick<DrizzleClient, "update">,
  input: { id: string; hotkeys: Record<string, string> },
  ctx: { userId: string },
) =>
  client
    .update(jutsuLoadout)
    .set({ hotkeys: input.hotkeys })
    .where(and(eq(jutsuLoadout.id, input.id), eq(jutsuLoadout.userId, ctx.userId)));

/** Build the `jutsuLoadout` update for `renameLoadout`, setting `name`, using predicates on `id` and `userId`. */
export const updateJutsuLoadoutForRenameLoadout = (
  client: Pick<DrizzleClient, "update">,
  name: string,
  input: { id: string },
  ctx: { userId: string },
) =>
  client
    .update(jutsuLoadout)
    .set({ name })
    .where(and(eq(jutsuLoadout.id, input.id), eq(jutsuLoadout.userId, ctx.userId)));

/** Build the `jutsuLoadout` lookup for `renameLoadout`, selecting only `id`, using predicates on `id` and `userId`. */
export const findJutsuLoadoutForRenameLoadout = (
  client: Pick<DrizzleClient, "query">,
  input: { id: string },
  ctx: { userId: string },
) =>
  client.query.jutsuLoadout.findFirst({
    columns: { id: true },
    where: and(eq(jutsuLoadout.id, input.id), eq(jutsuLoadout.userId, ctx.userId)),
  });

/** Build the `jutsuReskin` update for `createReskin`, using predicates on `id`. */
export const updateJutsuReskinForCreateReskin = (
  client: Pick<DrizzleClient, "update">,
  input: {
    name?: undefined | string;
    description?: undefined | string;
    battleDescription?: undefined | string;
  },
  resolvedImage: string,
  existingReskin: { id: string },
) =>
  client
    .update(jutsuReskin)
    .set({
      name: input.name,
      description: input.description,
      battleDescription: input.battleDescription,
      image: resolvedImage,
      updatedAt: new Date(),
    })
    .where(eq(jutsuReskin.id, existingReskin.id));

/** Build a reskin update for one owned jutsu, refreshing its update timestamp. */
export const setUserJutsuReskin = (
  client: Pick<DrizzleClient, "update">,
  reskinId: string,
  jutsuId: string,
  userId: string,
) =>
  client
    .update(userJutsu)
    .set({
      reskinId: reskinId,
      updatedAt: new Date(),
    })
    .where(and(eq(userJutsu.jutsuId, jutsuId), eq(userJutsu.userId, userId)));

/** Build the `jutsuReskin` insert for `createReskin`. */
export const insertJutsuReskinForCreateReskin = (
  client: Pick<DrizzleClient, "insert">,
  reskinId: string,
  ctx: { userId: string },
  jutsuData: {
    id: string;
    name: string;
    description: string;
    battleDescription: string;
  },
  input: {
    name?: undefined | string;
    description?: undefined | string;
    battleDescription?: undefined | string;
  },
  resolvedImage: string,
) =>
  client.insert(jutsuReskin).values({
    id: reskinId,
    userId: ctx.userId,
    jutsuId: jutsuData.id,
    name: input.name ?? jutsuData.name,
    description: input.description ?? jutsuData.description,
    battleDescription: input.battleDescription ?? jutsuData.battleDescription,
    image: resolvedImage,
    createdAt: new Date(),
    updatedAt: new Date(),
  });

/** Build the `userData` debit for `createReskin`, guarded by the user's reputation balance. */
export const updateUserDataForCreateReskin = (
  client: Pick<DrizzleClient, "update">,
  ctx: { userId: string },
) =>
  client
    .update(userData)
    .set({
      reputationPoints: sql`${userData.reputationPoints} - ${COST_RESKIN_JUTSU}`,
    })
    .where(
      and(
        eq(userData.userId, ctx.userId),
        gte(userData.reputationPoints, COST_RESKIN_JUTSU),
      ),
    );

/** Build the `userData` selection for `updateReskin`, using predicates on `username`. */
export const selectUserDataForUpdateReskin = (
  client: Pick<DrizzleClient, "select">,
  username: string,
) =>
  client
    .select({ userId: userData.userId })
    .from(userData)
    .where(eq(userData.username, username));

/** Build the `jutsu` lookup for `updateReskin`, selecting only `id` and `name`, using predicates on `id`. */
export const findJutsuForUpdateReskin = (
  client: Pick<DrizzleClient, "query">,
  jutsuId: string,
) =>
  client.query.jutsu.findFirst({
    columns: { id: true, name: true },
    where: eq(jutsu.id, jutsuId),
  });

/** Build the `jutsuReskin` lookup for `updateReskin`, selecting only `id`, using predicates on `userId`, `jutsuId`, `id`. */
export const findJutsuReskinForUpdateReskin = (
  client: Pick<DrizzleClient, "query">,
  targetUserId: ReturnType<typeof selectUserDataForUpdateReskin>,
  jutsuId: string,
  input: { reskinId: string },
) =>
  client.query.jutsuReskin.findFirst({
    columns: { id: true },
    where: and(
      eq(jutsuReskin.userId, targetUserId),
      eq(jutsuReskin.jutsuId, jutsuId),
      ne(jutsuReskin.id, input.reskinId),
    ),
  });

/**
 * Build the `userJutsu` lookup for `updateReskin`, selecting only `id` and `reskinId`,
 * using predicates on `userId` and `jutsuId`.
 */
export const findUserJutsuForUpdateReskin = (
  client: Pick<DrizzleClient, "query">,
  targetUserId: ReturnType<typeof selectUserDataForUpdateReskin>,
  jutsuId: string,
) =>
  client.query.userJutsu.findFirst({
    columns: { id: true, reskinId: true },
    where: and(eq(userJutsu.userId, targetUserId), eq(userJutsu.jutsuId, jutsuId)),
  });

/** Build the `userJutsu` listing for `updateReskin`, using predicates on `reskinId`. */
export const listUserJutsuForUpdateReskin = (
  client: Pick<DrizzleClient, "query">,
  input: { reskinId: string },
) =>
  client.query.userJutsu.findMany({
    columns: { id: true, userId: true, jutsuId: true },
    where: eq(userJutsu.reskinId, input.reskinId),
  });

/** Build the `actionLog` insert for `updateReskin`. */
export const insertActionLogForUpdateReskin = (
  client: Pick<DrizzleClient, "insert">,
  ctx: { userId: string },
  aiCheck: { comment: string },
  reskin: { jutsuId: string; image: string },
  reason: string,
) =>
  client.insert(actionLog).values({
    id: nanoid(),
    userId: ctx.userId,
    tableName: "jutsu",
    changes: [`Reskin update rejected by AI: ${aiCheck.comment}`],
    relatedId: reskin.jutsuId,
    relatedMsg: clampActionLogText(`Reskin update rejected by AI: ${reason}`),
    relatedImage: reskin.image,
  });

/** Build the `jutsuReskin` update for `updateReskin`, using predicates on `id`. */
export const updateJutsuReskinForUpdateReskin = (
  client: Pick<DrizzleClient, "update">,
  targetUser: { userId: string },
  targetJutsu: { id: string },
  cosmetics: z.infer<typeof jutsuReskinBaseSchema>,
  reskin: { image: string; id: string },
) =>
  client
    .update(jutsuReskin)
    .set({
      userId: targetUser.userId,
      jutsuId: targetJutsu.id,
      name: cosmetics.name,
      description: cosmetics.description,
      battleDescription: cosmetics.battleDescription,
      image: cosmetics.image ?? reskin.image,
      updatedAt: new Date(),
    })
    .where(eq(jutsuReskin.id, reskin.id));

/**
 * Build the `userJutsu` update for `updateReskin`, setting `reskinId` and `updatedAt`,
 * using predicates on `id` and `reskinId`.
 */
export const updateUserJutsuForUpdateReskin = (
  client: Pick<DrizzleClient, "update">,
  detachIds: string[],
  reskin: { id: string },
) =>
  client
    .update(userJutsu)
    .set({ reskinId: null, updatedAt: new Date() })
    .where(and(inArray(userJutsu.id, detachIds), eq(userJutsu.reskinId, reskin.id)));

/** Build the `userJutsu` update for `updateReskin`, setting `reskinId` and `updatedAt`, using predicates on `id`. */
export const updateUserJutsuForUpdateReskin2 = (
  client: Pick<DrizzleClient, "update">,
  reskin: { id: string },
  targetUserJutsu: { id: string },
) =>
  client
    .update(userJutsu)
    .set({ reskinId: reskin.id, updatedAt: new Date() })
    .where(eq(userJutsu.id, targetUserJutsu.id));

/** Build the `actionLog` insert for `updateReskin`. */
export const insertActionLogForUpdateReskin2 = (
  client: Pick<DrizzleClient, "insert">,
  ctx: { userId: string },
  diff: string[],
  targetJutsu: { id: string; name: string },
  cosmetics: { image?: undefined | string },
  reskin: { image: string },
) =>
  client.insert(actionLog).values({
    id: nanoid(),
    userId: ctx.userId,
    tableName: "jutsu",
    changes: diff,
    relatedId: targetJutsu.id,
    relatedMsg: `Reskin updated: ${targetJutsu.name}`,
    relatedImage: cosmetics.image ?? reskin.image,
  });

/** Build the `jutsuReskin` selection for `getAllReskins`, using predicates on `id`. */
export const selectJutsuReskinForGetAllReskins = (
  client: Pick<DrizzleClient, "select">,
  jutsuFilters: undefined | SQL<unknown>,
  skip: number,
  input: { limit: number },
) =>
  client
    .select({
      reskin: jutsuReskin,
      jutsu: jutsu,
      bloodlineName: bloodline.name,
      userUsername: userData.username,
    })
    .from(jutsuReskin)
    .leftJoin(jutsu, eq(jutsuReskin.jutsuId, jutsu.id))
    .leftJoin(bloodline, eq(jutsu.bloodlineId, bloodline.id))
    .innerJoin(userData, eq(jutsuReskin.userId, userData.userId))
    .where(jutsuFilters ? or(isNull(jutsu.id), jutsuFilters) : undefined)
    .orderBy(asc(isNotNull(jutsu.id)), desc(jutsuReskin.updatedAt))
    .offset(skip)
    .limit(input.limit);

/** Build the `jutsuReskin` listing for `getReskinsForJutsu`, using predicates on `jutsuId`. */
export const listJutsuReskinForGetReskinsForJutsu = (
  client: Pick<DrizzleClient, "query">,
  input: { jutsuId: string },
) =>
  client.query.jutsuReskin.findMany({
    where: eq(jutsuReskin.jutsuId, input.jutsuId),
    orderBy: (table, { desc }) => [desc(table.updatedAt)],
    with: {
      user: {
        columns: { username: true },
      },
    },
  });

/** Build the `userJutsu` listing for `getReskin`, selecting only `userId` and `jutsuId`, using predicates on `reskinId`. */
export const listUserJutsuForGetReskin = (
  client: Pick<DrizzleClient, "query">,
  input: { reskinId: string },
) =>
  client.query.userJutsu.findMany({
    columns: { userId: true, jutsuId: true },
    where: eq(userJutsu.reskinId, input.reskinId),
  });

/** Build the `userJutsu` lookup for `removeReskin`, using predicates on `id` and `userId`. */
export const findUserJutsuForRemoveReskin = (
  client: Pick<DrizzleClient, "query">,
  input: { userJutsuId: string },
  ctx: { userId: string },
) =>
  client.query.userJutsu.findFirst({
    where: and(eq(userJutsu.id, input.userJutsuId), eq(userJutsu.userId, ctx.userId)),
    with: { activeReskin: true },
  });

/**
 * Build the `userJutsu` update for `removeReskin`, setting `reskinId` and `updatedAt`,
 * using predicates on `id` and `userId`.
 */
export const updateUserJutsuForRemoveReskin = (
  client: Pick<DrizzleClient, "update">,
  input: { userJutsuId: string },
  ctx: { userId: string },
) =>
  client
    .update(userJutsu)
    .set({
      reskinId: null,
      updatedAt: new Date(),
    })
    .where(and(eq(userJutsu.id, input.userJutsuId), eq(userJutsu.userId, ctx.userId)));

/** Match content whose `effects` hold an `injectjutsus` tag naming this jutsu. */
const injectsJutsuSql = (effects: AnyMySqlColumn, jutsuId: string) =>
  sql`JSON_SEARCH(${effects}, 'one', ${jutsuId}, NULL, '$[*].jutsuIds[*]') IS NOT NULL
      AND JSON_SEARCH(${effects}, 'one', 'injectjutsus', NULL, '$[*].type') IS NOT NULL`;

/** Build the `jutsu` listing for `getJutsuRelations`, selecting `id`, `name` and `hidden`, using predicates on `effects`. */
export const listJutsuForGetJutsuRelations = (
  client: Pick<DrizzleClient, "query">,
  jutsuId: string,
) =>
  client.query.jutsu.findMany({
    columns: { id: true, name: true, hidden: true },
    where: injectsJutsuSql(jutsu.effects, jutsuId),
  });

/** Build the `bloodline` listing for `getJutsuRelations`, selecting `id`, `name` and `hidden`, using predicates on `effects`. */
export const listBloodlineForGetJutsuRelations = (
  client: Pick<DrizzleClient, "query">,
  jutsuId: string,
) =>
  client.query.bloodline.findMany({
    columns: { id: true, name: true, hidden: true },
    where: injectsJutsuSql(bloodline.effects, jutsuId),
  });

/** Load injecting skills with their folder visibility so relation listings share the skill catalogue's access rules. */
export const listSkillTreeForGetJutsuRelations = (
  client: Pick<DrizzleClient, "query">,
  jutsuId: string,
) =>
  client.query.skillTree.findMany({
    columns: { id: true, name: true, hidden: true },
    with: { folder: { columns: { hidden: true } } },
    where: injectsJutsuSql(skillTree.effects, jutsuId),
  });

/** Build the `item` listing for `getJutsuRelations`, selecting `id`, `name` and `hidden`, using predicates on `effects`. */
export const listItemForGetJutsuRelations = (
  client: Pick<DrizzleClient, "query">,
  jutsuId: string,
) =>
  client.query.item.findMany({
    columns: { id: true, name: true, hidden: true },
    where: injectsJutsuSql(item.effects, jutsuId),
  });

/** Build the `userJutsu` selection for `getJutsuRelations`, using predicates on `jutsuId` and `isAi`. */
export const selectUserJutsuForGetJutsuRelations = (
  client: Pick<DrizzleClient, "select">,
  jutsuId: string,
) =>
  client
    .select({
      name: userData.username,
      id: userData.userId,
    })
    .from(userJutsu)
    .innerJoin(userData, eq(userJutsu.userId, userData.userId))
    .where(and(eq(userJutsu.jutsuId, jutsuId), eq(userData.isAi, true)));

/** Build the `quest` listing for `getJutsuRelations`, selecting `id`, `name` and `hidden`, using predicates on `content`. */
export const listQuestForGetJutsuRelations = (
  client: Pick<DrizzleClient, "query">,
  jutsuId: string,
) =>
  client.query.quest.findMany({
    columns: { id: true, name: true, hidden: true },
    where: sql`(
        JSON_SEARCH(${quest.content}, 'one', ${jutsuId}, NULL, '$.reward.reward_jutsus[*]') IS NOT NULL
        OR JSON_SEARCH(${quest.content}, 'one', ${jutsuId}, NULL, '$.objectives[*].reward_jutsus[*]') IS NOT NULL
      )`,
  });

/**
 * Build the `jutsu` listing for `getJutsuRelations`, selecting `id`, `name` and `hidden`,
 * using predicates on `parentJutsuId`.
 */
export const listJutsuForGetJutsuRelations2 = (
  client: Pick<DrizzleClient, "query">,
  jutsuId: string,
) =>
  client.query.jutsu.findMany({
    columns: { id: true, name: true, hidden: true },
    where: eq(jutsu.parentJutsuId, jutsuId),
  });

/**
 * Build the `jutsu` listing for `getJutsuRelations`, selecting `id`, `name` and `hidden`,
 * using predicates on `reskinParentJutsuId`.
 */
export const listJutsuForGetJutsuRelations3 = (
  client: Pick<DrizzleClient, "query">,
  jutsuId: string,
) =>
  client.query.jutsu.findMany({
    columns: { id: true, name: true, hidden: true },
    where: eq(jutsu.reskinParentJutsuId, jutsuId),
  });

/** Build the `jutsuReskin` selection for `getJutsuRelations`, using predicates on `jutsuId`. */
export const selectJutsuReskinForGetJutsuRelations = (
  client: Pick<DrizzleClient, "select">,
  jutsuId: string,
) =>
  client
    .select({
      id: jutsuReskin.id,
      name: sql<string>`CONCAT(${jutsuReskin.name}, ' (', COALESCE(${userData.username}, ${jutsuReskin.userId}), ')')`,
    })
    .from(jutsuReskin)
    .leftJoin(userData, eq(jutsuReskin.userId, userData.userId))
    .where(eq(jutsuReskin.jutsuId, jutsuId));

/** Build the `jutsu` listing for `prepareJutsuLoadoutImport`, using predicates on `id`. */
export const listJutsuForPrepareJutsuLoadoutImport = (
  client: Pick<DrizzleClient, "query">,
  jutsuIds: string[],
) =>
  client.query.jutsu.findMany({
    where: inArray(jutsu.id, jutsuIds),
    columns: { id: true, name: true, hidden: true },
  });

/** Build the `userData` selection for `fetchUserJutsus`, using predicates on `userId`, `reskinParentJutsuId`, `id`. */
export const selectUserDataForFetchUserJutsus = (
  client: Pick<DrizzleClient, "select">,
  userId: string,
) =>
  client
    .select({ name: linkedReskinAlias.name })
    .from(userData)
    .innerJoin(
      linkedReskinAlias,
      and(
        eq(linkedReskinAlias.bloodlineReskinId, userData.bloodlineReskinId),
        eq(linkedReskinAlias.bloodlineId, userData.bloodlineId),
      ),
    )
    .where(
      and(
        eq(userData.userId, userId),
        eq(linkedReskinAlias.reskinParentJutsuId, jutsu.id),
      ),
    )
    .orderBy(desc(linkedReskinAlias.updatedAt), asc(linkedReskinAlias.id))
    .limit(1);

/**
 * Build the `userJutsu` selection for `fetchUserJutsus`, using predicates on `userId` and
 * `jutsuType`. Jutsu and bloodline columns appear as revisions; `fetchUserJutsus` attaches
 * the cached definitions.
 */
export const selectUserJutsuForFetchUserJutsus = (
  client: Pick<DrizzleClient, "select">,
  userId: string,
  inventoryFilter: undefined | SQL<unknown>,
) =>
  selectUserJutsus(client, userId, inventoryFilter, {
    Jutsu: { id: jutsu.id, revision: jutsuRevisionSql() },
    Bloodline: { id: bloodline.id, revision: bloodlineRevisionSql() },
  });

/** Build the `userJutsu` selection with joined definitions, when a concurrent edit prevents hydration. */
export const selectUserJutsuWithDefinitionsForFetchUserJutsus = (
  client: Pick<DrizzleClient, "select">,
  userId: string,
  inventoryFilter: undefined | SQL<unknown>,
) =>
  selectUserJutsus(client, userId, inventoryFilter, {
    Jutsu: jutsu,
    Bloodline: bloodline,
  });

/**
 * Build the `jutsu` selection of injectable-in-battle jutsu as revisions, whose complete
 * definitions `initiateBattle` attaches from `jutsuDefinitions`.
 */
export const selectInjectableJutsuRevisions = (client: Pick<DrizzleClient, "select">) =>
  client
    .select({ id: jutsu.id, revision: jutsuRevisionSql() })
    .from(jutsu)
    .where(eq(jutsu.injectableInBattle, true));

/** Build the `jutsu` selection of complete definitions and their revisions for `jutsuDefinitions`. */
export const selectJutsuDefinitions = (
  client: Pick<DrizzleClient, "select">,
  jutsuIds: string[],
) =>
  client
    .select({ definition: jutsu, revision: jutsuRevisionSql() })
    .from(jutsu)
    .where(inArray(jutsu.id, jutsuIds));

/** Build the `bloodline` selection of complete definitions and their revisions for `bloodlineDefinitions`. */
export const selectBloodlineDefinitions = (
  client: Pick<DrizzleClient, "select">,
  bloodlineIds: string[],
) =>
  client
    .select({ definition: bloodline, revision: bloodlineRevisionSql() })
    .from(bloodline)
    .where(inArray(bloodline.id, bloodlineIds));

const jutsuRevisionSql = revisionSql(jutsu);
const bloodlineRevisionSql = revisionSql(bloodline);

const selectUserJutsus = <
  Definitions extends {
    Jutsu: typeof jutsu | { id: typeof jutsu.id; revision: SQL<string> };
    Bloodline: typeof bloodline | { id: typeof bloodline.id; revision: SQL<string> };
  },
>(
  client: Pick<DrizzleClient, "select">,
  userId: string,
  inventoryFilter: undefined | SQL<unknown>,
  definitions: Definitions,
) =>
  client
    .select({
      UserJutsu: userJutsu,
      ...definitions,
      JutsuReskin: jutsuReskin,
      // Only the grandparent id is read from the parent jutsu.
      parentJutsu: { parentJutsuId: parentJutsuAlias.parentJutsuId },
    })
    .from(userJutsu)
    .innerJoin(jutsu, eq(userJutsu.jutsuId, jutsu.id))
    .leftJoin(bloodline, eq(jutsu.bloodlineId, bloodline.id))
    .leftJoin(jutsuReskin, eq(userJutsu.reskinId, jutsuReskin.id))
    .leftJoin(parentJutsuAlias, eq(jutsu.parentJutsuId, parentJutsuAlias.id))
    .where(
      and(eq(userJutsu.userId, userId), ne(jutsu.jutsuType, "AI"), inventoryFilter),
    )
    .orderBy(desc(userJutsu.level));

/** Execute the database statement for `selectJutsuLoadout`. */
export const executeRowsForSelectJutsuLoadout = (
  client: Pick<DrizzleClient, "execute">,
  loadout: { id: string },
  equippedAssignment: SQL<unknown>,
  user: { userId: string },
) =>
  client.execute(sql`
    UPDATE ${userData}
    JOIN ${jutsuLoadout} ON ${jutsuLoadout.id} = ${loadout.id}
      AND ${jutsuLoadout.userId} = ${userData.userId}
    LEFT JOIN ${aiProfile} ON ${aiProfile.jutsuLoadoutId} = ${jutsuLoadout.id}
      AND ${aiProfile.userId} = ${userData.userId}
    LEFT JOIN ${userJutsu} ON ${userJutsu.userId} = ${userData.userId}
    SET ${userData.jutsuLoadout} = ${jutsuLoadout.id},
        ${userData.aiProfileId} = IF(${jutsuLoadout.customAi}, ${aiProfile.id}, NULL),
        ${userJutsu.equipped} = ${equippedAssignment}
    WHERE ${userData.userId} = ${user.userId}
  `);

/** Read back the loadout and AI rules `selectJutsuLoadout` stored on the profile. */
export const fetchUserDataForSelectJutsuLoadout = (
  client: DrizzleClient,
  userId: string,
) =>
  client.query.userData.findFirst({
    where: eq(userData.userId, userId),
    columns: { jutsuLoadout: true, aiProfileId: true },
  });

/**
 * Build the `userJutsu` update for `rollbackEquipIfOverCap`, setting `equipped`, using
 * predicates on `id`, `userId`, `equipped`.
 */
export const updateUserJutsuForRollbackEquipIfOverCap = (
  client: Pick<DrizzleClient, "update">,
  userJutsuId: string,
  userId: string,

  maxEquip: number,
  flags: import("@/libs/jutsu").JutsuCapFlags,
  caps: JutsuEquipCap[],
) =>
  client
    .update(userJutsu)
    .set({ equipped: false })
    .where(
      and(
        eq(userJutsu.id, userJutsuId),
        eq(userJutsu.userId, userId),
        eq(userJutsu.equipped, true),
        equipCapRollbackGuardSql(userId, maxEquip, flags, caps),
      ),
    );

/**
 * Build the `userJutsu` update for `tryEquipUserJutsuAtomically`, setting `equipped`
 * and `updatedAt`, using predicates on `id`, `userId`, `equipped`.
 */
export const updateUserJutsuForTryEquipUserJutsuAtomically = (
  client: Pick<DrizzleClient, "update">,
  userJutsuId: string,
  userId: string,

  maxEquip: number,
  flags: import("@/libs/jutsu").JutsuCapFlags,
  caps: JutsuEquipCap[],
) =>
  client
    .update(userJutsu)
    .set({ equipped: true, updatedAt: new Date() })
    .where(
      and(
        eq(userJutsu.id, userJutsuId),
        eq(userJutsu.userId, userId),
        eq(userJutsu.equipped, false),
        equipCapUnderGuardSql(userId, maxEquip, flags, caps),
      ),
    );

/** Build the lookup of every jutsu a player has equipped, in the order they were learned. */
export const selectUserEquippedJutsus = (
  client: Pick<DrizzleClient, "select">,
  userId: string,
) =>
  client
    .select({ jutsuId: userJutsu.jutsuId })
    .from(userJutsu)
    .where(and(eq(userJutsu.userId, userId), eq(userJutsu.equipped, true)))
    .orderBy(asc(userJutsu.createdAt), asc(userJutsu.id));

/** Build the equipped-state lookup for a jutsu owned by one user. */
export const selectUserJutsuEquipped = (
  client: Pick<DrizzleClient, "select">,
  userJutsuId: string,
  userId: string,
) =>
  client
    .select({ equipped: userJutsu.equipped })
    .from(userJutsu)
    .where(and(eq(userJutsu.id, userJutsuId), eq(userJutsu.userId, userId)))
    .limit(1);

/**
 * Append an absent jutsu to the user's active loadout without replacing concurrent additions.
 * Supplying an expected order also guards the baseline used for cache projection.
 */
export const updateJutsuLoadoutForAppendJutsuIdToLoadoutAtomically = (
  client: Pick<DrizzleClient, "update" | "select">,
  jutsuId: string,
  loadoutId: string,
  userId: string,
  expectedJutsuIds?: string[],
) =>
  client
    .update(jutsuLoadout)
    .set({
      jutsuIds: sql`JSON_ARRAY_APPEND(${jutsuLoadout.jutsuIds}, '$', ${jutsuId})`,
    })
    .where(
      and(
        eq(jutsuLoadout.id, loadoutId),
        eq(jutsuLoadout.userId, userId),
        isActiveJutsuLoadout(client, userId, loadoutId),
        expectedJutsuIds
          ? sql`${jutsuLoadout.jutsuIds} = CAST(${JSON.stringify(expectedJutsuIds)} AS JSON)`
          : undefined,
        sql`NOT JSON_CONTAINS(${jutsuLoadout.jutsuIds}, JSON_QUOTE(${jutsuId}))`,
      ),
    );

/**
 * Remove a jutsu from the user's active loadout without replacing concurrent membership changes.
 * Supplying an expected order also guards the baseline used for cache projection.
 */
export const updateJutsuLoadoutForRemoveJutsuIdFromLoadoutAtomically = (
  client: Pick<DrizzleClient, "update" | "select">,
  searchPattern: string,
  loadoutId: string,
  userId: string,

  jutsuId: string,
  expectedJutsuIds?: string[],
) =>
  client
    .update(jutsuLoadout)
    .set({
      jutsuIds: sql`JSON_REMOVE(
          ${jutsuLoadout.jutsuIds},
          JSON_UNQUOTE(JSON_SEARCH(${jutsuLoadout.jutsuIds}, 'one', ${searchPattern}, ${"\\"}))
        )`,
    })
    .where(
      and(
        eq(jutsuLoadout.id, loadoutId),
        eq(jutsuLoadout.userId, userId),
        isActiveJutsuLoadout(client, userId, loadoutId),
        expectedJutsuIds
          ? sql`${jutsuLoadout.jutsuIds} = CAST(${JSON.stringify(expectedJutsuIds)} AS JSON)`
          : undefined,
        // Exact membership — do not use unescaped JSON_SEARCH (LIKE wildcards).
        sql`JSON_CONTAINS(${jutsuLoadout.jutsuIds}, JSON_QUOTE(${jutsuId}))`,
      ),
    );

/** Build family row locks in sorted ID order; the caller owns the transaction and saves the linked family together. */
export const selectJutsuForSaveJutsuFamily = (
  client: Pick<DrizzleClient, "select">,
  lockIds: string[],
) =>
  client
    .select()
    .from(jutsu)
    .where(inArray(jutsu.id, lockIds))
    .orderBy(asc(jutsu.id))
    .for("update");

/** Build the `jutsu` selection for `saveJutsuFamily`, using predicates on `reskinParentJutsuId` and `parentJutsuId`. */
export const selectJutsuForSaveJutsuFamily2 = (
  client: Pick<DrizzleClient, "select">,
  entry: { id: string },
  data: { reskinParentJutsuId: null | string },
) =>
  client
    .select()
    .from(jutsu)
    .where(
      or(
        eq(jutsu.reskinParentJutsuId, entry.id),
        data.reskinParentJutsuId ? eq(jutsu.parentJutsuId, entry.id) : undefined,
      ),
    );

/** Build the `jutsu` update for `saveJutsuFamily`, setting `updatedAt`, using predicates on `id`. */
export const updateJutsuForSaveJutsuFamily = (
  client: Pick<DrizzleClient, "update">,
  data: import("@/validators/combat").ZodJutsuType,
  updatedAt: Date,
  entry: { id: string },
) =>
  client
    .update(jutsu)
    .set({ ...data, updatedAt })
    .where(eq(jutsu.id, entry.id));

/** Build the `jutsu` update for `saveJutsuFamily`, setting `effects` and `updatedAt`, using predicates on `id`. */
export const updateJutsuForSaveJutsuFamily2 = (
  client: Pick<DrizzleClient, "update">,
  mechanics: ReturnType<typeof getJutsuReskinMechanics>,
  cases: SQL<unknown>[],
  updatedAt: Date,
  children: import("@/drizzle/schema").Jutsu[],
) =>
  client
    .update(jutsu)
    .set({
      ...mechanics,
      effects: sql`CASE ${jutsu.id} ${sql.join(cases, sql` `)} END`,
      updatedAt,
    })
    .where(
      inArray(
        jutsu.id,
        children.map((child) => child.id),
      ),
    );

/** Build the `actionLog` insert for `saveJutsuFamily`. */
export const insertActionLogForSaveJutsuFamily = (
  client: Pick<DrizzleClient, "insert">,
  userId: string,
  diff: string[],
  entry: { id: string; name: string; image: string },
  updates: {
    original: import("@/drizzle/schema").Jutsu;
    updated: import("@/drizzle/schema").Jutsu;
  }[],
  data: { name: string },
  changeNote: string,
) =>
  client.insert(actionLog).values([
    {
      id: nanoid(),
      userId,
      tableName: "jutsu",
      changes: [...diff, `Change note: ${changeNote}`],
      relatedId: entry.id,
      relatedMsg: `Update: ${entry.name}`,
      relatedImage: entry.image,
    },
    ...updates.map(({ original, updated }) => ({
      id: nanoid(),
      userId,
      tableName: "jutsu",
      changes: [
        ...calculateContentDiff(original, updated),
        `Change note: ${changeNote}`,
      ],
      relatedId: original.id,
      relatedMsg: `Sync parent: ${data.name}`,
      relatedImage: original.image,
    })),
  ]);

/** Build the `jutsu` listing, using predicates on `id`. */
export const listJutsuByIds = (
  client: Pick<DrizzleClient, "query">,
  jutsusIds: string[],
) => client.query.jutsu.findMany({ where: inArray(jutsu.id, jutsusIds) });

/** True when the user's active loadout does not currently contain `jutsuId`. */
const activeJutsuLoadoutLacksJutsu = (
  client: Pick<DrizzleClient, "select">,
  userId: string,
  jutsuId: string,
) =>
  notExists(
    client
      .select({ id: jutsuLoadout.id })
      .from(userData)
      .innerJoin(jutsuLoadout, eq(jutsuLoadout.id, userData.jutsuLoadout))
      .where(
        and(
          eq(userData.userId, userId),
          eq(jutsuLoadout.userId, userId),
          sql`JSON_CONTAINS(${jutsuLoadout.jutsuIds}, JSON_QUOTE(${jutsuId}))`,
        ),
      ),
  );

/**
 * Rollback predicate: unequip this row only when it sits outside the first N
 * kept slots for an exceeded cap. When concurrent equips both pass the under-cap
 * check, the earlier (updatedAt, id) keeps the slot.
 */
const equipCapRollbackGuardSql = (
  userId: string,
  maxEquip: number,
  flags: JutsuCapFlags,
  caps: JutsuEquipCap[],
) => {
  const parts = [equippedRankExceedsCapSql(userId, maxEquip)];
  for (const cap of caps) {
    if (flags[cap.key]) {
      parts.push(
        equippedRankExceedsCapSql(
          userId,
          cap.max,
          equipCapCategorySql(cap, rankedJutsu),
        ),
      );
    }
  }
  return sql`(${sql.join(parts, sql` OR `)})`;
};

/** Under-cap predicate: all applicable counts must still have room (AND). */
const equipCapUnderGuardSql = (
  userId: string,
  maxEquip: number,
  flags: JutsuCapFlags,
  caps: JutsuEquipCap[],
) => {
  const parts = [sql`c.total < ${maxEquip}`];
  for (const cap of caps) {
    if (flags[cap.key]) {
      parts.push(sql`c.${sql.identifier(cap.countAlias)} < ${cap.max}`);
    }
  }
  return sql`(
    SELECT ${sql.join(parts, sql` AND `)}
    FROM ${equippedCapCountsDerivedSql(userId, caps)} AS c
  )`;
};

/** True when this loadout is still the user's active `userData.jutsuLoadout`. */
const isActiveJutsuLoadout = (
  client: Pick<DrizzleClient, "select">,
  userId: string,
  loadoutId: string,
) =>
  exists(
    client
      .select({ userId: userData.userId })
      .from(userData)
      .where(and(eq(userData.userId, userId), eq(userData.jutsuLoadout, loadoutId))),
  );

/**
 * Detect nonzero numeric residual modifiers on a trusted jutsu table alias.
 * JSON_SEARCH only matches strings, so extract the numeric array and test its digits.
 */
const residualModifierOnAliasSql = (table: CapJutsuAlias) =>
  sql`CAST(JSON_EXTRACT(${table.effects}, '$[*].residualModifier') AS CHAR) REGEXP '[1-9]'`;

/** Build a cap category predicate against the supplied jutsu table alias. */
const equipCapCategorySql = (cap: JutsuEquipCap, table: CapJutsuAlias) => {
  const kind = cap.sql;
  if (kind.kind === "actionCostPerc")
    return sql`${table.actionCostPerc} = ${kind.value}`;
  if (kind.kind === "residual") return residualModifierOnAliasSql(table);
  if (kind.kind === "jutsuType") return sql`${table.jutsuType} = ${kind.jutsuType}`;
  return sql`JSON_SEARCH(${table.effects}, 'one', ${kind.effectType}, NULL, '$[*].type') IS NOT NULL`;
};

/**
 * True when the player has exactly these jutsu equipped, leaving out AI jutsu as
 * `fetchUserJutsus` does. A player owns a jutsu once, so equal counts mean equal sets.
 * The derived table avoids MySQL ERROR 1093 on the table being updated.
 */
const equippedJutsuMatchSql = (userId: string, jutsuIds: string[]) => sql`(
  SELECT c.total = ${jutsuIds.length} AND c.expected = ${jutsuIds.length}
  FROM (
    SELECT
      COUNT(*) AS total,
      COALESCE(SUM(${inArray(countedUserJutsu.jutsuId, jutsuIds)}), 0) AS expected
    FROM ${userJutsu} AS ${countedUserJutsu}
    INNER JOIN ${jutsu} AS ${countedJutsu} ON ${countedJutsu.id} = ${countedUserJutsu.jutsuId}
    WHERE ${countedUserJutsu.userId} = ${userId}
      AND ${countedUserJutsu.equipped} = true
      AND ${countedJutsu.jutsuType} != 'AI'
  ) AS c
)`;

/** Equipped peers counted by the cap guards; the derived tables keep these aliases. */
const countedUserJutsu = alias(userJutsu, "uj_cap");
const countedJutsu = alias(jutsu, "j_cap");
/** The jutsu a loadout change equips and the one it unequips. */
const incomingUserJutsu = alias(userJutsu, "uj_in");
const outgoingUserJutsu = alias(userJutsu, "uj_out");
const rankedUserJutsu = alias(userJutsu, "uj_rank");
const rankedJutsu = alias(jutsu, "j_rank");
type CapJutsuAlias = typeof countedJutsu | typeof rankedJutsu;

/** Materialize all equipped-jutsu cap counts in one pass so UPDATE guards avoid MySQL ERROR 1093. */
const equippedCapCountsDerivedSql = (userId: string, caps: JutsuEquipCap[]) => {
  const sumCols = caps.map(
    (cap) =>
      sql`COALESCE(SUM(CASE WHEN ${equipCapCategorySql(cap, countedJutsu)} THEN 1 ELSE 0 END), 0) AS ${sql.identifier(cap.countAlias)}`,
  );
  return sql`(
    SELECT
      COUNT(*) AS total
      ${sumCols.length ? sql`,` : sql``} ${sql.join(
        sumCols,
        sql`,
      `,
      )}
    FROM ${userJutsu} AS ${countedUserJutsu}
    INNER JOIN ${jutsu} AS ${countedJutsu} ON ${countedJutsu.id} = ${countedUserJutsu.jutsuId}
    WHERE ${countedUserJutsu.userId} = ${userId}
      AND ${countedUserJutsu.equipped} = true
      AND ${countedJutsu.jutsuType} != 'AI'
  )`;
};

/**
 * True when this updated row's rank among equipped peers (updatedAt ASC, id ASC)
 * exceeds `cap`. Optional `categorySql` restricts the peer set (heal/event/…).
 * Derived-table wrapper avoids ERROR 1093 on the table being updated.
 */
const equippedRankExceedsCapSql = (
  userId: string,
  cap: number,
  categorySql?: ReturnType<typeof sql>,
) => sql`(
  SELECT cnt FROM (
    SELECT COUNT(*) AS cnt
    FROM ${userJutsu} AS ${rankedUserJutsu}
    INNER JOIN ${jutsu} AS ${rankedJutsu} ON ${rankedJutsu.id} = ${rankedUserJutsu.jutsuId}
    WHERE ${rankedUserJutsu.userId} = ${userId}
      AND ${rankedUserJutsu.equipped} = true
      AND ${rankedJutsu.jutsuType} != 'AI'
      ${categorySql ? sql`AND ${categorySql}` : sql``}
      AND (
        ${rankedUserJutsu.updatedAt} < ${userJutsu.updatedAt}
        OR (
          ${rankedUserJutsu.updatedAt} = ${userJutsu.updatedAt}
          AND ${rankedUserJutsu.id} <= ${userJutsu.id}
        )
      )
  ) AS equip_rank_cnt
) > ${cap}`;
