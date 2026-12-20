import { nanoid } from "nanoid";
import { DURABILITY_MAX_DEFAULT } from "@/drizzle/constants";
import type { Item, UserItem } from "@/drizzle/schema";
import { getEffectiveStackSize, splitIntoStacks } from "@/libs/item";
import {
  insertUserItems,
  listItemForGrantUserItems,
  updateUserItemForGrantUserItems,
} from "@/queries/item";
import type { DrizzleClient } from "@/server/db";
import { runRewardTasks } from "@/server/utils/concurrency";
import { type ItemHistoryEntry, recordItemHistory } from "@/server/utils/itemHistory";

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
 * @param options.historyReason - Include tracked deliveries that have no dedicated event
 * @param options.topUpOnly - Leave what does not join a stack out instead of opening stacks
 * @param options.inTransaction - `client` is a transaction, so fill items one at a time
 * @returns The quantities that joined no stack, opened as new stacks unless `topUpOnly`, and
 *   every stack the grant topped up or opened with its quantity as listed plus the grant
 */
export const grantUserItems = async (
  client: Pick<DrizzleClient, "select" | "update" | "insert">,
  userId: string,
  grants: (ItemGrant & { questId?: string })[],
  options: GrantOptions = {},
) => {
  const byItem = new Map<string, typeof grants>();
  for (const grant of grants) {
    const group = byItem.get(grant.itemId) ?? [];
    group.push(grant);
    byItem.set(grant.itemId, group);
  }
  const history: ItemHistoryEntry[] = [];
  const unstacked: ItemGrant[] = [];
  const stacks: GrantedStack[] = [];
  if (byItem.size === 0) return { unstacked, stacks };
  const now = new Date();
  const listed =
    options.preloaded ??
    (await listItemForGrantUserItems(client, userId, [...byItem.keys()], now));
  // Stacks of different items are disjoint rows, so every item fills its own stacks at
  // once; one item's stacks still fill in order, fullest first.
  const fillItem = async ([itemId, group]: [string, typeof grants]) => {
    const itemUnstacked: ItemGrant[] = [];
    const itemStacks: GrantedStack[] = [];
    const rows = listed.filter((row) => row.itemId === itemId);
    const settings = rows[0];
    // Without the item's settings, keep the caller's own split.
    if (!settings) {
      itemUnstacked.push(...group.map(({ quantity }) => ({ itemId, quantity })));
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
    const total = group.reduce((sum, grant) => sum + grant.quantity, 0);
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
    // Quest rewards and purchases record their own richer events.
    if (settings.trackHistory && options.historyReason) {
      // Attribute only delivered units, even when several quests fill the same stack.
      let delivered = options.topUpOnly ? total - remaining : total;
      const byQuest = new Map<string | undefined, number>();
      for (const grant of group) {
        if (delivered <= 0) break;
        const quantity = Math.min(grant.quantity, delivered);
        byQuest.set(grant.questId, (byQuest.get(grant.questId) ?? 0) + quantity);
        delivered -= quantity;
      }
      for (const [questId, quantity] of byQuest) {
        history.push({
          userId,
          itemId,
          quantity,
          kind: "REWARD",
          questId,
          detail: options.historyReason,
        });
      }
    }
    itemUnstacked.push(
      ...splitIntoStacks(remaining, stackSize).map((quantity) => ({
        itemId,
        quantity,
      })),
    );
    return { itemUnstacked, itemStacks };
  };
  const filled = await runRewardTasks(options.inTransaction ?? false)(
    [...byItem].map((entry) => () => fillItem(entry)),
  );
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
  if (history.length) await recordItemHistory(client, history, options.inTransaction);
  return { unstacked, stacks };
};

/**
 * List one item's joinable stacks from an inventory read earlier, in the shape of
 * `listItemForGrantUserItems`, for callers that pass it as `preloaded`. Applies the same
 * rules as that listing: carried, unequipped, outside auctions, without variant,
 * fortification or imbuement, not mid-craft, at full durability, level 1 unless
 * consumable, and nothing while the owner is in a battle.
 */
export const listGrantableStacks = (
  settings: Pick<Item, "id" | "canStack" | "stackSize" | "itemType" | "trackHistory">,
  inventory: GrantableStackCandidate[],
  owner: { battleId: string | null },
  now: Date,
): GrantStackListing => {
  const stacks = owner.battleId
    ? []
    : inventory.filter(
        (row) =>
          row.itemId === settings.id &&
          !row.storedAtHome &&
          row.equipped === "NONE" &&
          !row.isInAuction &&
          row.activeVariantId === null &&
          row.fortification === null &&
          row.quantity > 0 &&
          row.durability === DURABILITY_MAX_DEFAULT &&
          (row.craftingFinishedAt === null || row.craftingFinishedAt <= now) &&
          (row.level === 1 || settings.itemType === "CONSUMABLE") &&
          row.imbuements.length === 0,
      );
  const item = {
    itemId: settings.id,
    canStack: settings.canStack,
    stackSize: settings.stackSize,
    trackHistory: settings.trackHistory,
  };
  return stacks.length > 0
    ? stacks.map((row) => ({ ...item, stackId: row.id, quantity: row.quantity }))
    : [{ ...item, stackId: null, quantity: null }];
};

/** An inventory row `listGrantableStacks` checks. */
type GrantableStackCandidate = Pick<
  UserItem,
  | "id"
  | "itemId"
  | "quantity"
  | "storedAtHome"
  | "equipped"
  | "isInAuction"
  | "activeVariantId"
  | "fortification"
  | "durability"
  | "craftingFinishedAt"
  | "level"
> & { imbuements: unknown[] };

/** A granted quantity of one item. */
export type ItemGrant = { itemId: string; quantity: number };

/** A backpack stack a grant wrote, with its resulting quantity. */
type GrantedStack = ItemGrant & { id: string };

/** Stacks listed by `listItemForGrantUserItems`. */
export type GrantStackListing = Awaited<ReturnType<typeof listItemForGrantUserItems>>;

type GrantOptions = {
  preloaded?: GrantStackListing;
  historyReason?: string;
  excludeUserItemIds?: string[];
  topUpOnly?: boolean;
  inTransaction?: boolean;
};
