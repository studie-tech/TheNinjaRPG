import * as Sentry from "@sentry/nextjs";
import { nanoid } from "nanoid";
import type { Item, ItemHistory, UserItem } from "@/drizzle/schema";
import { insertItemHistory, insertStandaloneItemHistory } from "@/queries/itemHistory";
import type { DrizzleClient } from "@/server/db";
import { retryOnDeadlock } from "@/server/utils/mysqlErrors";
import { clampActionLogText } from "@/utils/actionLog";
import { chunkArray } from "@/utils/array";

/** The caller supplies the confirmed movement or roll. The batch writer assigns IDs and MySQL timestamps the rows. */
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
        await retryOnDeadlock(async () => insertStandaloneItemHistory(client, rows));
      } catch (error) {
        Sentry.captureException(error, { tags: { operation: "recordItemHistory" } });
      }
    }
  }
};

/** Keep the source stack traceable after a debit removes it from the inventory. */
export const stackHistory = (
  row: UserItem & { item: Item },
  kind: "SALE" | "DELETE" | "CONSUME" | "ADJUST",
  quantity: number,
  detail: string,
  context: Pick<ItemHistoryEntry, "otherUserId" | "questId"> = {},
) =>
  row.item.trackHistory
    ? [
        {
          userId: row.userId,
          itemId: row.itemId,
          referenceId: row.id,
          kind,
          quantity,
          detail,
          ...context,
        },
      ]
    : [];
