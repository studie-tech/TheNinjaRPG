/**
 * Database access for concurrency; authorization and transaction scopes stay in callers.
 */
import {
  and,
  eq,
  getTableColumns,
  gt,
  gte,
  isNull,
  like,
  lt,
  lte,
  ne,
  type SQL,
  type SQLWrapper,
  sql,
} from "drizzle-orm";
import type { AnyMySqlColumn, MySqlTable } from "drizzle-orm/mysql-core";
import { nanoid } from "nanoid";
import { RAID_CLAIMING_TIMEOUT_MS } from "@/drizzle/constants";
import {
  bloodlineRolls,
  mpvpBattleQueue,
  mpvpBattleUser,
  rankedPvpQueue,
  territoryWar,
  userData,
  userItem,
} from "@/drizzle/schema";
import { BATTLE_CLAIM_LIKE_PATTERN } from "@/libs/raids";
import type { DrizzleClient } from "@/server/db";

/**
 * Snapshot guard for a single-precision FLOAT column. MySQL hands FLOAT values to the client
 * rounded to six significant digits (a stored 10.69999980926513671875 is read as 10.7), so
 * `column = <value read>` never matches a fractional value. Match within that rounding instead;
 * whole-unit concurrent changes are still rejected.
 */
export const floatColumnMatches = (column: AnyMySqlColumn, read: number) =>
  sql`ABS(${column} - ${read}) <= GREATEST(0.001, ABS(${read}) * 0.00001)`;

/** SQL twin of `getNextUserSnapshotAt`: it has to advance a CAS snapshot the same way. */
export const nextSnapshotSql = (column: AnyMySqlColumn) =>
  sql`GREATEST(NOW(3), TIMESTAMPADD(MICROSECOND, 1000, ${column}))`;

/**
 * INSERT ... SELECT of only the given columns, written when `guard` holds. Drizzle's builder
 * requires every table column for SELECT, including defaults, so this is parameterized SQL.
 */
export const insertValuesWhere = (
  client: Pick<DrizzleClient, "execute">,
  table: MySqlTable,
  values: Record<string, unknown>,
  guard: SQL | undefined,
  { ignoreDuplicate = false } = {},
) => {
  const columns = getTableColumns(table);
  const inserted = Object.entries(values).flatMap(([key, value]) => {
    const column = columns[key];
    return column ? [{ column, value }] : [];
  });
  return client.execute(sql`
    INSERT INTO ${table} (${sql.join(
      inserted.map(({ column }) => sql.identifier(column.name)),
      sql`, `,
    )})
    SELECT ${sql.join(
      inserted.map(({ column, value }) => sql.param(value ?? null, column)),
      sql`, `,
    )}
    WHERE ${guard}
    ${ignoreDuplicate ? sql`ON DUPLICATE KEY UPDATE id = id` : sql``}
  `);
};

/** Build the account snapshot CAS using updatedAt and caller guards; rowsAffected determines whether the claim succeeded. */
export const updateUserDataForClaimUserSnapshot = (
  client: Pick<DrizzleClient, "update">,
  claimedAt: Date,
  set: Record<string, unknown>,
  userId: string,
  updatedAt: Date,
  where: import("@/utils/typeutils").QueryCondition[],
) =>
  client
    .update(userData)
    .set({
      updatedAt: claimedAt,
      ...set,
    })
    .where(
      and(
        eq(userData.userId, userId),
        eq(userData.updatedAt, updatedAt),
        ...where.filter(Boolean),
      ),
    );

/**
 * Build the `userItem` update for `updateUserItemQuantityAtomically`, setting
 * `quantity`, using the configured predicates.
 */
export const updateUserItemForUpdateUserItemQuantityAtomically = (
  client: Pick<DrizzleClient, "update">,
  nextQuantity: number,
  where: undefined | SQL<unknown>,
) => client.update(userItem).set({ quantity: nextQuantity }).where(where);

/**
 * Build an item deletion using the caller predicate. Undefined leaves it unfiltered;
 * callers must supply ownership and quantity guards.
 */
export const deleteUserItemWhere = (
  client: Pick<DrizzleClient, "delete">,
  where: undefined | SQL<unknown>,
) => client.delete(userItem).where(where);

/** Build the `userItem` insert for `refundUserItemQuantityAtomically`, updating duplicate keys. */
export const insertUserItemForRefundUserItemQuantityAtomically = (
  client: Pick<DrizzleClient, "insert">,
  itemSnapshot: import("@/drizzle/schema").UserItem,
  quantity: number,
) =>
  client
    .insert(userItem)
    .values({ ...itemSnapshot, quantity })
    .onDuplicateKeyUpdate({
      set: {
        quantity: sql`IF(${userItem.quantity} >= 0, ${userItem.quantity} + ${quantity}, ${userItem.quantity})`,
      },
    });

