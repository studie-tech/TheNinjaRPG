import { and, desc, eq, getTableColumns, gte, lt, or, sql } from "drizzle-orm";
import { alias } from "drizzle-orm/mysql-core";
import { ITEM_HISTORY_DAYS } from "@/drizzle/constants";
import type { ItemHistory } from "@/drizzle/schema";
import { item, itemHistory, quest, storeUserIdAlias, userData } from "@/drizzle/schema";
import type { DrizzleClient } from "@/server/db";
import { addDays } from "@/utils/time";

/** Existing transactions serialize with deletion through the inventory or account rows. */
export const insertItemHistory = (
  client: Pick<DrizzleClient, "insert">,
  rows: ItemHistory[],
) => client.insert(itemHistory).values(rows);

/**
 * Under InnoDB REPEATABLE READ, INSERT ... SELECT holds shared next-key locks
 * on missing aliases until commit, so retirement waits for earlier inserts before
 * cleanup. Later inserts omit retired owners and unlink retired counterparties.
 */
export const insertStandaloneItemHistory = (
  client: Pick<DrizzleClient, "insert">,
  rows: Omit<ItemHistory, "createdAt">[],
) => {
  const movements = sql.join(
    rows.map(
      (row) => sql`ROW(
        ${row.id}, ${row.itemId}, ${row.userId}, ${row.otherUserId ?? null},
        ${row.questId ?? null}, ${row.referenceId ?? null}, ${row.kind},
        ${row.quantity}, ${row.chance ?? null}, ${row.roll ?? null}, ${row.detail ?? null}
      )`,
    ),
    sql`, `,
  );
  return client.insert(itemHistory).select(sql`
    SELECT m.id, CURRENT_TIMESTAMP(3), m.itemId, m.userId,
      IF(counterparty.oldUserId IS NULL, m.otherUserId, NULL),
      m.questId, m.referenceId, m.kind, m.quantity, m.chance, m.roll, m.detail
    FROM (VALUES ${movements}) AS m(
      id, itemId, userId, otherUserId, questId, referenceId, kind, quantity, chance, roll, detail
    )
    LEFT JOIN ${storeUserIdAlias} ownerAlias ON ownerAlias.oldUserId = m.userId
    LEFT JOIN ${storeUserIdAlias} counterparty ON counterparty.oldUserId = m.otherUserId
    WHERE ownerAlias.oldUserId IS NULL
  `);
};

/** Page by time and unique ID so a multi-row payout cannot straddle a cursor unseen. */
export const listItemHistory = (
  client: Pick<DrizzleClient, "select">,
  {
    itemId,
    userId,
    questId,
    kind,
    cursor,
    limit,
  }: {
    itemId?: string;
    userId?: string;
    questId?: string;
    kind?: ItemHistory["kind"];
    cursor?: { at: Date; id: string } | null;
    limit: number;
  },
) => {
  const otherUser = alias(userData, "otherUser");
  return client
    .select({
      ...getTableColumns(itemHistory),
      username: userData.username,
      otherUsername: otherUser.username,
      itemName: item.name,
      questName: quest.name,
    })
    .from(itemHistory)
    .leftJoin(item, eq(item.id, itemHistory.itemId))
    .leftJoin(quest, eq(quest.id, itemHistory.questId))
    .leftJoin(userData, eq(userData.userId, itemHistory.userId))
    .leftJoin(otherUser, eq(otherUser.userId, itemHistory.otherUserId))
    .where(
      and(
        gte(itemHistory.createdAt, addDays(new Date(), -ITEM_HISTORY_DAYS)),
        itemId ? eq(itemHistory.itemId, itemId) : undefined,
        questId ? eq(itemHistory.questId, questId) : undefined,
        userId
          ? or(eq(itemHistory.userId, userId), eq(itemHistory.otherUserId, userId))
          : undefined,
        kind ? eq(itemHistory.kind, kind) : undefined,
        cursor
          ? or(
              lt(itemHistory.createdAt, cursor.at),
              and(eq(itemHistory.createdAt, cursor.at), lt(itemHistory.id, cursor.id)),
            )
          : undefined,
      ),
    )
    .orderBy(desc(itemHistory.createdAt), desc(itemHistory.id))
    .limit(limit + 1);
};

/** Keep the counterparty of a trade or staff action attached to their account. */
export const changeItemHistoryCounterparty = (
  client: Pick<DrizzleClient, "update">,
  userId: string,
  replacement: string | null,
) =>
  client
    .update(itemHistory)
    .set({ otherUserId: replacement })
    .where(eq(itemHistory.otherUserId, userId));

/** Bound the indexed cleanup so a backlog drains across successive runs. */
export const deleteExpiredItemHistory = (
  client: Pick<DrizzleClient, "delete">,
  limit: number,
) =>
  client
    .delete(itemHistory)
    .where(lt(itemHistory.createdAt, addDays(new Date(), -ITEM_HISTORY_DAYS)))
    .orderBy(itemHistory.createdAt)
    .limit(limit);
