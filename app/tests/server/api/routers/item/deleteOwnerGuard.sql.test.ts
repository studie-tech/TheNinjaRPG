import { afterEach, beforeEach, describe, expect, it, vi } from "bun:test";
import { eq } from "drizzle-orm";
import {
  actionLog,
  item,
  itemHistory,
  itemVariant,
  quest,
  userCosmetic,
  userCosmeticSlot,
  userCraftingRecipe,
  userData,
  userItem,
  userItemImbuement,
  userItemVariant,
} from "@/drizzle/schema";
import {
  MAX_INLINE_OWNED_DELETE_LOG_OWNERS,
  MAX_OWNED_DELETE_LOG_ROWS_PER_INSERT,
} from "@/queries/item";
import { itemRouter, recordOwnedDeleteActionLogs } from "@/server/api/routers/item";
import { logsRouter } from "@/server/api/routers/logs";
import { UnlockRecipeTag } from "@/validators/combat";
import {
  insertItems,
  insertQuests,
  insertUserItems,
  insertUsers,
} from "../../../../setup/factories";
import { stubRateLimitTransport } from "../../../../setup/rateLimit";
import {
  aroundStatements,
  beforeStatements,
  failStatements,
} from "../../../../setup/statements";
import {
  callerFor,
  callerForDatabase,
  describeWithDatabase,
  getTestDatabase,
  resetTables,
} from "../../../../setup/testDatabase";

