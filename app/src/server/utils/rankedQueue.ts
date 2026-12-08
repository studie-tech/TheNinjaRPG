import type { RankedQueueCountPush } from "@/deltas/pvprank";
import { getServerPusher } from "@/libs/pusher";
import { countRankedPvpQueueForGetRankedQueueCount } from "@/queries/pvprank";
import type { DrizzleClient } from "@/server/db";

/**
 * Publish the queue size after a committed queue write, so observers apply it without
 * reading it themselves. The count is read once here; `at` (server time before the read)
 * lets clients keep the newest of concurrent pushes. Identities are never exposed.
 */
export const notifyRankedQueueChanged = async (
  client: Pick<DrizzleClient, "$count">,
  rowsAffected: number,
) => {
  if (rowsAffected === 0) return;
  const at = Date.now();
  let payload: RankedQueueCountPush | Record<string, never> = {};
  try {
    payload = { count: await countRankedPvpQueueForGetRankedQueueCount(client), at };
  } catch (error) {
    // A failed read still signals the change: observers then read the count themselves.
    console.warn("Ranked queue count failed", error);
  }
  try {
    await getServerPusher().trigger("ranked-queue", "updated", payload);
  } catch (error) {
    // Queue writes remain successful during socket outages; foreground polling
    // and subscription recovery reconcile observers against the database.
    console.warn("Ranked queue notification failed", error);
  }
};
