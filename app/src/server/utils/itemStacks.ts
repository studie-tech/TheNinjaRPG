import * as Sentry from "@sentry/nextjs";
import { isNull, type SQL } from "drizzle-orm";
import { userData } from "@/drizzle/schema";
import { getEffectiveStackSize } from "@/libs/item";
import {
  listUserItemForMergeAllStacks,
  updateUserItemForJoinFinishedCrafts,
  updateUserItemForReceiveFinishedCrafts,
} from "@/queries/item";
import { executeMergeStacksForItem } from "@/routers/item";
import type { DrizzleClient } from "@/server/db";
import { groupBy } from "@/utils/grouping";

/**
 * Owners without an active battle. A battle owns the player's inventory until it settles, so
 * stacks that come together during one stay apart for the Merge button.
 */
export const ownerOutOfBattle = (): SQL => isNull(userData.battleId);

/**
 * Merge a player's stacks of the given items, carried or at home, by the Merge button's rules.
 * Callers run it after the change that brought the stacks together has committed, so a merge
 * that loses a race or fails leaves the stacks apart for the Merge button.
 * @param ownerWhere - Owner states that may merge, checked when the stacks are claimed
 * @returns The confirmed quantity changes, or undefined when a merge did not complete
 */
export const mergeUserItemStacks = async (
  client: DrizzleClient,
  userId: string,
  itemIds: Iterable<string>,
  storedAtHome: boolean,
  ownerWhere: SQL,
) => {
  const wanted = new Set(itemIds);
  if (wanted.size === 0) return [];
  try {
    const rows = await listUserItemForMergeAllStacks(client, { userId }, storedAtHome, [
      ...wanted,
    ]);
    // Every merge settles before the caller answers, so a client that reads the inventory
    // again after a failed merge sees what the others did.
    const settled = await Promise.allSettled(
      [
        ...groupBy(
          rows.filter((row) => row.item && getEffectiveStackSize(row.item) > 1),
          "itemId",
        ),
      ].map(([itemId, itemRows]) =>
        executeMergeStacksForItem(
          client,
          userId,
          itemId,
          { userItems: itemRows, item: itemRows[0]?.item },
          ownerWhere,
        ),
      ),
    );
    const failure = settled.find((result) => result.status === "rejected");
    if (failure) throw failure.reason;
    const results = settled.flatMap((result) =>
      result.status === "fulfilled" ? [result.value] : [],
    );
    return results.every((result) => result.success && result.inventoryChanges)
      ? results.flatMap((result) => result.inventoryChanges ?? [])
      : undefined;
  } catch (error) {
    Sentry.captureException(error, { tags: { source: "mergeUserItemStacks" } });
    return undefined;
  }
};

/**
 * Join crafts that have finished to the carried stacks of the same item, by the Merge
 * button's rules, then clear their craft times so they join only once. A craft keeps its
 * own row while it runs, and nothing happens when its timer ends, so inventory reads join it.
 * Nothing joins while the owner is in a battle; the craft joins on a read after it.
 * @param rows - The owner's item rows as just read
 * @returns Whether this join changed the rows, so they should be read again. A join that
 * failed or found its rows claimed by a concurrent read's join changed nothing here: the
 * rows already read are still a whole inventory, while a read now could miss stacks that
 * the other join holds until it publishes them.
 */
export const joinFinishedCrafts = async (
  client: DrizzleClient,
  userId: string,
  rows: readonly {
    id: string;
    itemId: string;
    storedAtHome: boolean;
    craftingFinishedAt: Date | null;
  }[],
  now = new Date(),
) => {
  const finished = rows.filter(
    (row) => row.craftingFinishedAt && row.craftingFinishedAt <= now,
  );
  if (finished.length === 0) return false;
  const joined = await mergeUserItemStacks(
    client,
    userId,
    finished.filter((row) => !row.storedAtHome).map((row) => row.itemId),
    false,
    ownerOutOfBattle(),
  );
  if (!joined) return false;
  // Queue settlement may add a finished keeper after the initial inventory snapshot.
  // Acknowledge every confirmed merge row so later player splits stay split.
  await updateUserItemForJoinFinishedCrafts(
    client,
    userId,
    [...finished.map((row) => row.id), ...joined.map((row) => row.id)],
    new Date(),
  );
  // A stack that took in a craft's units has just received them.
  const grown = joined.filter((row) => row.quantity > row.beforeQuantity);
  if (grown.length > 0) {
    await updateUserItemForReceiveFinishedCrafts(
      client,
      userId,
      grown.map((row) => row.id),
      new Date(),
    );
  }
  return joined.length > 0;
};
