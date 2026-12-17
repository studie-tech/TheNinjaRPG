import {
  ANNOUNCEMENT_BATCH_SIZE,
  listAnnouncementRecipientBatch,
  updateUserDataForAnnouncementBatch,
} from "@/queries/notifications";
import type { DrizzleClient } from "@/server/db";
import { retryOnDeadlock } from "@/server/utils/mysqlErrors";

/**
 * Queue a global announcement for every player (or every row with `players: false`) in short
 * primary-key batches, each its own autocommit statement. Call it with the root client AFTER
 * the transaction that inserted the announcement has committed: inside a transaction the
 * batches would keep every row lock until commit, which is the stall this avoids. Players
 * created mid-broadcast may be skipped, as they were when the single statement committed.
 */
export const broadcastAnnouncement = async (
  client: DrizzleClient,
  notificationId: number,
  { players = true, batchSize = ANNOUNCEMENT_BATCH_SIZE } = {},
) => {
  let afterUserId = "";
  let delivered = 0;
  for (;;) {
    const batch = await listAnnouncementRecipientBatch(
      client,
      afterUserId,
      players,
      batchSize,
    );
    if (!batch.length) return delivered;
    const userIds = batch.map((row) => row.userId);
    // A deadlock rolls back only this batch's statement, so retrying it cannot double-deliver.
    const result = await retryOnDeadlock(() =>
      updateUserDataForAnnouncementBatch(client, notificationId, userIds, players),
    );
    delivered += result.rowsAffected;
    if (batch.length < batchSize) return delivered;
    afterUserId = userIds[userIds.length - 1] ?? afterUserId;
  }
};
