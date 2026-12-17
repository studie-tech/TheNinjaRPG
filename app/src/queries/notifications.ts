import { and, eq, gt, inArray, sql } from "drizzle-orm";
import { userData } from "@/drizzle/schema";
import type { DrizzleClient } from "@/server/db";

/** Record the exact feed row with its unread count in the same recipient update. */
export const announcementDeliverySet = (notificationId: number) => ({
  unreadNotifications: sql`${userData.unreadNotifications} + 1`,
  unreadNotificationIds: sql`JSON_ARRAY_APPEND(${userData.unreadNotificationIds}, '$', ${notificationId})`,
});

/**
 * Recipient IDs fetched per non-locking keyset SELECT page. Keyset pagination uses a
 * single `userId > ?` bound (not an `IN` list), so it stays clear of
 * `range_optimizer_max_mem_size` while keeping sequential round-trips low across ~50k rows.
 */
export const ANNOUNCEMENT_SELECT_BATCH_SIZE = 2000;

/**
 * Recipients written per batched UserData UPDATE statement. MySQL skips range optimization
 * once an `IN` list of UserData keys outgrows `range_optimizer_max_mem_size` (from roughly
 * 275 keys at the default 8 MB), causing the UPDATE to scan and lock the whole primary key.
 * Keeping each write at 200 keys preserves a PRIMARY range plan and bounds row locks.
 */
export const ANNOUNCEMENT_UPDATE_BATCH_SIZE = 200;

/** Recipient filter for broadcasts: all players, or every row (AI included) when `players` is false. */
const broadcastAudience = (players: boolean) =>
  players ? eq(userData.isAi, false) : undefined;

/** Non-locking keyset page of broadcast recipients after `afterUserId`, in primary-key order. */
export const listAnnouncementRecipientBatch = (
  client: Pick<DrizzleClient, "select">,
  afterUserId: string,
  players: boolean,
  limit = ANNOUNCEMENT_SELECT_BATCH_SIZE,
) =>
  client
    .select({ userId: userData.userId })
    .from(userData)
    .where(and(gt(userData.userId, afterUserId), broadcastAudience(players)))
    .orderBy(userData.userId)
    .limit(limit);

/** Deliver one broadcast batch; the audience predicate is rechecked under the row locks. */
export const updateUserDataForAnnouncementBatch = (
  client: Pick<DrizzleClient, "update">,
  notificationId: number,
  userIds: string[],
  players: boolean,
) =>
  client
    .update(userData)
    .set(announcementDeliverySet(notificationId))
    .where(and(inArray(userData.userId, userIds), broadcastAudience(players)));