/** Build the `userItem` insert for `refundUserItemQuantityAtomically`. */
export const insertUserItemForRefundUserItemQuantityAtomically2 = (
  client: Pick<DrizzleClient, "insert">,
  itemSnapshot: import("@/drizzle/schema").UserItem,
  quantity: number,
) =>
  client.insert(userItem).values({
    ...itemSnapshot,
    id: nanoid(),
    createdAt: new Date(),
    updatedAt: new Date(),
    equipped: "NONE",
    quantity,
  });

/**
 * Build the `userItem` update for `restoreStaleUserItemMergeClaims`, setting
 * `quantity` and `updatedAt`, using predicates on `userId`, `quantity`, `updatedAt`.
 */
export const updateUserItemForRestoreStaleUserItemMergeClaims = (
  client: Pick<DrizzleClient, "update">,
  userId: string,
  staleBefore: Date,
) =>
  client
    .update(userItem)
    .set({
      quantity: sql`-${userItem.quantity}`,
      updatedAt: new Date(),
    })
    .where(
      and(
        eq(userItem.userId, userId),
        lt(userItem.quantity, 0),
        lte(userItem.updatedAt, staleBefore),
      ),
    );

/**
 * Build the `userItem` deletion for `restoreStaleUserItemMergeClaims`, using
 * predicates on `userId`, `quantity`, `updatedAt`.
 */
export const deleteUserItemForRestoreStaleUserItemMergeClaims = (
  client: Pick<DrizzleClient, "delete">,
  userId: string,
  staleBefore: Date,
) =>
  client
    .delete(userItem)
    .where(
      and(
        eq(userItem.userId, userId),
        eq(userItem.quantity, 0),
        lte(userItem.updatedAt, staleBefore),
      ),
    );

/**
 * Build the `userData` update for `adjustSeichiSilverAtomically`, setting
 * `seichiSilver`, using predicates on `userId` and `seichiSilver`.
 */
export const updateUserDataForAdjustSeichiSilverAtomically = (
  client: Pick<DrizzleClient, "update">,
  delta: number,
  userId: string,
) =>
  client
    .update(userData)
    .set({ seichiSilver: sql`${userData.seichiSilver} + ${delta}` })
    .where(
      and(
        eq(userData.userId, userId),
        delta < 0 ? gte(userData.seichiSilver, -delta) : undefined,
      ),
    );

/**
 * Build the `bloodlineRolls` deletion for `removeBloodlineFromPoolAtomically`, using
 * predicates on `userId`, `bloodlineId`, `type`.
 */
export const deleteBloodlineRollsForRemoveBloodlineFromPoolAtomically = (
  client: Pick<DrizzleClient, "delete">,
  userId: string,
  bloodlineId: string,
  notEquipped: SQL<unknown>,
) =>
  client
    .delete(bloodlineRolls)
    .where(
      and(
        eq(bloodlineRolls.userId, userId),
        eq(bloodlineRolls.bloodlineId, bloodlineId),
        ne(bloodlineRolls.type, "NATURAL"),
        notEquipped,
      ),
    );

/**
 * Build the `bloodlineRolls` update for `removeBloodlineFromPoolAtomically`, setting
 * `bloodlineId` and `updatedAt`, using predicates on `userId`, `bloodlineId`, `type`.
 */
export const updateBloodlineRollsForRemoveBloodlineFromPoolAtomically = (
  client: Pick<DrizzleClient, "update">,
  now: Date,
  userId: string,
  bloodlineId: string,
  notEquipped: SQL<unknown>,
) =>
  client
    .update(bloodlineRolls)
    .set({ bloodlineId: null, updatedAt: now })
    .where(
      and(
        eq(bloodlineRolls.userId, userId),
        eq(bloodlineRolls.bloodlineId, bloodlineId),
        eq(bloodlineRolls.type, "NATURAL"),
        notEquipped,
      ),
    );

/**
 * Build the `userData` update for `claimActiveNpcQuest`, setting `activeNpcQuestId`,
 * using predicates on `userId` and `activeNpcQuestId`.
 */
export const updateUserDataForClaimActiveNpcQuest = (
  client: Pick<DrizzleClient, "update">,
  questId: string,
  userId: string,
) =>
  client
    .update(userData)
    .set({ activeNpcQuestId: questId })
    .where(and(eq(userData.userId, userId), isNull(userData.activeNpcQuestId)));

/**
 * Releases the slot — CONDITIONAL on the specific questId so a concurrent interaction at a
 * different NPC can't clear a slot another NPC legitimately owns.
 */