/** Deleting an item players own must be deliberate and leave a record of who lost it. */
describeWithDatabase("item.delete owner guard", () => {
  beforeEach(async () => {
    stubRateLimitTransport();
    await resetTables(
      actionLog,
      itemHistory,
      userCosmeticSlot,
      userCraftingRecipe,
      userCosmetic,
      userItemVariant,
      itemVariant,
      userItemImbuement,
      userItem,
      quest,
      item,
      userData,
    );
    await insertUsers([
      { userId: "staff", username: "Staff", role: "OWNER" },
      { userId: "alice", username: "Alice" },
      { userId: "bob", username: "Bob" },
    ]);
    // An `_` in the ID checks that the reference search does not treat it as a wildcard.
    await insertItems([
      { id: "cookie_1", name: "Christmas Cookie", itemType: "CONSUMABLE" },
      { id: "cookieX1", name: "Other Cookie", itemType: "CONSUMABLE" },
    ]);
  });

  afterEach(() => vi.restoreAllMocks());

  const userItemsOf = async (itemId: string) =>
    (await getTestDatabase())
      .select()
      .from(userItem)
      .where(eq(userItem.itemId, itemId));

  it("refuses to delete an owned item and reports the owners", async () => {
    await insertUserItems([
      { id: "a1", userId: "alice", itemId: "cookie_1", quantity: 2 },
      { id: "a2", userId: "alice", itemId: "cookie_1", quantity: 1 },
      { id: "b1", userId: "bob", itemId: "cookie_1", quantity: 4 },
    ]);
    const api = await callerFor(itemRouter, "staff");

    expect(await api.getDeleteImpact({ id: "cookie_1" })).toMatchObject({
      ownerCount: 2,
      quantity: 7,
      inUse: true,
    });
    const result = await api.delete({ id: "cookie_1" });
    expect(result.success).toBe(false);
    expect(result.message).toContain("2 players own it (7 in total)");
    expect(result.message).toContain("Hide it instead");

    const db = await getTestDatabase();
    expect(await db.select().from(item).where(eq(item.id, "cookie_1"))).toHaveLength(1);
    expect(await userItemsOf("cookie_1")).toHaveLength(3);
    expect(await db.select().from(actionLog)).toHaveLength(0);
  });

  it("refuses to delete an item that quests or other items still reward", async () => {
    await insertQuests([
      {
        id: "q1",
        name: "Pick the presents!",
        content: {
          objectives: [{ reward_items: [{ ids: ["cookie_1"], number: 1 }] }],
        } as never,
      },
    ]);
    await insertItems([
      {
        id: "chest",
        name: "Christmas Cookie Chest",
        itemType: "CONSUMABLE",
        effects: [{ type: "rewards", reward_items: [{ ids: ["cookie_1"] }] }] as never,
      },
    ]);
    const api = await callerFor(itemRouter, "staff");

    // A similar ID that only matches through the `_` wildcard is not a reference.
    expect(await api.getDeleteImpact({ id: "cookieX1" })).toMatchObject({
      inUse: false,
    });
    expect(await api.getDeleteImpact({ id: "cookie_1" })).toMatchObject({
      ownerCount: 0,
      quests: [{ id: "q1", name: "Pick the presents!" }],
      items: [{ id: "chest", name: "Christmas Cookie Chest" }],
      inUse: true,
    });
    const result = await api.delete({ id: "cookie_1" });
    expect(result.success).toBe(false);
    expect(result.message).toContain("1 quest references it (Pick the presents!)");
    expect(result.message).toContain("1 item references it in effects");
    expect(
      await (await getTestDatabase())
        .select()
        .from(item)
        .where(eq(item.id, "cookie_1")),
    ).toHaveLength(1);
  });

  it("deletes an unused item without asking for force", async () => {
    const api = await callerFor(itemRouter, "staff");
    expect(await api.delete({ id: "cookieX1" })).toMatchObject({ success: true });
    const logs = await (await getTestDatabase()).select().from(actionLog);
    expect(logs.map((log) => log.changes)).toEqual([["Deleted: Other Cookie"]]);
  });

  it("requires force to remove learned recipes even after the teaching scroll is gone", async () => {
    const db = await getTestDatabase();
    const api = await callerFor(itemRouter, "staff");
    await insertItems([
      {
        id: "recipe-scroll",
        name: "Cookie Scroll",
        itemType: "CONSUMABLE",
        effects: [UnlockRecipeTag.parse({ itemIds: ["cookie_1"] })],
      },
    ]);
    expect(await api.getDeleteImpact({ id: "cookie_1" })).toMatchObject({
      items: [{ id: "recipe-scroll", name: "Cookie Scroll" }],
      inUse: true,
    });
    await db.insert(userCraftingRecipe).values([
      { userId: "alice", itemId: "cookie_1" },
      { userId: "bob", itemId: "cookie_1" },
      { userId: "alice", itemId: "cookieX1" },
    ]);
    expect((await api.delete({ id: "recipe-scroll" })).success).toBe(true);
    expect(await api.getDeleteImpact({ id: "cookie_1" })).toMatchObject({
      ownerCount: 0,
      quantity: 0,
      learnedRecipeCount: 2,
      items: [],
      inUse: true,
    });
    expect(await api.delete({ id: "cookie_1" })).toMatchObject({
      success: false,
      message: expect.stringContaining("2 players have learned its recipe"),
    });
    expect(await db.query.userCraftingRecipe.findMany()).toHaveLength(3);
    expect((await api.delete({ id: "cookie_1", force: true })).success).toBe(true);
    expect(await db.query.userCraftingRecipe.findMany()).toMatchObject([
      { userId: "alice", itemId: "cookieX1" },
    ]);
  });

  it("logs every owner on force delete but only tracks player losses", async () => {
    const db = await getTestDatabase();
    await db.update(item).set({ trackHistory: true }).where(eq(item.id, "cookie_1"));
    await db.update(userData).set({ isAi: true }).where(eq(userData.userId, "bob"));
    await insertUserItems([
      { id: "a1", userId: "alice", itemId: "cookie_1", quantity: 2 },
      { id: "a2", userId: "alice", itemId: "cookie_1", quantity: 1 },
      { id: "b1", userId: "bob", itemId: "cookie_1", quantity: 4 },
      { id: "keep", userId: "bob", itemId: "cookieX1", quantity: 9 },
    ]);
    const api = await callerFor(itemRouter, "staff");
    expect(await api.delete({ id: "cookie_1" })).toMatchObject({
      success: false,
      message: expect.stringContaining("2 players own it (7 in total)"),
    });
    const result = await api.delete({ id: "cookie_1", force: true });
    expect(result).toMatchObject({ success: true });
    expect(result.message).toContain("removed 7 from 2 players");

    expect(await db.select().from(item).where(eq(item.id, "cookie_1"))).toHaveLength(0);
    expect(await userItemsOf("cookie_1")).toHaveLength(0);
    expect(await userItemsOf("cookieX1")).toHaveLength(1);

    expect(await db.select().from(itemHistory)).toMatchObject([
      { userId: "alice", quantity: 3, kind: "DELETE", otherUserId: "staff" },
    ]);
    const logs = await db
      .select()
      .from(actionLog)
      .where(eq(actionLog.relatedId, "cookie_1"));
    const ownerLog = logs.find((log) => log.relatedValue > 0);
    expect(ownerLog).toMatchObject({
      userId: "staff",
      tableName: "item",
      relatedId: "cookie_1",
      relatedMsg: "Delete: Removed 7 Christmas Cookie from 2 players",
      relatedValue: 7,
      changes: ["Removed 7 Christmas Cookie from 2 players", "alice: 3", "bob: 4"],
    });
    expect(logs.map((log) => log.changes)).toContainEqual([
      "Deleted: Christmas Cookie",
    ]);
  });

  it("clamps long supplementary-Unicode item names by code point in the owner delete log", async () => {
    const emojiName = "🍪".repeat(180);
    await insertItems([
      { id: "emoji_cookie", name: emojiName, itemType: "CONSUMABLE" },
    ]);
    await insertUserItems([
      { id: "e1", userId: "alice", itemId: "emoji_cookie", quantity: 1 },
    ]);
    const api = await callerFor(itemRouter, "staff");
    const result = await api.delete({ id: "emoji_cookie", force: true });
    expect(result).toMatchObject({ success: true });

    const db = await getTestDatabase();
    const ownerLog = (
      await db.select().from(actionLog).where(eq(actionLog.relatedId, "emoji_cookie"))
    ).find((log) => log.relatedValue > 0);
    expect(ownerLog?.relatedMsg).toBeDefined();
    expect(Array.from(ownerLog?.relatedMsg ?? "")).toHaveLength(191);
  });

  it("ignores zero-quantity tombstones and sums active negative merge claims by magnitude", async () => {
    await insertUserItems([
      { id: "tombstone", userId: "alice", itemId: "cookieX1", quantity: 0 },
      { id: "claim-1", userId: "alice", itemId: "cookie_1", quantity: -2 },
      { id: "live-1", userId: "alice", itemId: "cookie_1", quantity: 3 },
      { id: "tombstone-2", userId: "bob", itemId: "cookie_1", quantity: 0 },
    ]);
    const api = await callerFor(itemRouter, "staff");

    // Zero-quantity tombstones alone do not block deletion.
    expect(await api.getDeleteImpact({ id: "cookieX1" })).toMatchObject({
      ownerCount: 0,
      quantity: 0,
      inUse: false,
    });
    expect(await api.delete({ id: "cookieX1" })).toMatchObject({
      success: true,
      message: "Item deleted",
    });

    // Negative merge claims count by magnitude and ignore zero tombstones.
    expect(await api.getDeleteImpact({ id: "cookie_1" })).toMatchObject({
      ownerCount: 1,
      quantity: 5,
      inUse: true,
    });
    const forced = await api.delete({ id: "cookie_1", force: true });
    expect(forced).toMatchObject({ success: true });
    expect(forced.message).toContain("removed 5 from 1 player");

    const db = await getTestDatabase();
    const ownerLog = (
      await db.select().from(actionLog).where(eq(actionLog.relatedId, "cookie_1"))
    ).find((log) => log.relatedValue > 0);
    expect(ownerLog).toMatchObject({
      relatedValue: 5,
      changes: ["Removed 5 Christmas Cookie from 1 player", "alice: 5"],
    });
  });

  it("counts and logs imbued crystals and wardrobe cosmetics as owned copies", async () => {
    const db = await getTestDatabase();
    await insertItems([
      { id: "sword", name: "Iron Sword", itemType: "WEAPON", slot: "HAND" },
      { id: "crystal", name: "Flame Crystal", itemType: "CRYSTAL" },
      { id: "mask", name: "Festival Mask", itemType: "ARMOR", slot: "HEAD" },
    ]);
    await insertUserItems([
      { id: "alice-sword", userId: "alice", itemId: "sword", quantity: 1 },
      { id: "bob-sword", userId: "bob", itemId: "sword", quantity: 1 },
      { id: "dead-sword", userId: "bob", itemId: "sword", quantity: 0 },
      { id: "alice-crystal", userId: "alice", itemId: "crystal", quantity: 1 },
    ]);
    await db.insert(userItemImbuement).values([
      {
        id: "imb-alice",
        userItemId: "alice-sword",
        imbuementItemId: "crystal",
        craftingFinishedAt: new Date(),
      },
      {
        id: "imb-bob",
        userItemId: "bob-sword",
        imbuementItemId: "crystal",
        craftingFinishedAt: new Date(),
      },
      {
        id: "imb-tombstone",
        userItemId: "dead-sword",
        imbuementItemId: "crystal",
        craftingFinishedAt: new Date(),
      },
    ]);
    await db
      .insert(userCosmetic)
      .values([{ id: "cos-alice", userId: "alice", itemId: "mask" }]);

    const api = await callerFor(itemRouter, "staff");

    // Crystal: alice has 1 stack + 1 imbuement (2), bob has 1 live imbuement (tombstone ignored).
    expect(await api.getDeleteImpact({ id: "crystal" })).toMatchObject({
      ownerCount: 2,
      quantity: 3,
      inUse: true,
    });
    expect(await api.delete({ id: "crystal" })).toMatchObject({ success: false });
    const crystalForced = await api.delete({ id: "crystal", force: true });
    expect(crystalForced).toMatchObject({ success: true });
    expect(crystalForced.message).toContain("removed 3 from 2 players");
    const crystalLog = (
      await db.select().from(actionLog).where(eq(actionLog.relatedId, "crystal"))
    ).find((log) => log.relatedValue > 0);
    expect(crystalLog).toMatchObject({
      relatedValue: 3,
      changes: ["Removed 3 Flame Crystal from 2 players", "alice: 2", "bob: 1"],
    });
    expect(await db.select().from(userItemImbuement)).toHaveLength(0);

    // Cosmetic: alice owns only a wardrobe unlock.
    expect(await api.getDeleteImpact({ id: "mask" })).toMatchObject({
      ownerCount: 1,
      quantity: 1,
      inUse: true,
    });
    expect(await api.delete({ id: "mask" })).toMatchObject({
      success: false,
      message: expect.stringContaining("1 player owns it (1 in total)"),
    });
    const maskForced = await api.delete({ id: "mask", force: true });
    expect(maskForced).toMatchObject({ success: true });
    expect(maskForced.message).toContain("removed 1 from 1 player");
    const maskLog = (
      await db.select().from(actionLog).where(eq(actionLog.relatedId, "mask"))
    ).find((log) => log.relatedValue > 0);
    expect(maskLog).toMatchObject({
      relatedValue: 1,
      changes: ["Removed 1 Festival Mask from 1 player", "alice: 1"],
    });
    expect(await db.select().from(userCosmetic)).toHaveLength(0);
  });

  it("deduplicates one player across stacks, imbuements and cosmetics in getDeleteImpact", async () => {
    const db = await getTestDatabase();
    await insertItems([
      { id: "sword", name: "Iron Sword", itemType: "WEAPON", slot: "HAND" },
      { id: "gem", name: "Hybrid Gem", itemType: "CRYSTAL" },
    ]);
    await insertUserItems([
      { id: "alice-sword", userId: "alice", itemId: "sword", quantity: 1 },
      { id: "alice-gem-1", userId: "alice", itemId: "gem", quantity: 2 },
      { id: "alice-gem-claim", userId: "alice", itemId: "gem", quantity: -3 },
      { id: "alice-gem-zero", userId: "alice", itemId: "gem", quantity: 0 },
    ]);
    await db.insert(userItemImbuement).values([
      {
        id: "imb-alice-gem",
        userItemId: "alice-sword",
        imbuementItemId: "gem",
        craftingFinishedAt: new Date(),
      },
    ]);
    await db
      .insert(userCosmetic)
      .values([{ id: "cos-alice-gem", userId: "alice", itemId: "gem" }]);

    const api = await callerFor(itemRouter, "staff");
    // 2 + |-3| (stacks) + 1 (imbuement) + 1 (cosmetic) = 7 copies owned by 1 distinct player.
    expect(await api.getDeleteImpact({ id: "gem" })).toMatchObject({
      ownerCount: 1,
      quantity: 7,
      inUse: true,
    });
  });

  it("splits large owner delete logs into bounded itemDeleteOwners batch rows hidden from /manual/logs", async () => {
    const db = await getTestDatabase();
    const ownerCount = MAX_INLINE_OWNED_DELETE_LOG_OWNERS + 1;
    await db.insert(userItem).values(
      Array.from({ length: ownerCount }, (_, index) => ({
        id: `bulk-${index}`,
        userId: `bulk-user-${String(index).padStart(4, "0")}`,
        itemId: "cookie_1",
        quantity: (index % 3) + 1,
      })),
    );
    const expectedTotal = Array.from(
      { length: ownerCount },
      (_, index) => (index % 3) + 1,
    ).reduce((sum, quantity) => sum + quantity, 0);

    let actionLogInserts = 0;
    const countedDb = aroundStatements(
      db,
      actionLog,
      async (run) => {
        actionLogInserts += 1;
        return run();
      },
      { operations: ["insert"] },
    );
    const api = callerForDatabase(itemRouter, "staff", countedDb);
    const result = await api.delete({ id: "cookie_1", force: true });
    expect(result).toMatchObject({ success: true });
    expect(result.message).toContain(
      `removed ${expectedTotal} from ${ownerCount} players`,
    );
    // 1 delete-item log INSERT + 1 multi-row INSERT for the 2 batch rows and 1 summary row.
    expect(actionLogInserts).toBe(2);

    const allLogs = await db
      .select()
      .from(actionLog)
      .where(eq(actionLog.relatedId, "cookie_1"));
    const summaryLog = allLogs.find(
      (log) => log.tableName === "item" && log.relatedValue > 0,
    );
    expect(summaryLog).toMatchObject({
      userId: "staff",
      tableName: "item",
      relatedId: "cookie_1",
      relatedValue: expectedTotal,
      changes: [
        `Removed ${expectedTotal} Christmas Cookie from ${ownerCount} players`,
        "Owner list split across 2 itemDeleteOwners log rows for cookie_1",
      ],
    });

    const batchLogs = allLogs
      .filter((log) => log.tableName === "itemDeleteOwners")
      .sort((a, b) => (a.relatedMsg ?? "").localeCompare(b.relatedMsg ?? ""));
    expect(batchLogs).toHaveLength(2);
    expect(batchLogs[0]?.relatedMsg).toBe("Delete owners (1/2): Christmas Cookie");
    expect(batchLogs[1]?.relatedMsg).toBe("Delete owners (2/2): Christmas Cookie");
    expect(batchLogs[0]?.changes).toHaveLength(MAX_INLINE_OWNED_DELETE_LOG_OWNERS);
    expect(batchLogs[1]?.changes).toHaveLength(1);
    expect(batchLogs.reduce((sum, log) => sum + log.relatedValue, 0)).toBe(
      expectedTotal,
    );
    expect(batchLogs.flatMap((log) => log.changes as string[])).toEqual(
      Array.from(
        { length: ownerCount },
        (_, index) => `bulk-user-${String(index).padStart(4, "0")}: ${(index % 3) + 1}`,
      ),
    );

    // /manual/logs only queries LOG_TYPES (e.g. "item"), so batch rows stay out of the UI feed.
    const logsApi = await callerFor(logsRouter, "staff");
    const itemLogFeed = await logsApi.getContentChanges({
      logtype: "item",
      relatedId: "cookie_1",
      limit: 50,
    });
    expect(itemLogFeed.data.length).toBe(2);
    expect(
      itemLogFeed.data.every((entry) => (entry.changes as string[]).length <= 2),
    ).toBe(true);

    // Custom chunkSize splits evenly, preserves per-batch totals and fits in 1 multi-row INSERT.
    let customInserts = 0;
    const countedCustomDb = aroundStatements(
      db,
      actionLog,
      async (run) => {
        customInserts += 1;
        return run();
      },
      { operations: ["insert"] },
    );
    await recordOwnedDeleteActionLogs(
      countedCustomDb,
      { userId: "staff" },
      { id: "cookieX1", name: "Other Cookie" },
      [
        { userId: "u1", quantity: 2 },
        { userId: "u2", quantity: 3 },
        { userId: "u3", quantity: 4 },
        { userId: "u4", quantity: 5 },
        { userId: "u5", quantity: 6 },
      ],
      2,
    );
    expect(customInserts).toBe(1);
    const customBatches = (
      await db.select().from(actionLog).where(eq(actionLog.relatedId, "cookieX1"))
    )
      .filter((log) => log.tableName === "itemDeleteOwners")
      .sort((a, b) => (a.relatedMsg ?? "").localeCompare(b.relatedMsg ?? ""));
    expect(customBatches.map((log) => log.relatedValue)).toEqual([5, 9, 6]);
    expect(customBatches.map((log) => log.changes)).toEqual([
      ["u1: 2", "u2: 3"],
      ["u3: 4", "u4: 5"],
      ["u5: 6"],
    ]);
  });

  it("writes multi-chunk owner delete logs sequentially with the item summary row last", async () => {
    const db = await getTestDatabase();
    // 11 batch rows + 1 summary row = 12 rows -> 2 sequential INSERTs at 10 rows per statement.
    const batchCount = MAX_OWNED_DELETE_LOG_ROWS_PER_INSERT + 1;
    const owners = Array.from({ length: batchCount * 2 - 1 }, (_, index) => ({
      userId: `chunk-user-${String(index).padStart(2, "0")}`,
      quantity: index + 1,
    }));

    let inFlight = 0;
    let maxInFlight = 0;
    const snapshots: { batchRows: number; summaryRows: number }[] = [];
    const trackedDb = aroundStatements(
      db,
      actionLog,
      async (run) => {
        inFlight += 1;
        maxInFlight = Math.max(maxInFlight, inFlight);
        try {
          const result = await run();
          const committed = await db
            .select({ tableName: actionLog.tableName })
            .from(actionLog)
            .where(eq(actionLog.relatedId, "cookie_1"));
          snapshots.push({
            batchRows: committed.filter((row) => row.tableName === "itemDeleteOwners")
              .length,
            summaryRows: committed.filter((row) => row.tableName === "item").length,
          });
          return result;
        } finally {
          inFlight -= 1;
        }
      },
      { operations: ["insert"] },
    );

    await recordOwnedDeleteActionLogs(
      trackedDb,
      { userId: "staff" },
      { id: "cookie_1", name: "Christmas Cookie" },
      owners,
      2,
    );

    expect(maxInFlight).toBe(1);
    expect(snapshots).toEqual([
      { batchRows: MAX_OWNED_DELETE_LOG_ROWS_PER_INSERT, summaryRows: 0 },
      { batchRows: batchCount, summaryRows: 1 },
    ]);

    // Re-running on a retry preserves the existing rows without creating duplicates.
    await recordOwnedDeleteActionLogs(
      db,
      { userId: "staff" },
      { id: "cookie_1", name: "cookie_1" },
      owners,
      2,
    );
    const afterRetry = await db
      .select()
      .from(actionLog)
      .where(eq(actionLog.relatedId, "cookie_1"));
    expect(afterRetry).toHaveLength(batchCount + 1);
    expect(afterRetry.find((row) => row.tableName === "item")?.relatedMsg).toContain(
      "Christmas Cookie",
    );

    // A failure in an earlier chunk stops before the final summary row is persisted.
    await expect(
      recordOwnedDeleteActionLogs(
        failStatements(db, actionLog, 1, { operations: ["insert"] }),
        { userId: "staff" },
        { id: "cookieX1", name: "Other Cookie" },
        owners,
        2,
      ),
    ).rejects.toThrow("Statement failed on purpose");
    expect(
      await db.select().from(actionLog).where(eq(actionLog.relatedId, "cookieX1")),
    ).toHaveLength(0);
  });

  it("refuses a non-forced delete when ownership or content references arrive before parent deletion", async () => {
    const db = await getTestDatabase();
    await insertItems([
      { id: "sword", name: "Iron Sword", itemType: "WEAPON", slot: "HAND" },
      { id: "hat", name: "Festival Hat", itemType: "ARMOR", slot: "HEAD" },
      { id: "scroll", name: "Quest Scroll", itemType: "CONSUMABLE" },
      { id: "gem", name: "Reward Gem", itemType: "CONSUMABLE" },
      { id: "cake", name: "Cake", itemType: "CONSUMABLE" },
    ]);
    await insertUserItems([
      { id: "alice-sword", userId: "alice", itemId: "sword", quantity: 1 },
    ]);

    for (const [label, itemId, acquire] of [
      [
        "inventory stack",
        "cookie_1",
        () =>
          insertUserItems([
            { id: "raced-stack", userId: "alice", itemId: "cookie_1", quantity: 1 },
          ]),
      ],
      [
        "imbued crystal",
        "cookieX1",
        () =>
          db.insert(userItemImbuement).values({
            id: "raced-imb",
            userItemId: "alice-sword",
            imbuementItemId: "cookieX1",
            craftingFinishedAt: new Date(),
          }),
      ],
      [
        "wardrobe cosmetic",
        "hat",
        () =>
          db
            .insert(userCosmetic)
            .values({ id: "raced-cos", userId: "alice", itemId: "hat" }),
      ],
      [
        "learned recipe",
        "cake",
        () => db.insert(userCraftingRecipe).values({ userId: "alice", itemId: "cake" }),
      ],
      [
        "quest reference",
        "scroll",
        () =>
          insertQuests([
            {
              id: "raced-quest",
              name: "Raced Quest",
              content: {
                reward: { reward_items: [{ ids: ["scroll"], number: 1 }] },
                objectives: [],
              } as never,
            },
          ]),
      ],
      [
        "item effect reference",
        "gem",
        () =>
          insertItems([
            {
              id: "raced-chest",
              name: "Raced Chest",
              itemType: "CONSUMABLE",
              effects: [
                {
                  type: "rollitem",
                  reward_items: [{ ids: ["gem"], number: 1 }],
                } as never,
              ],
            },
          ]),
      ],
    ] as const) {
      const raced = callerForDatabase(
        itemRouter,
        "staff",
        beforeStatements(db, item, [acquire], { operations: ["delete"] }),
      );
      const result = await raced.delete({ id: itemId });
      expect(result, label).toMatchObject({
        success: false,
        message: expect.stringContaining("Delete incomplete"),
      });
      expect(await db.select().from(item).where(eq(item.id, itemId))).toHaveLength(1);
    }
    expect(await db.select().from(userCosmetic)).toHaveLength(1);
    expect(await db.select().from(userCraftingRecipe)).toHaveLength(1);
  });

  it("records tracked owners once when variant cleanup needs a retry", async () => {
    const db = await getTestDatabase();
    await db.update(item).set({ trackHistory: true }).where(eq(item.id, "cookie_1"));
    await db.insert(itemVariant).values({
      id: "red",
      itemId: "cookie_1",
      name: "Red",
      image: "/red.png",
      costType: "VARIANT_TOKEN",
    });
    await insertUserItems([
      { id: "a1", userId: "alice", itemId: "cookie_1", quantity: 2 },
    ]);
    const input = { id: "cookie_1", force: true };
    const failing = callerForDatabase(
      itemRouter,
      "staff",
      failStatements(db, itemVariant, 1, { operations: ["delete"] }),
    );
    await expect(failing.delete(input)).rejects.toThrow("Statement failed on purpose");
    expect(await userItemsOf(input.id)).toHaveLength(1);
    expect((await (await callerFor(itemRouter, "staff")).delete(input)).success).toBe(
      true,
    );
    expect(await userItemsOf(input.id)).toHaveLength(0);
    expect(await db.select().from(itemHistory)).toMatchObject([
      {
        userId: "alice",
        itemId: "cookie_1",
        quantity: 2,
        kind: "DELETE",
        otherUserId: "staff",
      },
    ]);
  });

  it("skips the upfront reference impact scan on forced deletes", async () => {
    const db = await getTestDatabase();
    const api = callerForDatabase(itemRouter, "staff", failStatements(db, quest));
    expect(await api.delete({ id: "cookie_1", force: true })).toMatchObject({
      success: true,
    });
    expect(await db.select().from(item).where(eq(item.id, "cookie_1"))).toHaveLength(0);
  });

  describe("permissions", () => {
    it("hides the owner check from players", async () => {
      const api = await callerFor(itemRouter, "alice");
      await expect(api.getDeleteImpact({ id: "cookie_1" })).rejects.toThrow(
        "Only content staff",
      );
    });
  });
});
