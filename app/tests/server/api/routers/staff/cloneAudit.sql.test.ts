import { afterEach, beforeEach, expect, it, vi } from "bun:test";
import { eq } from "drizzle-orm";
import {
  item,
  jutsu,
  questHistory,
  rankedUserRewards,
  staffAudit,
  storeUserIdAlias,
  userAttribute,
  userCookingJob,
  userData,
  userItem,
  userJutsu,
  userQueue,
} from "@/drizzle/schema";
import { updateUserDataForHandleRotation } from "@/queries/elder";
import { updateUserDataForBuy } from "@/queries/item";
import { updateUserDataForUpdateUserId } from "@/queries/staff";
import { completeStaffAudit, unlinkStaffAuditUser } from "@/queries/staffAudit";
import { staffRouter } from "@/server/api/routers/staff";
import { staffAuditRouter } from "@/server/api/routers/staffAudit";
import type { DrizzleClient, DrizzleTransaction } from "@/server/db";
import { retireStoreUserId } from "@/server/utils/purchases/storeIdentity";
import { prepareStaffAudit } from "@/server/utils/staffAudit";
import {
  insertItems,
  insertJutsus,
  insertUserItems,
  insertUsers,
} from "../../../../setup/factories";
import { stubRateLimitTransport } from "../../../../setup/rateLimit";
import {
  beforeStatements,
  beforeTransaction,
  oneStatementPerTransaction,
} from "../../../../setup/statements";
import {
  callerForDatabase,
  describeWithDatabase,
  getTestDatabase,
  resetTables,
} from "../../../../setup/testDatabase";

const sourceId = "clone-source";
const staffId = "clone-staff";

