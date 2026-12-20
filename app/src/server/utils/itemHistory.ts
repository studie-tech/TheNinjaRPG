import * as Sentry from "@sentry/nextjs";
import { nanoid } from "nanoid";
import type { ItemHistory } from "@/drizzle/schema";
import { insertItemHistory } from "@/queries/itemHistory";
import type { DrizzleClient } from "@/server/db";
import { retryOnDeadlock } from "@/server/utils/mysqlErrors";
import { clampActionLogText } from "@/utils/actionLog";
import { chunkArray } from "@/utils/array";

export type ItemHistoryEntry = Omit<ItemHistory, "id" | "createdAt">;

/**
 * Call only after a successful movement, with rows filtered by the item's tracking flag.
 * Existing transactions own rollback and retry. A failed standalone audit must never
 * prompt a player to repeat a completed purchase, payout or consumption.
 */
export const recordItemHistory = async (
  client: Pick<DrizzleClient, "insert">,
  entries: ItemHistoryEntry[],
  inTransaction = false,
) => {
  for (const batch of chunkArray(entries, 500)) {
    const rows = batch.map((entry) => ({
      ...entry,
      id: nanoid(),
      detail: entry.detail ? clampActionLogText(entry.detail, 255) : null,
    }));
    if (inTransaction) await insertItemHistory(client, rows);
    else {
      try {
        await retryOnDeadlock(async () => insertItemHistory(client, rows));
      } catch (error) {
        Sentry.captureException(error, { tags: { operation: "recordItemHistory" } });
      }
    }
  }
};
