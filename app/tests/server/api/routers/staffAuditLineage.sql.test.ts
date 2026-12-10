import { beforeEach, expect, it } from "bun:test";
import { eq } from "drizzle-orm";
import {
  item,
  staffAudit,
  storeUserIdAlias,
  userData,
  userItem,
} from "@/drizzle/schema";
import { updateUserDataForUpdateBloodline } from "@/queries/bloodline";
import { itemRouter, splitItemStack } from "@/server/api/routers/item";
import { staffAuditRouter } from "@/server/api/routers/staffAudit";
import { prepareStaffAudit } from "@/server/utils/staffAudit";
import { insertItems, insertUserItems, insertUsers } from "../../../setup/factories";
import { aroundStatements } from "../../../setup/statements";
import {
  callerForDatabase,
  describeWithDatabase,
  getTestDatabase,
  resetTables,
} from "../../../setup/testDatabase";

describeWithDatabase("staff audit item lineage", () => {
  beforeEach(async () => {
    await resetTables(staffAudit, storeUserIdAlias, userItem, item, userData);
    await insertUsers([{ userId: "lineage-staff", role: "OWNER", status: "AWAKE" }]);
    await insertItems([
      {
        id: "lineage-item",
        name: "Stacked item",
        itemType: "CONSUMABLE",
        canStack: true,
        stackSize: 10,
      },
    ]);
    await insertUserItems([
      {
        id: "lineage-source",
        userId: "lineage-staff",
        itemId: "lineage-item",
        quantity: 6,
      },
    ]);
  });
  it.each([false, true])(
    "guards bloodright refund facts against a concurrent purchase (%s)",
    async (raced) => {
      const db = await getTestDatabase();
      await db
        .update(userData)
        .set({ bloodlineId: "previous-line", bloodrightSpent: 77, seichiSilver: 10 })
        .where(eq(userData.userId, "lineage-staff"));
      const owner = (await db.query.userData.findFirst({
        where: eq(userData.userId, "lineage-staff"),
      }))!;
      const receipt = await prepareStaffAudit(db, {
        actorId: owner.userId,
        targetId: owner.userId,
        kind: "BLOODLINE_CHANGE",
        changes: [{ field: "seichiSilver", effect: "delta", before: null, after: 77 }],
      });
      if (raced)
        await db
          .update(userData)
          .set({ bloodrightSpent: 88 })
          .where(eq(userData.userId, owner.userId));
      const written = await updateUserDataForUpdateBloodline(
        db,
        { id: "next-line" },
        0,
        owner,
        new Date(),
        undefined,
        receipt!,
      );
      expect(written.rowsAffected > 0).toBe(!raced);
      const after = await db.query.userData.findFirst({
        where: eq(userData.userId, owner.userId),
      });
      expect(after).toMatchObject(
        raced
          ? { bloodlineId: "previous-line", bloodrightSpent: 88, seichiSilver: 10 }
          : { bloodlineId: "next-line", bloodrightSpent: 0, seichiSilver: 87 },
      );
      expect((await db.query.staffAudit.findFirst())?.appliedAt !== null).toBe(!raced);
    },
  );

  it("retains split inputs and outputs after their copies are merged away", async () => {
    const db = await getTestDatabase();
    const result = await splitItemStack(db, "lineage-source", "lineage-staff", 4);
    expect(result.success).toBe(true);
    if (!result.success) throw new Error(result.message);
    const api = callerForDatabase(itemRouter, "lineage-staff", db);
    expect((await api.mergeStacks({ itemId: "lineage-item" })).success).toBe(true);
    const events = (
      await callerForDatabase(staffAuditRouter, "lineage-staff", db).getEvents({
        participantId: "lineage-staff",
      })
    ).data;
    expect(events.map((event) => event.kind).sort()).toEqual([
      "ITEM_MERGE",
      "ITEM_SPLIT",
    ]);
    const split = events.find((event) => event.kind === "ITEM_SPLIT")!;
    expect(split.assets).toContainEqual(
      expect.objectContaining({
        instanceId: result.newUserItemId,
        sourceInstanceId: "lineage-source",
        quantityAfter: 2,
      }),
    );
    const merge = events.find((event) => event.kind === "ITEM_MERGE")!;
    expect(merge.assets.reduce((n, asset) => n + (asset.quantityBefore ?? 0), 0)).toBe(
      6,
    );
    expect(merge.assets.reduce((n, asset) => n + (asset.quantityAfter ?? 0), 0)).toBe(
      6,
    );
    expect(merge.assets.some((asset) => asset.quantityAfter === 0)).toBe(true);
    const copies = await db
      .select()
      .from(userItem)
      .where(eq(userItem.userId, "lineage-staff"));
    expect(copies).toHaveLength(1);
    expect(copies[0]?.quantity).toBe(6);
  });
  it("keeps committed lineage and quantities after a lost publication response", async () => {
    const db = await getTestDatabase();
    await insertUserItems([
      {
        id: "lineage-second",
        userId: "lineage-staff",
        itemId: "lineage-item",
        quantity: 2,
      },
    ]);
    const ambiguous = aroundStatements(
      db,
      staffAudit,
      async (run) => {
        const value = await run();
        const committed = await db.query.staffAudit.findFirst({
          where: eq(staffAudit.kind, "ITEM_MERGE"),
        });
        if (committed?.appliedAt) throw new Error("Lost publication response");
        return value;
      },
      { operations: ["execute"] },
    );
    expect(
      (
        await callerForDatabase(itemRouter, "lineage-staff", ambiguous).mergeStacks({
          itemId: "lineage-item",
        })
      ).success,
    ).toBe(true);
    const copies = await db
      .select()
      .from(userItem)
      .where(eq(userItem.userId, "lineage-staff"));
    expect(copies).toHaveLength(1);
    expect(copies[0]?.quantity).toBe(8);
    expect(
      (await callerForDatabase(staffAuditRouter, "lineage-staff", db).getEvents({}))
        .data,
    ).toHaveLength(1);
  });
});
