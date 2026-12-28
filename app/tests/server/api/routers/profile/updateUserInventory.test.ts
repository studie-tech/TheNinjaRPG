import { afterEach, beforeEach, expect, it, vi } from "bun:test";
import { eq } from "drizzle-orm";
import {
  actionLog,
  item,
  itemHistory,
  jutsu,
  userData,
  userItem,
  userJutsu,
  village,
} from "@/drizzle/schema";
import * as actualModerator from "@/libs/moderator";
import { itemRouter } from "@/server/api/routers/item";
import { profileRouter } from "@/server/api/routers/profile";
import { type UpdateUserInput, updateUserSchema } from "@/validators/user";
import { insertItems, insertJutsus, insertUsers } from "../../../../setup/factories";
import { stubRateLimitTransport } from "../../../../setup/rateLimit";
import { aroundStatements, failStatements } from "../../../../setup/statements";
import {
  callerFor,
  callerForDatabase,
  describeWithDatabase,
  getTestDatabase,
  resetTables,
} from "../../../../setup/testDatabase";

const STAFF = "inventory-editor";
const OWNER = "inventory-owner";
const ownedItem = { id: "owned-item", itemId: "inventory-item", quantity: 7 };
const editData = (patch: Partial<UpdateUserInput> = {}): UpdateUserInput => ({
  username: "InvOwner",
  bloodlineId: null,
  sageModeId: null,
  villageId: "inventory-village",
  role: "USER",
  rank: "GENIN",
  staffAccount: false,
  reason: "Remove staff benefits from this former staff account",
  ...patch,
});

const inventory = async () => {
  const database = await getTestDatabase();
  const [items, jutsus] = await Promise.all([
    database.select().from(userItem).where(eq(userItem.userId, OWNER)),
    database.select().from(userJutsu).where(eq(userJutsu.userId, OWNER)),
  ]);
  return { items, jutsus };
};

