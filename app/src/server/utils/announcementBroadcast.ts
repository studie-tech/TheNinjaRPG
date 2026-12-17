import {
  ANNOUNCEMENT_SELECT_BATCH_SIZE,
  ANNOUNCEMENT_UPDATE_BATCH_SIZE,
  listAnnouncementRecipientBatch,
  updateUserDataForAnnouncementBatch,
} from "@/queries/notifications";
import type { DrizzleClient } from "@/server/db";
import { retryOnDeadlock } from "@/server/utils/mysqlErrors";
import { chunkArray } from "@/utils/array";

/**
 * Queue a global announcement for every player (or every row with `players: false`) in short
 * primary-key batches, each its own autocommit statement. Call it with the root client AFTER
 * the transaction that inserted the announcement has committed: inside a transaction the
 * batches would keep every row lock until commit, which is the stall this avoids. Players
 * created mid-broadcast may be skipped, as they were when the single statement committed.
 *
 * Keyset SELECT pages are fetched in larger chunks (`selectBatchSize`) and split into
 * sequential `updateBatchSize` writes so round-trips stay low while each UPDATE stays under
 * MySQL's `range_optimizer_max_mem_size` threshold and locks at most one small batch at a time.
 */
export const broadcastAnnouncement = async (
  client: DrizzleClient,
  notificationId: number,
  {
    players = true,
    selectBatchSize = ANNOUNCEMENT_SELECT_BATCH_SIZE,
    updateBatchSize = ANNOUNCEMENT_UPDATE_BATCH_SIZE,
  } = {},
) => {
  let afterUserId = "";
  let delivered = 0;
  for (;;) {
    const page = await listAnnouncementRecipientBatch(
      client,
      afterUserId,
      players,
      selectBatchSize,
    );
    if (!page.length) return delivered;
    const pageUserIds = page.map((row) => row.userId);
    for (const userIds of chunkArray(pageUserIds, updateBatchSize)) {
      // A deadlock rolls back only this batch's statement, so retrying it cannot double-deliver.
      const result = await retryOnDeadlock(() =>
        updateUserDataForAnnouncementBatch(client, notificationId, userIds, players),
      );
      delivered += result.rowsAffected;
    }
    if (page.length < selectBatchSize) return delivered;
    afterUserId = pageUserIds[pageUserIds.length - 1] ?? afterUserId;
  }
};
