import { beforeEach, expect, it } from "bun:test";
import { ITEM_HISTORY_DAYS } from "@/drizzle/constants";
import { item, itemHistory, quest, storeUserIdAlias, userData } from "@/drizzle/schema";
import { deleteRowsForUser } from "@/queries/accountDeletion";
import {
  changeItemHistoryCounterparty,
  deleteExpiredItemHistory,
} from "@/queries/itemHistory";
import { logsRouter } from "@/server/api/routers/logs";
import { recordItemHistory } from "@/server/utils/itemHistory";
import { retireStoreUserId } from "@/server/utils/purchases/storeIdentity";
import { addDays } from "@/utils/time";
import { insertItems, insertQuests, insertUsers } from "../../../setup/factories";
import { beforeStatements } from "../../../setup/statements";
import {
  callerFor,
  describeWithDatabase,
  getTestDatabase,
  resetTables,
} from "../../../setup/testDatabase";

const staff = () => callerFor(logsRouter, "staff");
const event = { userId: "seller", itemId: "rare", quantity: 3, createdAt: new Date() };
const itemId = event.itemId;

describeWithDatabase("staff item history", () => {
  beforeEach(async () => {
    await resetTables(itemHistory, userData, item, quest, storeUserIdAlias);
    await insertUsers([
      { userId: "staff", username: "Watcher", role: "CONTENT" },
      { userId: "seller", username: "Seller" },
      { userId: "buyer", username: "Buyer" },
    ]);
    await insertItems([{ id: itemId, name: "Rare drop", rarity: "LEGENDARY" }]);
    await insertQuests([
      { id: "event", name: "Winter", questType: "event", hidden: true },
    ]);
    const db = await getTestDatabase();
    await db.insert(itemHistory).values([
      {
        ...event,
        id: "a".repeat(21),
        kind: "OFFER",
        questId: "event",
        chance: 5,
        roll: 2.4,
      },
      { ...event, id: "b".repeat(21), kind: "GRANT", questId: "event" },
      { ...event, id: "c".repeat(21), kind: "AUCTION", otherUserId: "buyer" },
      {
        ...event,
        id: "d".repeat(21),
        kind: "REWARD",
        createdAt: addDays(new Date(), -ITEM_HISTORY_DAYS - 1),
      },
    ]);
  });
  it("refuses players and unscoped scans", async () => {
    await expect(
      (await callerFor(logsRouter, "seller")).getItemHistory({ itemId }),
    ).rejects.toThrow("Staff access required");
    await expect((await staff()).getItemHistory({})).rejects.toThrow("Select an item");
  });
  it("pages same-time rows once, filters either participant and includes hidden quest names", async () => {
    const api = await staff();
    const page = await api.getItemHistory({ itemId, limit: 2 });
    expect(page.data.map((r) => r.kind)).toEqual(["AUCTION", "GRANT"]);
    const next = await api.getItemHistory({
      itemId,
      limit: 2,
      cursor: page.nextCursor,
    });
    expect(next.nextCursor).toBeUndefined();
    expect(next.data).toMatchObject([
      {
        questName: "Winter",
        itemName: "Rare drop",
        username: "Seller",
        kind: "OFFER",
        roll: 2.4,
        chance: 5,
      },
    ]);
    expect((await api.getItemHistory({ userId: "buyer" })).data).toMatchObject([
      { otherUsername: "Buyer", kind: "AUCTION" },
    ]);
    expect(
      (await api.getItemHistory({ userId: "seller", questId: "event", kind: "GRANT" }))
        .data,
    ).toHaveLength(1);
  });
  it("cannot restore a retired owner or counterparty after history cleanup", async () => {
    const db = await getTestDatabase();
    const client = beforeStatements(db, itemHistory, [
      async () => {
        await retireStoreUserId(db, "seller");
        await deleteRowsForUser(db, itemHistory, "seller");
        await changeItemHistoryCounterparty(db, "seller", null);
      },
    ]);
    await recordItemHistory(client, [
      { itemId, userId: "seller", kind: "SALE", quantity: 1 },
      { itemId, userId: "buyer", otherUserId: "seller", kind: "AUCTION", quantity: 2 },
      { itemId, userId: "buyer", otherUserId: "staff", kind: "ADJUST", quantity: 3 },
    ]);
    expect(
      await db.query.itemHistory.findMany({ orderBy: itemHistory.quantity }),
    ).toMatchObject([
      { userId: "buyer", otherUserId: null, quantity: 2 },
      { userId: "buyer", otherUserId: "staff", quantity: 3 },
    ]);
  });
  it("guards transactional purchases and trades after owner cleanup", async () => {
    const db = await getTestDatabase();
    await retireStoreUserId(db, "seller");
    await deleteRowsForUser(db, itemHistory, "seller");
    await db.transaction((tx) =>
      recordItemHistory(
        tx,
        [
          { itemId, userId: "seller", kind: "PURCHASE", quantity: 1 },
          {
            itemId,
            userId: "buyer",
            otherUserId: "seller",
            kind: "TRADE",
            quantity: 2,
          },
        ],
        true,
      ),
    );
    expect(await db.select().from(itemHistory)).toMatchObject([
      { userId: "buyer", otherUserId: null, kind: "TRADE", quantity: 2 },
    ]);
  });
  it("expires old rows and detaches a deleted counterparty without losing the seller's event", async () => {
    const db = await getTestDatabase();
    await deleteExpiredItemHistory(db, 10);
    await changeItemHistoryCounterparty(db, "buyer", null);
    const rows = await db.select().from(itemHistory);
    expect(rows).toHaveLength(3);
    expect(rows.find((r) => r.kind === "AUCTION")?.otherUserId).toBeNull();
  });
});