export const clearActiveNpcQuest = ({
  client,
  userId,
  questId,
}: {
  client: DrizzleClient;
  userId: string;
  questId: string;
}) =>
  client
    .update(userData)
    .set({ activeNpcQuestId: null })
    .where(and(eq(userData.userId, userId), eq(userData.activeNpcQuestId, questId)));

/**
 * Build the `mpvpBattleUser` selection for `battleClaimRollbackStatus`, including
 * predicates on `userId`, `id`, `battleId`.
 */
export const selectMpvpBattleUserForBattleClaimRollbackStatus = (
  client: Pick<DrizzleClient, "select">,
  clanBattle: { queueId: string; battleId: string },
) =>
  client
    .select({ one: sql`1` })
    .from(mpvpBattleUser)
    .innerJoin(mpvpBattleQueue, eq(mpvpBattleQueue.id, mpvpBattleUser.clanBattleId))
    .innerJoin(territoryWar, eq(territoryWar.id, mpvpBattleQueue.territoryWarId))
    .where(
      and(
        eq(mpvpBattleUser.userId, userData.userId),
        eq(mpvpBattleQueue.id, clanBattle.queueId),
        eq(mpvpBattleQueue.battleId, clanBattle.battleId),
        eq(mpvpBattleQueue.battleType, "TERRITORY_WAR"),
        isNull(territoryWar.resolvedAt),
        lte(territoryWar.startsAt, sql`NOW(3)`),
        gt(territoryWar.endsAt, sql`NOW(3)`),
      ),
    );

/** A start claim left behind by a battle setup that never finished. */
export const staleBattleClaim = () =>
  and(
    like(mpvpBattleQueue.battleId, BATTLE_CLAIM_LIKE_PATTERN),
    lt(
      sql`COALESCE(${mpvpBattleQueue.raidClaimedAt}, ${mpvpBattleQueue.createdAt})`,
      new Date(Date.now() - RAID_CLAIMING_TIMEOUT_MS),
    ),
  );

/** Build the EXISTS subquery for a user holding a claimed ranked-queue entry. */
export const selectClaimedRankedQueueEntry = (
  client: Pick<DrizzleClient, "select">,
  userId: string | SQLWrapper,
) =>
  client
    .select({ one: sql`1` })
    .from(rankedPvpQueue)
    .where(and(eq(rankedPvpQueue.userId, userId), eq(rankedPvpQueue.hasClaimed, true)));

/** Build the EXISTS subquery for a user sitting in a clan lobby without a winner. */
export const selectUnresolvedClanLobbyEntry = (
  client: Pick<DrizzleClient, "select">,
  userId: string | SQLWrapper,
) =>
  client
    .select({ one: sql`1` })
    .from(mpvpBattleUser)
    .innerJoin(mpvpBattleQueue, eq(mpvpBattleUser.clanBattleId, mpvpBattleQueue.id))
    .where(and(eq(mpvpBattleUser.userId, userId), isNull(mpvpBattleQueue.winnerId)));

/**
 * Build the `bloodlineRolls` update for `reservePityCredit`, setting `pityRolls` and
 * `updatedAt`, using the configured predicates.
 */
export const updateBloodlineRollsForReservePityCredit = (
  client: Pick<DrizzleClient, "update">,
  rollId: string,
  expectedPityRolls: number,
) =>
  client
    .update(bloodlineRolls)
    .set({ pityRolls: sql`${bloodlineRolls.pityRolls} + 1`, updatedAt: new Date() })
    .where(
      and(
        eq(bloodlineRolls.id, rollId),
        eq(bloodlineRolls.pityRolls, expectedPityRolls),
      ),
    );

/**
 * Return a credit reserved by `reservePityCredit` when the grant that followed it did not apply.
 * Callers MUST invoke this only when the grant's own compare-and-swap rejected (rowsAffected 0,
 * surfaced as a TRPCError from the grant helper) — NOT when a post-CAS side-effect write in that
 * helper throws, since those run only after the grant has committed and refunding then would hand
 * back a credit that already funded a grant. Each successful reservation is refunded at most once,
 * so `pityRolls` returns to the count the caller read without underflowing. The `pityRolls > 0`
 * predicate is a floor rather than the correctness mechanism: a misuse or duplicated refund becomes
 * a no-op instead of driving the (signed) column negative.
 */
export const refundPityCredit = async ({
  client,
  rollId,
}: {
  client: DrizzleClient;
  rollId: string;
}) => {
  await client
    .update(bloodlineRolls)
    .set({ pityRolls: sql`${bloodlineRolls.pityRolls} - 1`, updatedAt: new Date() })
    .where(and(eq(bloodlineRolls.id, rollId), gt(bloodlineRolls.pityRolls, 0)));
};
