import { nanoid } from "nanoid";
import { getEffectiveStackSize, splitIntoStacks } from "@/libs/item";
import {
  insertUserItems,
  listItemForGrantUserItems,
  updateUserItemForGrantUserItems,
} from "@/queries/item";
import type { DrizzleClient } from "@/server/db";

/**
 * Add granted items to a player's backpack. Grants of one item are combined, fill the
 * stacks the Merge button would combine them with (fullest first, up to the stack size),
 * and the rest opens as few new stacks as the stack size allows. Each update locks only the
 * stack it fills, and a stack that changed meanwhile is skipped. Different items' stacks
 * fill concurrently, or one after another inside a transaction, whose session cannot run
 * concurrent statements; one item's stacks always fill one after another.
 * @param options.preloaded - Stacks listed earlier by `listItemForGrantUserItems`, for callers
 *   that may not read here; their guarded updates still refuse stacks that changed since
 * @param options.excludeUserItemIds - Stacks the caller removes in the same step
 * @param options.topUpOnly - Leave what does not join a stack out instead of opening stacks
 * @param options.inTransaction - `client` is a transaction, so fill items one at a time
 * @returns The quantities that joined no stack, opened as new stacks unless `topUpOnly`, and
 *   every stack the grant topped up or opened with its quantity as listed plus the grant
 */
export const grantUserItems = async (
  client: Pick<DrizzleClient, "select" | "update" | "insert">,
  userId: string,
  grants: ItemGrant[],
  options: GrantOptions = {},
) => {
  const totals = new Map<string, number>();
  for (const grant of grants) {
    totals.set(grant.itemId, (totals.get(grant.itemId) ?? 0) + grant.quantity);
  }
  const unstacked: ItemGrant[] = [];
  const stacks: GrantedStack[] = [];
  if (totals.size === 0) return { unstacked, stacks };
  const now = new Date();
  const listed =
    options.preloaded ??
    (await listItemForGrantUserItems(client, userId, [...totals.keys()], now));
  // Stacks of different items are disjoint rows, so every item fills its own stacks at
  // once; one item's stacks still fill in order, fullest first.
  const fillItem = async ([itemId, total]: [string, number]) => {
    const itemUnstacked: ItemGrant[] = [];
    const itemStacks: GrantedStack[] = [];
    const rows = listed.filter((row) => row.itemId === itemId);
    const settings = rows[0];
    // Without the item's settings, keep the caller's own split.
    if (!settings) {
      itemUnstacked.push(...grants.filter((grant) => grant.itemId === itemId));
      return { itemUnstacked, itemStacks };
    }
    const stackSize = getEffectiveStackSize(settings);
    const targets = rows
      .flatMap((row) =>
        row.stackId &&
        row.quantity !== null &&
        !options.excludeUserItemIds?.includes(row.stackId)
          ? [{ id: row.stackId, quantity: row.quantity }]
          : [],
      )
      .sort((a, b) => b.quantity - a.quantity || a.id.localeCompare(b.id));
    let remaining = total;
    for (const target of targets) {
      const fill = Math.min(stackSize - target.quantity, remaining);
      if (fill <= 0) continue;
      const result = await updateUserItemForGrantUserItems(
        client,
        userId,
        itemId,
        target,
        fill,
        now,
      );
      if (result.rowsAffected === 1) {
        remaining -= fill;
        itemStacks.push({ id: target.id, itemId, quantity: target.quantity + fill });
      }
      if (remaining === 0) break;
    }
    itemUnstacked.push(
      ...splitIntoStacks(remaining, stackSize).map((quantity) => ({
        itemId,
        quantity,
      })),
    );
    return { itemUnstacked, itemStacks };
  };
  const filled: Awaited<ReturnType<typeof fillItem>>[] = [];
  if (options.inTransaction) {
    for (const entry of totals) filled.push(await fillItem(entry));
  } else {
    filled.push(...(await Promise.all([...totals].map(fillItem))));
  }
  for (const { itemUnstacked, itemStacks } of filled) {
    unstacked.push(...itemUnstacked);
    stacks.push(...itemStacks);
  }
  if (unstacked.length > 0 && !options.topUpOnly) {
    const opened = unstacked.map((grant) => ({ id: nanoid(), ...grant }));
    await insertUserItems(
      client,
      opened.map((stack) => ({ ...stack, userId })),
    );
    stacks.push(...opened);
  }
  return { unstacked, stacks };
};

/** A granted quantity of one item. */
export type ItemGrant = { itemId: string; quantity: number };

/** A backpack stack a grant wrote, with its resulting quantity. */
type GrantedStack = ItemGrant & { id: string };

/** Stacks listed by `listItemForGrantUserItems`. */
export type GrantStackListing = Awaited<ReturnType<typeof listItemForGrantUserItems>>;

type GrantOptions = {
  preloaded?: GrantStackListing;
  excludeUserItemIds?: string[];
  topUpOnly?: boolean;
  inTransaction?: boolean;
};
