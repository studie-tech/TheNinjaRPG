import { afterEach, beforeEach, expect, it, vi } from "bun:test";
import { and, eq } from "drizzle-orm";
import { nanoid } from "nanoid";
import { ITEM_LEVEL_CAP } from "@/drizzle/constants";
import {
  item,
  itemLoadout,
  userData,
  userItem,
  userItemImbuement,
  userVote,
} from "@/drizzle/schema";
import { Pusher } from "@/libs/pusher";
import { itemRouter } from "@/server/api/routers/item";
import {
  insertItems,
  insertUserItems,
  insertUsers,
  insertUserVotes,
} from "../../../../setup/factories";
import { beforeStatements } from "../../../../setup/statements";
import {
  callerFor,
  callerForDatabase,
  describeWithDatabase,
  getTestDatabase,
  resetTables,
} from "../../../../setup/testDatabase";

const userId = "evolve-refund-owner";

const crystals = async () =>
  (await getTestDatabase()).query.userItem.findMany({
    where: and(eq(userItem.userId, userId), eq(userItem.itemId, "crystal")),
  });

/** Return the crystal of an imbuement the way a concurrent cleanup of the same copy would. */
const refundElsewhere = async () => {
  const db = await getTestDatabase();
  await db.delete(userItemImbuement).where(eq(userItemImbuement.id, "imbuement"));
  await db.insert(userItem).values({
    id: nanoid(),
    userId,
    itemId: "crystal",
    quantity: 1,
    equipped: "NONE",
  });
};

describeWithDatabase("item evolution imbuement refunds", () => {
  beforeEach(async () => {
    await resetTables(
      userItemImbuement,
      itemLoadout,
      userItem,
      item,
      userVote,
      userData,
    );
    vi.spyOn(Pusher.prototype, "trigger").mockResolvedValue(undefined);
    await insertUsers([
      {
        userId,
        username: userId,
        level: 50,
        rank: "JONIN",
        status: "AWAKE",
        money: 1_000,
        regenAt: new Date(),
        updatedAt: new Date(),
      },
    ]);
    await insertUserVotes([{ userId }]);
    await insertItems([
      { id: "crystal", itemType: "MATERIAL" },
      { id: "parent", itemType: "WEAPON", slot: "HAND", canBeImbued: true },
      {
        id: "evolved",
        parentItemId: "parent",
        itemType: "WEAPON",
        slot: "HAND",
        canBeImbued: false,
      },
    ]);
    await insertUserItems([
      { id: "owned", userId, itemId: "parent", level: ITEM_LEVEL_CAP, durability: 100 },
    ]);
    await (await getTestDatabase()).insert(userItemImbuement).values({
      id: "imbuement",
      userItemId: "owned",
      imbuementItemId: "crystal",
      craftingFinishedAt: new Date(Date.now() - 60_000),
    });
  });
  afterEach(() => vi.restoreAllMocks());

  it("returns the crystal of an imbuement the evolved item cannot hold", async () => {
    const api = await callerFor(itemRouter, userId);
    const result = await api.evolveItem({
      userItemId: "owned",
      evolutionItemId: "evolved",
    });
    expect(result.success).toBe(true);
    expect(await crystals()).toHaveLength(1);
    expect(
      await (await getTestDatabase()).query.userItemImbuement.findMany({
        where: eq(userItemImbuement.userItemId, "owned"),
      }),
    ).toEqual([]);
  });

  it("refunds nothing when a concurrent cleanup removed the imbuement first", async () => {
    const db = await getTestDatabase();
    const refundedElsewhere = vi.fn(refundElsewhere);
    const raced = beforeStatements(db, userItemImbuement, [refundedElsewhere], {
      operations: ["delete"],
    });
    const result = await callerForDatabase(itemRouter, userId, raced).evolveItem({
      userItemId: "owned",
      evolutionItemId: "evolved",
    });
    expect(result.success).toBe(true);
    expect(refundedElsewhere).toHaveBeenCalledTimes(1);
    expect(await crystals()).toHaveLength(1);
  });
});