describeWithDatabase("debug clone audit consistency", () => {
  afterEach(() => vi.restoreAllMocks());
  beforeEach(async () => {
    stubRateLimitTransport();
    await resetTables(
      staffAudit,
      storeUserIdAlias,
      userItem,
      userJutsu,
      userQueue,
      userCookingJob,
      questHistory,
      rankedUserRewards,
      userAttribute,
      userData,
      item,
      jutsu,
    );
    await insertUsers([
      { userId: staffId, username: "Staff", role: "OWNER", bank: 1000, money: 1000 },
      { userId: sourceId, username: "Source", role: "USER", bank: 1000, money: 1000 },
    ]);
  });

  it("publishes debug copy facts without source currency replacement deltas", async () => {
    const db = await getTestDatabase();
    await db
      .update(userData)
      .set({ money: 12345, bank: 23456, seichiSilver: 34567, strength: 432 })
      .where(eq(userData.userId, sourceId));
    expect(
      (
        await callerForDatabase(staffRouter, staffId, db).cloneUserForDebug({
          userId: sourceId,
        })
      ).success,
    ).toBe(true);
    const response = await callerForDatabase(staffAuditRouter, staffId, db).getEvents({
      kind: "DEBUG_COPY",
    });
    const [row] = response.data;
    expect(row?.sourceId).toBe(sourceId);
    expect(row?.changes.some((change) => change.field === "debugCopy")).toBe(true);
    expect(row?.changes).toContainEqual({ field: "strength", before: 10, after: 432 });
    expect(
      row?.changes.some((change) =>
        ["money", "bank", "seichiSilver"].includes(change.field),
      ),
    ).toBe(false);
    expect(
      await db.query.userData.findFirst({ where: eq(userData.userId, staffId) }),
    ).toMatchObject({ money: 12345, bank: 23456, seichiSilver: 34567 });
  });

  it("projects hidden definitions while preserving cloned ownership and orphan copies", async () => {
    const db = await getTestDatabase();
    await insertItems([{ id: "private-item", name: "Unreleased Blade", hidden: true }]);
    await insertJutsus([
      { id: "private-jutsu", name: "Unreleased Technique", hidden: true },
    ]);
    await insertUserItems([
      {
        id: "private-copy",
        userId: sourceId,
        itemId: "private-item",
        quantity: 3,
        level: 12,
        durability: 41,
      },
      { id: "orphan-copy", userId: sourceId, itemId: "missing-item", quantity: 2 },
    ]);
    await db.insert(userJutsu).values([
      { id: "technique-copy", userId: sourceId, jutsuId: "private-jutsu", level: 8 },
      { id: "orphan-technique", userId: sourceId, jutsuId: "missing-jutsu", level: 3 },
    ]);
    expect(
      (
        await callerForDatabase(staffRouter, staffId, db).cloneUserForDebug({
          userId: sourceId,
        })
      ).success,
    ).toBe(true);
    const copies = await db.query.userItem.findMany({
      where: eq(userItem.userId, staffId),
    });
    expect(copies).toContainEqual(
      expect.objectContaining({
        itemId: "private-item",
        quantity: 3,
        level: 12,
        durability: 41,
      }),
    );
    expect(copies).toContainEqual(
      expect.objectContaining({ itemId: "missing-item", quantity: 2 }),
    );
    const techniques = await db.query.userJutsu.findMany({
      where: eq(userJutsu.userId, staffId),
    });
    expect(techniques).toContainEqual(
      expect.objectContaining({ jutsuId: "private-jutsu", level: 8 }),
    );
    expect(techniques).toContainEqual(
      expect.objectContaining({ jutsuId: "missing-jutsu", level: 3 }),
    );
    const response = await staffAuditRouter
      .createCaller({ drizzle: db, userId: staffId, userIp: "127.0.0.1" } as never)
      .getEvents({
        kind: "DEBUG_COPY",
      });
    expect(response.data).toHaveLength(1);
    expect(JSON.stringify(response.data)).not.toMatch(
      /private-item|private-jutsu|Unreleased/,
    );
    const assets = response.data[0]!.assets;
    expect(
      assets.filter((asset) => /^[a-f0-9]{64}$/.test(asset.definitionId)),
    ).toHaveLength(2);
    expect(assets.map((asset) => asset.instanceId).sort()).toEqual(
      [...copies, ...techniques].map((row) => row.id).sort(),
    );
    expect(assets).toContainEqual(
      expect.objectContaining({ definitionId: "missing-item", quantity: 2 }),
    );
    expect(assets).toContainEqual(
      expect.objectContaining({ definitionId: "missing-jutsu", quantity: 1 }),
    );
  });

  it("commits an inventory-only clone and rejects a purchase holding its previous capacity snapshot", async () => {
    const db = await getTestDatabase();
    // Match all copied profile fields so only inventory and the snapshot revision change.
    const staff = (await db.query.userData.findFirst({
      where: eq(userData.userId, staffId),
    }))!;
    await db
      .update(userData)
      .set({ ...staff, userId: sourceId, username: "Source", role: "USER" })
      .where(eq(userData.userId, sourceId));
    await insertUserItems([
      { id: "source-copy", userId: sourceId, itemId: "ore", quantity: 3 },
    ]);
    expect(
      (
        await callerForDatabase(staffRouter, staffId, db).cloneUserForDebug({
          userId: sourceId,
        })
      ).success,
    ).toBe(true);
    const cloned = (await db.query.userData.findFirst({
      where: eq(userData.userId, staffId),
    }))!;
    expect(cloned.updatedAt.getTime()).toBeGreaterThan(staff.updatedAt.getTime());
    expect(
      (await updateUserDataForBuy(db, 1, 0, 0, staff, {}, staffId)).rowsAffected,
    ).toBe(0);
    expect(
      await db.query.userItem.findMany({ where: eq(userItem.userId, staffId) }),
    ).toMatchObject([{ quantity: 3 }]);
  });

  it("sequences replacement deletes and mixed inventory inserts on the transaction session", async () => {
    const db = await getTestDatabase();
    await insertUserItems([
      { id: "source-item", userId: sourceId, itemId: "ore", quantity: 3 },
      { id: "staff-item", userId: staffId, itemId: "old-ore", quantity: 1 },
    ]);
    await db.insert(userJutsu).values([
      { id: "source-jutsu", userId: sourceId, jutsuId: "fire" },
      { id: "staff-jutsu", userId: staffId, jutsuId: "water" },
    ]);
    const serial = oneStatementPerTransaction(db);
    const result = await callerForDatabase(
      staffRouter,
      staffId,
      serial.client,
    ).cloneUserForDebug({ userId: sourceId });
    expect(result.success).toBe(true);
    expect(serial.overlaps).toEqual([]);
    expect(
      await db.query.userItem.findMany({ where: eq(userItem.userId, staffId) }),
    ).toMatchObject([{ itemId: "ore", quantity: 3 }]);
    expect(
      await db.query.userJutsu.findMany({ where: eq(userJutsu.userId, staffId) }),
    ).toMatchObject([{ jutsuId: "fire" }]);
    expect((await db.query.staffAudit.findFirst())?.appliedAt).not.toBeNull();
  });

  it("rejects a clone after the destination loses its reviewed Elder office", async () => {
    const db = await getTestDatabase();
    await db.update(userData).set({ isElder: true, villageId: "elder-village" });
    const racing = new Proxy(db, {
      get(target, key, receiver) {
        if (key !== "transaction") return Reflect.get(target, key, receiver);
        return async (work: Parameters<typeof db.transaction>[0]) => {
          await updateUserDataForHandleRotation(db, ["elder-village"]);
          return db.transaction(work);
        };
      },
    });
    const result = await callerForDatabase(
      staffRouter,
      staffId,
      racing,
    ).cloneUserForDebug({ userId: sourceId });
    expect(result.success).toBe(false);
    expect(
      (await db.query.userData.findFirst({ where: eq(userData.userId, staffId) }))
        ?.isElder,
    ).toBe(false);
    expect(await db.query.staffAudit.findMany()).toHaveLength(0);
  });
  it("rejects a clone when the destination changes villages without advancing its revision", async () => {
    const db = await getTestDatabase();
    const racing = beforeTransaction(db, async () => {
      await db
        .update(userData)
        .set({ villageId: "other-village" })
        .where(eq(userData.userId, staffId));
    });
    const result = await callerForDatabase(
      staffRouter,
      staffId,
      racing,
    ).cloneUserForDebug({ userId: sourceId });
    expect(result.success).toBe(false);
    expect(
      (await db.query.userData.findFirst({ where: eq(userData.userId, staffId) }))
        ?.villageId,
    ).toBe("other-village");
    expect(await db.query.staffAudit.findMany()).toHaveLength(0);
  });

  it("rejects active merge claims before replacing any staff inventory", async () => {
    const db = await getTestDatabase();
    await insertUserItems([
      { id: "reserved", userId: sourceId, itemId: "ore", quantity: -5 },
      { id: "staff-copy", userId: staffId, itemId: "ore", quantity: 2 },
    ]);
    const before = await db.query.userData.findFirst({
      where: eq(userData.userId, staffId),
    });
    const result = await callerForDatabase(staffRouter, staffId, db).cloneUserForDebug({
      userId: sourceId,
    });
    expect(result.success).toBe(false);
    expect(result.message).toContain("Retry");
    expect(
      await db.query.userData.findFirst({ where: eq(userData.userId, staffId) }),
    ).toEqual(before);
    expect(
      await db.query.userItem.findMany({ where: eq(userItem.userId, staffId) }),
    ).toMatchObject([{ id: "staff-copy", quantity: 2 }]);
    expect(await db.query.staffAudit.findMany()).toHaveLength(0);
  });

  it("uses the same positive item list for inserts and receipts and skips tombstones", async () => {
    const db = await getTestDatabase();
    await insertUserItems([
      { id: "zero", userId: sourceId, itemId: "ore", quantity: 0 },
      { id: "positive", userId: sourceId, itemId: "ore", quantity: 3 },
    ]);
    expect(
      (
        await callerForDatabase(staffRouter, staffId, db).cloneUserForDebug({
          userId: sourceId,
        })
      ).success,
    ).toBe(true);
    const copies = await db.query.userItem.findMany({
      where: eq(userItem.userId, staffId),
    });
    expect(copies).toHaveLength(1);
    expect((await db.query.staffAudit.findFirst())?.assets).toMatchObject([
      { instanceId: copies[0]?.id, quantity: 3 },
    ]);
  });

  it.each([2000, 2001])(
    "bounds cloned item copies at %s before replacing staff inventory",
    async (count) => {
      const db = await getTestDatabase();
      await insertUserItems(
        Array.from({ length: count }, (_, i) => ({
          id: `source-copy-${i}`,
          userId: sourceId,
          itemId: "ore",
          quantity: 1,
        })),
      );
      const before = await db.query.userData.findFirst({
        where: eq(userData.userId, staffId),
      });
      const result = await callerForDatabase(
        staffRouter,
        staffId,
        db,
      ).cloneUserForDebug({ userId: sourceId });
      expect(result.success).toBe(count === 2000);
      expect(
        await db.query.userItem.findMany({ where: eq(userItem.userId, staffId) }),
      ).toHaveLength(count === 2000 ? 2000 : 0);
      if (count === 2000)
        expect((await db.query.staffAudit.findFirst())?.assets).toHaveLength(2000);
      else {
        expect(
          await db.query.userData.findFirst({ where: eq(userData.userId, staffId) }),
        ).toEqual(before);
        expect(await db.query.staffAudit.findMany()).toHaveLength(0);
      }
    },
  );

  const changeSource = async (db: DrizzleClient, change: "rename" | "delete") => {
    if (change === "delete") {
      await retireStoreUserId(db, sourceId);
      await unlinkStaffAuditUser(db, sourceId);
      await db.delete(userData).where(eq(userData.userId, sourceId));
    } else {
      await db
        .insert(storeUserIdAlias)
        .values({ oldUserId: sourceId, newUserId: "renamed-source" });
      await updateUserDataForUpdateUserId(db, {
        userId: sourceId,
        newUserId: "renamed-source",
      });
    }
  };

  it.each(["rename", "delete"] as const)(
    "rejects a %s completed between source reads and clone admission",
    async (change) => {
      const db = await getTestDatabase();
      const before = await db.query.userData.findFirst({
        where: eq(userData.userId, staffId),
      });
      const racing = new Proxy(db, {
        get(target, key, receiver) {
          if (key !== "transaction") return Reflect.get(target, key, receiver);
          return async (work: Parameters<DrizzleClient["transaction"]>[0]) => {
            await changeSource(db, change);
            return db.transaction(work);
          };
        },
      });
      expect(
        (
          await callerForDatabase(staffRouter, staffId, racing).cloneUserForDebug({
            userId: sourceId,
          })
        ).success,
      ).toBe(false);
      expect(
        await db.query.userData.findFirst({ where: eq(userData.userId, staffId) }),
      ).toEqual(before);
      expect(await db.query.staffAudit.findMany()).toHaveLength(0);
    },
  );

  it.each(["rename", "delete"] as const)(
    "rejects a source %s after preparation at the publication guard",
    async (change) => {
      const db = await getTestDatabase();
      await insertUserItems([
        { id: "source-copy", userId: sourceId, itemId: "ore", quantity: 3 },
      ]);
      const before = await db.query.userData.findFirst({
        where: eq(userData.userId, staffId),
      });
      const racing = new Proxy(db, {
        get(target, key, receiver) {
          if (key !== "transaction") return Reflect.get(target, key, receiver);
          return (work: Parameters<DrizzleClient["transaction"]>[0]) =>
            db.transaction((tx) =>
              work(
                beforeStatements(tx, staffAudit, [
                  () => undefined,
                  () => undefined,
                  () => changeSource(tx as DrizzleClient, change),
                ]) as DrizzleTransaction,
              ),
            );
        },
      });
      expect(
        (
          await callerForDatabase(staffRouter, staffId, racing).cloneUserForDebug({
            userId: sourceId,
          })
        ).success,
      ).toBe(false);
      expect(
        await db.query.userData.findFirst({ where: eq(userData.userId, staffId) }),
      ).toEqual(before);
      expect(
        await db.query.userItem.findMany({ where: eq(userItem.userId, staffId) }),
      ).toHaveLength(0);
      expect(await db.query.staffAudit.findMany()).toHaveLength(0);
    },
  );

  it.each(["rename", "delete"] as const)(
    "scrubs a published clone when source %s follows publication",
    async (change) => {
      const db = await getTestDatabase();
      expect(
        (
          await callerForDatabase(staffRouter, staffId, db).cloneUserForDebug({
            userId: sourceId,
          })
        ).success,
      ).toBe(true);
      expect((await db.query.staffAudit.findFirst())?.sourceId).toBe(sourceId);
      await changeSource(db, change);
      expect((await db.query.staffAudit.findFirst())?.sourceId).toBe(
        change === "delete" ? null : "renamed-source",
      );
    },
  );
  it("sees source retirement at publication even after a transaction read view was established", async () => {
    const db = await getTestDatabase();
    const id = (await prepareStaffAudit(db, {
      actorId: staffId,
      targetId: staffId,
      kind: "DEBUG_COPY",
      sourceId,
      changes: [],
    }))!;
    await db.transaction(async (tx) => {
      expect(await tx.select().from(storeUserIdAlias)).toHaveLength(0);
      await retireStoreUserId(db, sourceId);
      // A consistent read still sees the initial snapshot; the publication UPDATE must use live guards.
      expect(await tx.select().from(storeUserIdAlias)).toHaveLength(0);
      expect((await completeStaffAudit(tx, id, sourceId)).rowsAffected).toBe(0);
    });
    expect((await db.query.staffAudit.findFirst())?.appliedAt).toBeNull();
  });
});
