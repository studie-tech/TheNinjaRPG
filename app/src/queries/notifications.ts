import { and, eq, gt, inArray, sql } from "drizzle-orm";
import { userData } from "@/drizzle/schema";
import type { DrizzleClient } from "@/server/db";

/** Record the exact feed row with its unread count in the same recipient update. */
export const announcementDeliverySet = (notificationId: number) => ({
  unreadNotifications: sql`${userData.unreadNotifications} + 1`,
  unreadNotificationIds: sql`JSON_ARRAY_APPEND(${userData.unreadNotificationIds}, '$', ${notificationId})`,
});

/**
 * Recipients per broadcast statement. One statement over every player (~49k rows) took
 * 9-15 s on production and row-locked each player meanwhile; a batch this size locks a
 * fraction of a second's worth of rows.
 */
export const ANNOUNCEMENT_BATCH_SIZE = 1000;

/** Recipient filter for broadcasts: all players, or every row (AI included) when `players` is false. */
const broadcastAudience = (players: boolean) =>
  players ? eq(userData.isAi, false) : undefined;

/** Non-locking keyset page of broadcast recipients after `afterUserId`, in primary-key order. */
export const listAnnouncementRecipientBatch = (
  client: Pick<DrizzleClient, "select">,
  afterUserId: string,
  players: boolean,
  limit = ANNOUNCEMENT_BATCH_SIZE,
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
