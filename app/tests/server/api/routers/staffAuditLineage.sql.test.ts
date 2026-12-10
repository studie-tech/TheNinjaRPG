import { beforeEach, expect, it } from "bun:test";
import { createHash } from "node:crypto";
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
import { updateRewards } from "@/server/utils/questRewards";
import { prepareStaffAudit } from "@/server/utils/staffAudit";
import { PostProcessedRewardSchema } from "@/validators/rewards";
import { STAFF_AUDIT_MAX_ASSETS } from "@/validators/staffAudit";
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
  it.each([
    ["complete", 0],
    ["lost response", 0],
    ["missing receipt", 0],
    ["missing receipt", 1],
    ["applied receipt", 0],
    ["applied receipt", 1],
  ] as const)(
    "publishes a large merge only with every receipt (%s, chunk %i)",
    async (outcome, chunkIndex) => {
      const db = await getTestDatabase();
      await db.update(item).set({ stackSize: 9999 });
      const receivedAt = new Date("2026-03-01T00:00:00Z");
      await db.update(userItem).set({ receivedAt: new Date("2026-01-01T00:00:00Z") });
      await insertUserItems(
        Array.from({ length: STAFF_AUDIT_MAX_ASSETS }, (_, index) => ({
          id: `large-${index}`,
          userId: "lineage-staff",
          itemId: "lineage-item",
          quantity: 1,
          receivedAt,
        })),
      );
      const before = await db.query.userItem.findMany();
      let interrupted = false;
      const client = aroundStatements(
        db,
        staffAudit,
        async (run) => {
          const receipts = (await db.query.staffAudit.findMany()).sort(
            (a, b) => b.assets.length - a.assets.length,
          );
          if (receipts.length !== 2 || interrupted) return run();
          interrupted = true;
          if (outcome === "missing receipt")
            await db
              .delete(staffAudit)
              .where(eq(staffAudit.id, receipts[chunkIndex]!.id));
          if (outcome === "applied receipt")
            await db
              .update(staffAudit)
              .set({ appliedAt: new Date() })
              .where(eq(staffAudit.id, receipts[chunkIndex]!.id));
          const result = await run();
          if (outcome === "lost response") throw new Error("Lost publication response");
          return result;
        },
        { operations: ["execute"] },
      );
      const result = await callerForDatabase(
        itemRouter,
        "lineage-staff",
        client,
      ).mergeStacks({ itemId: "lineage-item" });
      expect(interrupted).toBe(true);
      const committed = outcome === "complete" || outcome === "lost response";
      expect(result.success).toBe(committed);
      const copies = await db.query.userItem.findMany();
      const receipts = await db.query.staffAudit.findMany();
      if (!committed) {
        expect(
          copies.map(({ id, quantity, receivedAt }) => ({ id, quantity, receivedAt })),
        ).toEqual(
          before.map(({ id, quantity, receivedAt }) => ({ id, quantity, receivedAt })),
        );
        expect(receipts.filter((receipt) => receipt.appliedAt)).toHaveLength(
          outcome === "applied receipt" ? 1 : 0,
        );
        return;
      }
      expect(copies).toHaveLength(1);
      expect(copies[0]).toMatchObject({
        quantity: STAFF_AUDIT_MAX_ASSETS + 6,
        receivedAt,
      });
      expect(receipts).toHaveLength(2);
      for (const receipt of receipts) {
        expect(receipt.changes).toEqual([
          {
            field: "quantity",
            before: STAFF_AUDIT_MAX_ASSETS + 6,
            after: STAFF_AUDIT_MAX_ASSETS + 6,
          },
          { field: "inventory", before: STAFF_AUDIT_MAX_ASSETS + 1, after: 1 },
        ]);
      }
      expect(new Set(receipts.map((receipt) => receipt.correlationId)).size).toBe(1);
      expect(
        receipts.every(
          (receipt) =>
            receipt.appliedAt && receipt.assets.length <= STAFF_AUDIT_MAX_ASSETS,
        ),
      ).toBe(true);
      const assets = receipts.flatMap((receipt) => receipt.assets);
      expect(assets.map((asset) => asset.instanceId).sort()).toEqual(
        before.map((copy) => copy.id).sort(),
      );
      expect(assets.reduce((n, asset) => n + (asset.quantityBefore ?? 0), 0)).toBe(
        STAFF_AUDIT_MAX_ASSETS + 6,
      );
      expect(assets.reduce((n, asset) => n + (asset.quantityAfter ?? 0), 0)).toBe(
        STAFF_AUDIT_MAX_ASSETS + 6,
      );
    },
    30000,
  );
  it.each([false, true])(
    "preserves reward definition visibility across split and merge (%s)",
    async (hidden) => {
      const db = await getTestDatabase();
      const definitionId = hidden ? "hidden-lineage-item" : "visible-lineage-item";
      const name = hidden ? "Unreleased lineage item" : "Released lineage item";
      await insertItems([
        { id: definitionId, name, hidden, canStack: true, stackSize: 10 },
      ]);
      const owner = (await db.query.userData.findFirst({
        where: eq(userData.userId, "lineage-staff"),
      }))!;
      await updateRewards({
        client: db,
        user: owner,
        reason: "Reward",
        rewards: PostProcessedRewardSchema.parse({
          reward_items: Array.from({ length: 4 }, () => definitionId),
        }),
      });
      const audit = callerForDatabase(staffAuditRouter, owner.userId, db);
      const grant = (await audit.getEvents({ kind: "REWARD_GRANT" })).data[0]!;
      const sourceId = grant.assets[0]!.instanceId!;
      const splitResult = await splitItemStack(db, sourceId, owner.userId, 2);
      expect(splitResult.success).toBe(true);
      if (!splitResult.success) throw new Error(splitResult.message);
      expect(
        (
          await callerForDatabase(itemRouter, owner.userId, db).mergeStacks({
            itemId: definitionId,
          })
        ).success,
      ).toBe(true);
      const events = (await audit.getEvents({ participantId: owner.userId })).data;
      const split = events.find((event) => event.kind === "ITEM_SPLIT")!;
      const merge = events.find((event) => event.kind === "ITEM_MERGE")!;
      const publicDefinitionId = hidden
        ? createHash("sha256").update(`item:${definitionId}`).digest("hex")
        : definitionId;
      for (const event of [grant, split, merge]) {
        for (const asset of event.assets) {
          expect(asset.definitionId).toBe(publicDefinitionId);
          if (hidden) expect(asset).not.toHaveProperty("name");
          else expect(asset.name).toBe(name);
        }
        if (hidden) {
          expect(JSON.stringify(event)).not.toContain(definitionId);
          expect(JSON.stringify(event)).not.toContain(name);
        }
      }
      expect(split.sourceId).toBe(sourceId);
      expect(split.assets).toContainEqual(
        expect.objectContaining({
          instanceId: sourceId,
          quantity: -2,
          quantityBefore: 4,
          quantityAfter: 2,
        }),
      );
      expect(split.assets).toContainEqual(
        expect.objectContaining({
          instanceId: splitResult.newUserItemId,
          sourceInstanceId: sourceId,
          quantity: 2,
          quantityBefore: 0,
          quantityAfter: 2,
        }),
      );
      expect(merge.sourceId).toBe(hidden ? null : definitionId);
      expect(merge.assets.map((asset) => asset.instanceId).sort()).toEqual(
        [sourceId, splitResult.newUserItemId].sort(),
      );
      expect(merge.assets.map((asset) => asset.quantityBefore)).toEqual([2, 2]);
      expect(merge.assets.map((asset) => asset.quantityAfter).sort()).toEqual([0, 4]);
      expect(merge.assets.reduce((total, asset) => total + asset.quantity, 0)).toBe(0);
      const copies = await db
        .select()
        .from(userItem)
        .where(eq(userItem.itemId, definitionId));
      expect(copies).toHaveLength(1);
      expect(copies[0]?.quantity).toBe(4);
    },
  );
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
