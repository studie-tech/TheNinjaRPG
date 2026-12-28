import { beforeEach, expect, it } from "bun:test";
import { eq } from "drizzle-orm";
import { item, itemHistory, userData, userItem } from "@/drizzle/schema";
import { itemRouter } from "@/server/api/routers/item";
import { RepairTag } from "@/validators/combat";
import { insertItems, insertUserItems, insertUsers } from "../../../../setup/factories";
import { beforeStatements, failStatements } from "../../../../setup/statements";
import {
  callerForDatabase,
  describeWithDatabase,
  getTestDatabase,
  resetTables,
} from "../../../../setup/testDatabase";

const userId = "repair-owner";

describeWithDatabase("repair kit consumption history", () => {
  beforeEach(async () => {
    await resetTables(itemHistory, userItem, item, userData);
    await insertUsers([{ userId, status: "AWAKE" }]);
    const kit = {
      itemType: "CONSUMABLE",
      maxDurability: 0,
      destroyOnUse: true,
      trackHistory: true,
    } as const;
    await insertItems([
      { id: "armor", itemType: "ARMOR", maxDurability: 100 },
      { ...kit, id: "small", effects: [RepairTag.parse({ power: 30 })] },
      { ...kit, id: "medium", effects: [RepairTag.parse({ power: 40 })] },
      { ...kit, id: "large", effects: [RepairTag.parse({ power: 50 })] },
    ]);
    await insertUserItems([
      { id: "worn", userId, itemId: "armor", durability: 20 },
      { id: "first", userId, itemId: "small", quantity: 1 },
      { id: "second", userId, itemId: "large", quantity: 2 },
    ]);
  });

  it("records the committed debit when another kit write throws", async () => {
    const db = await getTestDatabase();
    const client = failStatements(db, userItem, 1, {
      when: (set) => "quantity" in set,
    });
    await expect(
      callerForDatabase(itemRouter, userId, client).useRepairAll(),
    ).rejects.toThrow("Statement failed on purpose");
    expect(
      await db.query.userItem.findFirst({ where: eq(userItem.id, "first") }),
    ).toBeUndefined();
    expect(await db.select().from(itemHistory)).toMatchObject([
      { kind: "CONSUME", itemId: "small", referenceId: "first", quantity: 1 },
    ]);
  });

  const changeSecondKitBeforeDebit = async () => {
    const db = await getTestDatabase();
    const client = beforeStatements(
      db,
      userItem,
      [() => db.update(userItem).set({ quantity: 3 }).where(eq(userItem.id, "second"))],
      { when: (set) => "quantity" in set },
    );
    return { db, client };
  };

  it("records only the committed debit whose refund throws", async () => {
    await insertUserItems([{ id: "extra", userId, itemId: "medium", quantity: 1 }]);
    const { db, client } = await changeSecondKitBeforeDebit();
    const failedRefund = failStatements(client, userItem, 1, {
      operations: ["insert"],
    });
    await expect(
      callerForDatabase(itemRouter, userId, failedRefund).useRepairAll(),
    ).rejects.toThrow("Statement failed on purpose");
    expect(
      await db.query.userItem.findFirst({ where: eq(userItem.itemId, "small") }),
    ).toBeUndefined();
    expect(
      await db.query.userItem.findFirst({ where: eq(userItem.itemId, "medium") }),
    ).toMatchObject({ quantity: 1 });
    expect(await db.select().from(itemHistory)).toMatchObject([
      {
        kind: "CONSUME",
        itemId: "small",
        referenceId: "first",
        quantity: 1,
        detail: "Repair all (refund unconfirmed)",
      },
    ]);
  });

  it("omits refunded kits when a stack changes before its debit", async () => {
    const { db, client } = await changeSecondKitBeforeDebit();
    expect(
      (await callerForDatabase(itemRouter, userId, client).useRepairAll()).success,
    ).toBe(false);
    expect(
      await db.query.userItem.findFirst({ where: eq(userItem.itemId, "small") }),
    ).toMatchObject({ quantity: 1 });
    expect(await db.select().from(itemHistory)).toHaveLength(0);
  });
});