describeWithDatabase("profile updates preserve ownership lists", () => {
  beforeEach(async () => {
    // Keep public-profile rate limiting active without an external Redis call.
    stubRateLimitTransport();
    await resetTables(
      actionLog,
      itemHistory,
      userItem,
      userJutsu,
      item,
      jutsu,
      userData,
      village,
    );
    const database = await getTestDatabase();
    await database
      .insert(village)
      .values({ id: "inventory-village", name: "InventoryVillage", kageId: STAFF });
    await insertUsers([
      { userId: STAFF, username: "InvEditor", role: "CODING-ADMIN" },
      {
        userId: OWNER,
        username: "InvOwner",
        role: "USER",
        rank: "GENIN",
        villageId: "inventory-village",
        staffAccount: true,
      },
    ]);
    await insertItems([{ id: "inventory-item" }]);
    await insertJutsus([
      { id: "inventory-jutsu", name: "Inventory Jutsu", requiredRank: "GENIN" },
    ]);
    await database.insert(userItem).values({
      ...ownedItem,
      userId: OWNER,
      level: 12,
      equipped: "ITEM_1",
    });
    await database.insert(userJutsu).values({
      id: "owned-jutsu",
      userId: OWNER,
      jutsuId: "inventory-jutsu",
      level: 9,
      equipped: true,
    });
  });

  it.each(["HEAD_EVENT", "CODING-ADMIN"] as const)(
    "preserves ownership when %s submits a full profile form",
    async (role) => {
      const database = await getTestDatabase();
      await database.update(userData).set({ role }).where(eq(userData.userId, STAFF));
      const before = await inventory();
      const caller = await callerFor(profileRouter, STAFF);
      const profile = (await caller.getPublicUser({ userId: OWNER }))!;
      const result = await caller.updateUser({
        id: OWNER,
        data: updateUserSchema.parse({
          ...profile,
          reason: "Save the approved player profile",
          items: profile.items.map((entry) => entry.itemId),
          jutsus: profile.jutsus.map((entry) => entry.jutsuId),
        }),
      });
      expect(result.success).toBe(true);
      expect(await inventory()).toEqual(before);
      expect(profile.items.map((entry) => entry.itemId)).toEqual(["inventory-item"]);
      expect(profile.jutsus.map((entry) => entry.jutsuId)).toEqual(["inventory-jutsu"]);
      const owner = await database.query.userData.findFirst({
        where: eq(userData.userId, OWNER),
      });
      expect(owner?.activeTitleId).toBeNull();
    },
  );

  it.each(["USER", "EVENT", "CODER"] as const)(
    "hides another user's ownership lists from %s",
    async (role) => {
      const database = await getTestDatabase();
      await database.update(userData).set({ role }).where(eq(userData.userId, STAFF));
      const profile = await (await callerFor(profileRouter, STAFF)).getPublicUser({
        userId: OWNER,
      });
      expect(profile?.items).toEqual([]);
      expect(profile?.jutsus).toEqual([]);
    },
  );

  it("removes only the staff flag when both ownership lists are omitted", async () => {
    const before = await inventory();
    const result = await (await callerFor(profileRouter, STAFF)).updateUser({
      id: OWNER,
      data: editData(),
    });
    expect(result.success).toBe(true);
    expect(await inventory()).toEqual(before);
    const database = await getTestDatabase();
    const [owner] = await database
      .select()
      .from(userData)
      .where(eq(userData.userId, OWNER));
    expect(owner?.staffAccount).toBe(false);
    const logs = await database
      .select()
      .from(actionLog)
      .where(eq(actionLog.relatedId, OWNER));
    expect(logs).toHaveLength(1);
    expect(JSON.stringify(logs[0]?.changes)).not.toMatch(/items|jutsus/);
  });

  it.each([{ quantity: 8 }, { id: "replacement-stack" }])(
    "rejects a stale removal after a stack change %j",
    async (change) => {
      const db = await getTestDatabase();
      const caller = await callerFor(profileRouter, STAFF);
      const profile = await caller.getPublicUser({ userId: OWNER });
      await db.update(userItem).set(change).where(eq(userItem.id, ownedItem.id));
      const before = await inventory();
      const result = await caller.updateUser({
        id: OWNER,
        expectedItems: profile!.items,
        data: editData({ items: [] }),
      });
      expect(result.success).toBe(false);
      expect(result.message).toContain("inventory changed");
      expect(await inventory()).toEqual(before);
      expect(await db.query.actionLog.findMany()).toHaveLength(0);
      expect(
        await db.query.userData.findFirst({ where: eq(userData.userId, OWNER) }),
      ).toMatchObject({ staffAccount: true });
    },
  );

  it("declines an inventory change without the reviewed stacks", async () => {
    const before = await inventory();
    const result = await (await callerFor(profileRouter, STAFF)).updateUser({
      id: OWNER,
      data: editData({ items: [] }),
    });
    expect(result.success).toBe(false);
    expect(await inventory()).toEqual(before);
  });

  it("clears explicitly supplied items while preserving omitted jutsus", async () => {
    const before = await inventory();
    const result = await (await callerFor(profileRouter, STAFF)).updateUser({
      id: OWNER,
      expectedItems: [ownedItem],
      data: editData({ items: [] }),
    });
    expect(result.success).toBe(true);
    expect(await inventory()).toEqual({ items: [], jutsus: before.jutsus });
  });

  it("distinguishes a comma in an item ID from a pair of items", async () => {
    const db = await getTestDatabase();
    const jutsuReads = vi.spyOn(db.query.jutsu, "findMany");
    await insertItems([
      { id: "other", name: "Other" },
      { id: "inventory-item,other", name: "Combined" },
    ]);
    const other = { id: "other-row", userId: OWNER, itemId: "other", quantity: 1 };
    await db.insert(userItem).values(other);
    const result = await (await callerFor(profileRouter, STAFF)).updateUser({
      id: OWNER,
      expectedItems: [ownedItem, other],
      data: editData({ items: ["inventory-item,other"] }),
    });
    expect(result.success).toBe(true);
    expect((await inventory()).items.map((row) => row.itemId)).toEqual([
      "inventory-item,other",
    ]);
    expect(jutsuReads).not.toHaveBeenCalled();
  });

  it("clears the reviewed inventory without touching stacks missing from the catalog", async () => {
    const db = await getTestDatabase();
    const orphan = { id: "orphan", userId: OWNER, itemId: "missing", quantity: 3 };
    await db.insert(userItem).values(orphan);
    const caller = await callerFor(profileRouter, STAFF);
    const profile = await caller.getPublicUser({ userId: OWNER });
    expect(profile?.items).toMatchObject([ownedItem]);
    const result = await caller.updateUser({
      id: OWNER,
      expectedItems: profile!.items,
      data: editData({ items: [] }),
    });
    expect(result.success).toBe(true);
    expect((await inventory()).items).toMatchObject([orphan]);
  });

  it("skips a removal if the catalog entry disappears during moderation", async () => {
    const db = await getTestDatabase();
    const before = await inventory();
    vi.spyOn(actualModerator, "validateUserUpdateReason").mockImplementationOnce(
      async () => {
        await db.delete(item).where(eq(item.id, ownedItem.itemId));
        return { allowUpdate: true, comment: "" };
      },
    );
    const result = await (await callerFor(profileRouter, STAFF)).updateUser({
      id: OWNER,
      expectedItems: [ownedItem],
      data: editData({ items: [] }),
    });
    expect(result.skippedItemRemovals).toBe(1);
    expect(await inventory()).toEqual(before);
  });

  it("rejects a stale item edit before it can undo a removal and grant", async () => {
    const db = await getTestDatabase();
    await insertItems([
      { id: "removed", name: "Removed" },
      { id: "granted" },
      { id: "new-grant" },
    ]);
    await db.insert(userItem).values({
      id: "confirmed-grant",
      itemId: "granted",
      userId: OWNER,
      quantity: 1,
    });
    const before = await inventory();
    const caller = await callerFor(profileRouter, STAFF);
    const result = await caller.updateUser({
      id: OWNER,
      expectedItems: [ownedItem, { id: "removed-row", itemId: "removed", quantity: 1 }],
      data: editData({ items: ["inventory-item", "removed", "new-grant"] }),
    });
    expect(result.success).toBe(false);
    expect(result.message).toContain("inventory changed");
    expect(await inventory()).toEqual(before);
    expect(
      await db.query.userData.findFirst({ where: eq(userData.userId, OWNER) }),
    ).toMatchObject({ staffAccount: true });
    expect(await db.query.actionLog.findMany()).toHaveLength(0);

    const refreshedIds = ["granted", "inventory-item"];
    const retry = await caller.updateUser({
      id: OWNER,
      expectedItems: before.items,
      data: editData({ items: [...refreshedIds, "new-grant"] }),
    });
    expect(retry.success).toBe(true);
    expect((await inventory()).items.map((entry) => entry.itemId).sort()).toEqual([
      ...refreshedIds,
      "new-grant",
    ]);
  });

  it("records tracked grants and whole-stack removals with their staff editor", async () => {
    const db = await getTestDatabase();
    await db
      .update(item)
      .set({ trackHistory: true })
      .where(eq(item.id, "inventory-item"));
    await insertItems([{ id: "replacement", name: "Replacement", trackHistory: true }]);
    const data = editData({
      items: ["replacement"],
      reason: "Replace the incorrect event reward",
    });
    const result = await (await callerFor(profileRouter, STAFF)).updateUser({
      id: OWNER,
      expectedItems: [ownedItem],
      data,
    });
    expect(result.success).toBe(true);
    const owners = { userId: OWNER, otherUserId: STAFF, detail: data.reason };
    expect(
      await db.select().from(itemHistory).orderBy(itemHistory.itemId),
    ).toMatchObject([
      { ...owners, itemId: "inventory-item", kind: "DELETE", quantity: 7 },
      { ...owners, itemId: "replacement", kind: "STAFF_GRANT", quantity: 1 },
    ]);
  });

  it("edits an AI loadout through the public profile without player item history", async () => {
    const db = await getTestDatabase();
    await db.update(userData).set({ isAi: true }).where(eq(userData.userId, OWNER));
    await db
      .update(item)
      .set({ trackHistory: true })
      .where(eq(item.id, ownedItem.itemId));
    await insertItems([{ id: "replacement", name: "Replacement", trackHistory: true }]);
    const result = await (await callerFor(profileRouter, STAFF)).updateUser({
      id: OWNER,
      expectedItems: [ownedItem],
      data: editData({ items: ["replacement"], reason: "Replace the AI loadout" }),
    });
    expect(result.success).toBe(true);
    expect((await inventory()).items).toMatchObject([{ itemId: "replacement" }]);
    expect(await db.select().from(actionLog)).toMatchObject([
      { userId: STAFF, relatedId: OWNER },
    ]);
    expect(await db.select().from(itemHistory)).toEqual([]);
  });

  it.each([true, false])(
    "records tracked level changes only for players (isAi: %s)",
    async (isAi) => {
      const db = await getTestDatabase();
      await db.update(userData).set({ isAi }).where(eq(userData.userId, OWNER));
      await db
        .update(item)
        .set({ trackHistory: true })
        .where(eq(item.id, ownedItem.itemId));
      const result = await (await callerFor(itemRouter, STAFF)).adjustUserItem({
        userId: OWNER,
        userItemId: ownedItem.id,
        level: 13,
      });
      expect(result.success).toBe(true);
      expect((await inventory()).items).toMatchObject([
        { id: ownedItem.id, level: 13 },
      ]);
      expect(await db.select().from(actionLog)).toMatchObject([
        { userId: STAFF, relatedId: OWNER },
      ]);
      expect(await db.select().from(itemHistory)).toMatchObject(
        isAi
          ? []
          : [
              {
                userId: OWNER,
                otherUserId: STAFF,
                referenceId: ownedItem.id,
                kind: "ADJUST",
              },
            ],
      );
    },
  );

  it("bounds tracked deletes and audits later batches after one stack fails", async () => {
    const db = await getTestDatabase();
    await db
      .update(item)
      .set({ trackHistory: true })
      .where(eq(item.id, "inventory-item"));
    const copies = Array.from({ length: 24 }, (_, i) => ({
      id: `copy-${i}`,
      userId: OWNER,
      itemId: "inventory-item",
      quantity: 1,
    }));
    await db.insert(userItem).values(copies);
    let active = 0;
    let peak = 0;
    const client = aroundStatements(
      failStatements(db, userItem),
      userItem,
      async (run) => {
        active++;
        peak = Math.max(peak, active);
        try {
          return await run();
        } finally {
          active--;
        }
      },
    );
    const caller = callerForDatabase(profileRouter, STAFF, client);
    await expect(
      caller.updateUser({
        id: OWNER,
        expectedItems: [ownedItem, ...copies],
        data: editData({ items: [] }),
      }),
    ).rejects.toThrow("Statement failed on purpose");
    expect(peak).toBe(10);
    const { items } = await inventory();
    expect(items).toHaveLength(1);
    const history = await db.select().from(itemHistory);
    expect(history).toHaveLength(copies.length);
    expect(history.map((entry) => entry.referenceId)).not.toContain(items[0]?.id);
    const logs = await db.query.actionLog.findMany();
    expect(logs).toHaveLength(1);
    expect(logs[0]).toMatchObject({ userId: STAFF, relatedId: OWNER });
    expect(logs[0]?.changes).toContain(
      "Update failed. Confirmed removal of 24 of 25 reviewed stacks.",
    );
    expect(JSON.stringify(logs[0]?.changes)).toContain("staffAccount");
    expect(JSON.stringify(logs[0]?.changes)).not.toContain("Deleted:");
  });

  it.each([
    { failure: "profile", remove: true },
    { failure: "grant", remove: true },
    { failure: "grant", remove: false },
  ])(
    "audits confirmed inventory changes when the $failure write fails (remove=$remove)",
    async ({ failure, remove }) => {
      const db = await getTestDatabase();
      await insertItems([{ id: "replacement", name: "Replacement" }]);
      const client =
        failure === "grant"
          ? failStatements(db, userItem, 1, { operations: ["insert"] })
          : failStatements(db, userData, 1, { operations: ["update"] });
      const caller = callerForDatabase(profileRouter, STAFF, client);
      await expect(
        caller.updateUser({
          id: OWNER,
          expectedItems: [ownedItem],
          data: editData({
            items: remove ? ["replacement"] : [ownedItem.itemId, "replacement"],
          }),
        }),
      ).rejects.toThrow("Statement failed on purpose");
      const log = await db.query.actionLog.findFirst();
      expect(log?.changes).toContain(
        remove
          ? "Update failed. Confirmed removal of 1 of 1 reviewed stacks."
          : "Update failed.",
      );
      const { items } = await inventory();
      if (failure === "grant") {
        expect(items).toMatchObject(remove ? [] : [ownedItem]);
        expect(JSON.stringify(log?.changes)).toContain("staffAccount");
        expect(JSON.stringify(log?.changes)).not.toMatch(/replacement|granted/i);
      } else {
        expect(items.map((row) => row.itemId)).toEqual(["replacement"]);
        expect(log?.changes).toContain("Granted items: replacement");
        expect(JSON.stringify(log?.changes)).not.toContain("staffAccount");
      }
    },
  );

  it.each([true, false])(
    "reports a skipped removal when the reviewed stack grows (tracked: %s)",
    async (trackHistory) => {
      const db = await getTestDatabase();
      await db.update(item).set({ trackHistory }).where(eq(item.id, "inventory-item"));
      vi.spyOn(actualModerator, "validateUserUpdateReason").mockImplementationOnce(
        async () => {
          await db
            .update(userItem)
            .set({ quantity: 8 })
            .where(eq(userItem.id, "owned-item"));
          return { allowUpdate: true, comment: "" };
        },
      );
      const result = await (await callerFor(profileRouter, STAFF)).updateUser({
        id: OWNER,
        expectedItems: [ownedItem],
        data: editData({ items: [] }),
      });
      expect(result.success).toBe(true);
      expect((await inventory()).items).toMatchObject([
        { id: "owned-item", quantity: 8 },
      ]);
      expect(await db.select().from(itemHistory)).toEqual([]);
      expect(result.skippedItemRemovals).toBe(1);
      expect(result.message).toContain("Skipped the item removal");
      const [log] = await db
        .select()
        .from(actionLog)
        .where(eq(actionLog.relatedId, OWNER));
      expect(log?.changes).toContainEqual(
        expect.stringContaining("Skipped the item removal"),
      );
      expect(JSON.stringify(log?.changes)).toContain("staffAccount");
      expect(JSON.stringify(log?.changes)).not.toContain("Deleted:");
    },
  );

  it("records only the reviewed copies removed after an overlapping edit", async () => {
    const db = await getTestDatabase();
    await db
      .update(item)
      .set({ trackHistory: true })
      .where(eq(item.id, "inventory-item"));
    await db.insert(userItem).values({
      id: "already-removed",
      itemId: "inventory-item",
      userId: OWNER,
      quantity: 4,
    });
    vi.spyOn(actualModerator, "validateUserUpdateReason").mockImplementationOnce(
      async () => {
        await db.delete(userItem).where(eq(userItem.id, "already-removed"));
        await db.insert(userItem).values({
          id: "new-grant",
          itemId: "inventory-item",
          userId: OWNER,
          quantity: 9,
        });
        return { allowUpdate: true, comment: "" };
      },
    );
    const result = await (await callerFor(profileRouter, STAFF)).updateUser({
      id: OWNER,
      expectedItems: (await inventory()).items,
      data: editData({ items: [] }),
    });
    expect(result.success).toBe(true);
    expect(result.message).toContain("Skipped 1 of 2 item removals");
    expect((await inventory()).items).toMatchObject([{ id: "new-grant", quantity: 9 }]);
    expect(await db.select().from(itemHistory)).toMatchObject([
      { userId: OWNER, kind: "DELETE", itemId: "inventory-item", quantity: 7 },
    ]);
  });

  it("clears explicitly supplied jutsus while preserving omitted items", async () => {
    const before = await inventory();
    const itemReads = vi.spyOn((await getTestDatabase()).query.item, "findMany");
    const result = await (await callerFor(profileRouter, STAFF)).updateUser({
      id: OWNER,
      data: editData({ jutsus: [] }),
    });
    expect(result.success).toBe(true);
    expect(await inventory()).toEqual({ items: before.items, jutsus: [] });
    expect(itemReads).not.toHaveBeenCalled();
  });

  it("still clears both lists when both are explicitly empty", async () => {
    const result = await (await callerFor(profileRouter, STAFF)).updateUser({
      id: OWNER,
      expectedItems: [ownedItem],
      data: editData({ items: [], jutsus: [] }),
    });
    expect(result.success).toBe(true);
    expect(await inventory()).toEqual({ items: [], jutsus: [] });
  });
  it("appoints and removes an Elder without changing Elite Jonin progression", async () => {
    const db = await getTestDatabase();
    await db
      .update(userData)
      .set({ rank: "ELITE JONIN", level: 105 })
      .where(eq(userData.userId, OWNER));
    const caller = await callerFor(profileRouter, STAFF);
    for (const isElder of [true, false]) {
      const result = await caller.updateUser({
        id: OWNER,
        data: editData({ rank: "ELITE JONIN", isElder }),
      });
      expect(result.success).toBe(true);
      expect(
        await db.query.userData.findFirst({ where: eq(userData.userId, OWNER) }),
      ).toMatchObject({ rank: "ELITE JONIN", level: 105, isElder });
    }
    const logs = await db.query.actionLog.findMany();
    expect(logs.some((log) => JSON.stringify(log.changes).includes("isElder"))).toBe(
      true,
    );
  });

  it("rejects an ANBU join during reason moderation before any form changes", async () => {
    const db = await getTestDatabase();
    const before = await inventory();
    vi.spyOn(actualModerator, "validateUserUpdateReason").mockImplementation(
      async () => {
        await db
          .update(userData)
          .set({ anbuId: "new-squad" })
          .where(eq(userData.userId, OWNER));
        return { allowUpdate: true, comment: "" };
      },
    );
    const result = await (await callerFor(profileRouter, STAFF)).updateUser({
      id: OWNER,
      expectedItems: [ownedItem],
      data: editData({ isElder: true, username: "Renamed", items: [], jutsus: [] }),
    });
    expect(result.success).toBe(false);
    expect(result.message).toContain("eligibility changed");
    expect(await inventory()).toEqual(before);
    expect(
      await db.query.userData.findFirst({ where: eq(userData.userId, OWNER) }),
    ).toMatchObject({
      isElder: false,
      anbuId: "new-squad",
      username: "InvOwner",
      staffAccount: true,
    });
    expect(await db.query.actionLog.findMany()).toHaveLength(0);
  });

  it("rejects a village move if an Elder appointment commits during reason moderation", async () => {
    const db = await getTestDatabase();
    await db
      .insert(village)
      .values({ id: "destination", sector: 2, name: "Destination", kageId: "other" });
    vi.spyOn(actualModerator, "validateUserUpdateReason").mockImplementation(
      async () => {
        await db
          .update(userData)
          .set({ isElder: true })
          .where(eq(userData.userId, OWNER));
        return { allowUpdate: true, comment: "" };
      },
    );
    const result = await (await callerFor(profileRouter, STAFF)).updateUser({
      id: OWNER,
      expectedItems: [ownedItem],
      data: editData({ villageId: "destination", items: [] }),
    });
    expect(result.success).toBe(false);
    expect(
      await db.query.userData.findFirst({ where: eq(userData.userId, OWNER) }),
    ).toMatchObject({
      isElder: true,
      villageId: "inventory-village",
      staffAccount: true,
    });
    expect((await inventory()).items).toHaveLength(1);
    expect(await db.query.actionLog.findMany()).toHaveLength(0);
  });

  it.each([undefined, false])(
    "requires explicit Elder removal when changing village (isElder %s)",
    async (isElder) => {
      const db = await getTestDatabase();
      await db
        .insert(village)
        .values({ id: "destination", sector: 2, name: "Destination", kageId: "other" });
      await db
        .update(userData)
        .set({ isElder: true })
        .where(eq(userData.userId, OWNER));
      const result = await (await callerFor(profileRouter, STAFF)).updateUser({
        id: OWNER,
        data: editData({
          villageId: "destination",
          ...(isElder !== undefined ? { isElder } : {}),
        }),
      });
      expect(result.success).toBe(isElder === false);
      expect(
        await db.query.userData.findFirst({ where: eq(userData.userId, OWNER) }),
      ).toMatchObject({
        villageId: isElder === false ? "destination" : "inventory-village",
        isElder: isElder !== false,
      });
      const logs = await db.query.actionLog.findMany();
      expect(logs).toHaveLength(isElder === false ? 1 : 0);
      if (isElder === false)
        expect(JSON.stringify(logs[0]?.changes)).toContain("isElder");
    },
  );

  it("rejects an unauthorized Elder appointment before writing", async () => {
    const db = await getTestDatabase();
    await db.update(userData).set({ role: "USER" }).where(eq(userData.userId, STAFF));
    const result = await (await callerFor(profileRouter, STAFF)).updateUser({
      id: OWNER,
      data: editData({ isElder: true }),
    });
    expect(result).toMatchObject({
      success: false,
      message: "Not allowed to change Elder position",
    });
    expect(
      (await db.query.userData.findFirst({ where: eq(userData.userId, OWNER) }))
        ?.isElder,
    ).toBe(false);
  });
});

// Keep staff reason moderation deterministic and restore it for later suites.
beforeEach(() => {
  vi.spyOn(actualModerator, "validateUserUpdateReason").mockResolvedValue({
    allowUpdate: true,
    comment: "",
  });
});
afterEach(() => vi.restoreAllMocks());
