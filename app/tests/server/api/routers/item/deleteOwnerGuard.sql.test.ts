import { beforeEach, describe, expect, it } from "bun:test";
import { eq } from "drizzle-orm";
import {
  actionLog,
  item,
  itemVariant,
  quest,
  userData,
  userItem,
  userItemImbuement,
  userItemVariant,
} from "@/drizzle/schema";
import { itemRouter } from "@/server/api/routers/item";
import {
  insertItems,
  insertQuests,
  insertUserItems,
  insertUsers,
} from "../../../../setup/factories";
import { stubRateLimitTransport } from "../../../../setup/rateLimit";
import {
  callerFor,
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
    expect(result.message).toContain("1 quest reward it (Pick the presents!)");
    expect(result.message).toContain("1 item reference it in effects");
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

  it("logs every owner and quantity when a forced delete removes their copies", async () => {
    await insertUserItems([
      { id: "a1", userId: "alice", itemId: "cookie_1", quantity: 2 },
      { id: "a2", userId: "alice", itemId: "cookie_1", quantity: 1 },
      { id: "b1", userId: "bob", itemId: "cookie_1", quantity: 4 },
      { id: "keep", userId: "bob", itemId: "cookieX1", quantity: 9 },
    ]);
    const api = await callerFor(itemRouter, "staff");
    const result = await api.delete({ id: "cookie_1", force: true });
    expect(result).toMatchObject({ success: true });
    expect(result.message).toContain("removed 7 from 2 players");

    const db = await getTestDatabase();
    expect(await db.select().from(item).where(eq(item.id, "cookie_1"))).toHaveLength(0);
    expect(await userItemsOf("cookie_1")).toHaveLength(0);
    expect(await userItemsOf("cookieX1")).toHaveLength(1);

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

  describe("permissions", () => {
    it("hides the owner check from players", async () => {
      const api = await callerFor(itemRouter, "alice");
      await expect(api.getDeleteImpact({ id: "cookie_1" })).rejects.toThrow(
        "Only content staff",
      );
    });
  });
});
