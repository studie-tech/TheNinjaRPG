import { afterEach, beforeEach, expect, it, vi } from "bun:test";
import { eq } from "drizzle-orm";
import { VILLAGE_SYNDICATE_ID } from "@/drizzle/constants";
import {
  actionLog,
  item,
  jutsu,
  sageMode,
  staffAudit,
  storeUserIdAlias,
  userData,
  userItem,
  userJutsu,
  village,
} from "@/drizzle/schema";
import * as actualModerator from "@/libs/moderator";
import { updateUserDataForInstantJoinAndLead } from "@/queries/clan";
import { clearKageCandidateElderPosition } from "@/queries/kage";
import * as profileQueries from "@/queries/profile";
import { completeStaffAudit } from "@/queries/staffAudit";
import { updateUserDataForLeaveVillage } from "@/queries/village";
import { applyUserContentChanges, profileRouter } from "@/server/api/routers/profile";
import { staffAuditRouter } from "@/server/api/routers/staffAudit";
import { prepareStaffAudit } from "@/server/utils/staffAudit";
import { type UpdateUserInput, updateUserSchema } from "@/validators/user";
import { insertItems, insertJutsus, insertUsers } from "../../../../setup/factories";
import { stubRateLimitTransport } from "../../../../setup/rateLimit";
import {
  oneStatementPerTransaction,
  overrideQuery,
} from "../../../../setup/statements";
import {
  callerFor,
  callerForDatabase,
  describeWithDatabase,
  getTestDatabase,
  resetTables,
} from "../../../../setup/testDatabase";

const STAFF = "inventory-editor";
const OWNER = "inventory-owner";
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

const privateHistory = async () => {
  const db = await getTestDatabase();
  await db
    .update(userData)
    .set({ staffAccount: false, staffAuditTracked: false })
    .where(eq(userData.userId, OWNER));
  await insertUsers([{ userId: "inventory-peer" }]);
  const id = await prepareStaffAudit(db, {
    actorId: "inventory-peer",
    targetId: OWNER,
    kind: "BANK_TRANSFER",
    changes: [{ field: "bank", effect: "delta", before: null, after: 1 }],
  });
  if (!id) throw new Error("Missing transfer receipt");
  await completeStaffAudit(db, id);
  const receipt = await db.query.staffAudit.findFirst({
    where: eq(staffAudit.id, id),
  });
  expect(receipt?.isPublic).toBe(false);
  expect(receipt?.appliedAt).not.toBeNull();
  return receipt!;
};

describeWithDatabase("profile updates preserve ownership lists", () => {
  beforeEach(async () => {
    // Keep public-profile rate limiting active without an external Redis call.
    stubRateLimitTransport();
    await resetTables(
      staffAudit,
      storeUserIdAlias,
      sageMode,
      actionLog,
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
      id: "owned-item",
      userId: OWNER,
      itemId: "inventory-item",
      quantity: 7,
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

  it.each(["grant", "remove"] as const)(
    "keeps hidden item and jutsu definitions private in %s receipts",
    async (operation) => {
      const db = await getTestDatabase();
      await insertItems([
        { id: "private-item", name: "Unreleased Blade", hidden: true },
      ]);
      await insertJutsus([
        { id: "private-jutsu", name: "Unreleased Technique", hidden: true },
      ]);
      if (operation === "remove") {
        await db.insert(userItem).values({
          id: "private-copy",
          userId: OWNER,
          itemId: "private-item",
          quantity: 3,
        });
        await db.insert(userJutsu).values({
          id: "technique-copy",
          userId: OWNER,
          jutsuId: "private-jutsu",
          level: 8,
        });
      }
      const result = await callerForDatabase(profileRouter, STAFF, db).updateUser({
        id: OWNER,
        data: editData({
          items: ["inventory-item", ...(operation === "grant" ? ["private-item"] : [])],
          jutsus: [
            "inventory-jutsu",
            ...(operation === "grant" ? ["private-jutsu"] : []),
          ],
        }),
      });
      expect(result.success).toBe(true);
      const response = await staffAuditRouter
        .createCaller({ drizzle: db, userId: "", userIp: "127.0.0.1" } as never)
        .getEvents({
          kind: "PROFILE_EDIT",
        });
      expect(response.data).toHaveLength(1);
      const assets = response.data[0]!.assets;
      expect(assets).toHaveLength(2);
      for (const asset of assets) {
        expect(asset.definitionId).toMatch(/^[a-f0-9]{64}$/);
        expect(asset.name).toBeUndefined();
        expect(asset.operation).toBe(operation);
        expect(asset.instanceId).toBeString();
      }
      expect(JSON.stringify(response.data)).not.toMatch(
        /private-item|private-jutsu|Unreleased/,
      );
      const owned = await inventory();
      expect(owned.items.filter((row) => row.itemId === "private-item")).toHaveLength(
        operation === "grant" ? 1 : 0,
      );
      expect(
        owned.jutsus.filter((row) => row.jutsuId === "private-jutsu"),
      ).toHaveLength(operation === "grant" ? 1 : 0);
      expect(owned.items.find((row) => row.id === "owned-item")?.quantity).toBe(7);
      expect(owned.jutsus.find((row) => row.id === "owned-jutsu")?.level).toBe(9);
    },
  );

  it("sequences audited item and jutsu grants on the transaction session", async () => {
    const db = await getTestDatabase();
    const serial = oneStatementPerTransaction(db);
    const assets = await serial.client.transaction((tx) =>
      applyUserContentChanges({
        client: tx,
        userId: STAFF,
        deletedJutsuIds: [],
        deletedItemIds: [],
        insertedJutsuIds: ["inventory-jutsu"],
        insertedItemIds: ["inventory-item"],
        auditSnapshot: { items: [], jutsus: [] },
      }),
    );
    expect(serial.overlaps).toEqual([]);
    expect(assets).toHaveLength(2);
    expect(
      await db.query.userItem.findMany({ where: eq(userItem.userId, STAFF) }),
    ).toHaveLength(1);
    expect(
      await db.query.userJutsu.findMany({ where: eq(userJutsu.userId, STAFF) }),
    ).toHaveLength(1);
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

  it("clears explicitly supplied items while preserving omitted jutsus", async () => {
    const before = await inventory();
    const result = await (await callerFor(profileRouter, STAFF)).updateUser({
      id: OWNER,
      data: editData({ items: [] }),
    });
    expect(result.success).toBe(true);
    expect(await inventory()).toEqual({ items: [], jutsus: before.jutsus });
  });

  it("clears explicitly supplied jutsus while preserving omitted items", async () => {
    const before = await inventory();
    const result = await (await callerFor(profileRouter, STAFF)).updateUser({
      id: OWNER,
      data: editData({ jutsus: [] }),
    });
    expect(result.success).toBe(true);
    expect(await inventory()).toEqual({ items: before.items, jutsus: [] });
  });

  it("still clears both lists when both are explicitly empty", async () => {
    const result = await (await callerFor(profileRouter, STAFF)).updateUser({
      id: OWNER,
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
  it.each([
    [null, null, null, null],
    ["hidden", "hidden", null, null],
    ["visible", "visible", "visible", "visible"],
    [null, "hidden", null, null],
    ["hidden", null, null, null],
    ["hidden", "hidden2", null, null],
    [null, "visible", null, "visible"],
    ["visible", null, "visible", null],
    ["hidden", "visible", null, "visible"],
    ["visible", "hidden", "visible", null],
    ["visible", "visible2", "visible", "visible2"],
  ])(
    "redacts the public Sage Mode diff for %s to %s",
    async (before, after, publicBefore, publicAfter) => {
      const db = await getTestDatabase();
      await db.insert(sageMode).values(
        ["hidden", "hidden2", "visible", "visible2"].map((id) => ({
          id,
          name: id,
          image: "image",
          description: "mode",
          hidden: id.startsWith("hidden"),
        })),
      );
      await db
        .update(userData)
        .set({ sageModeId: before })
        .where(eq(userData.userId, OWNER));
      const result = await (await callerFor(profileRouter, STAFF)).updateUser({
        id: OWNER,
        data: editData({ sageModeId: after }),
      });
      expect(result.success).toBe(true);
      const ledger = await (await callerFor(staffAuditRouter, "anonymous")).getEvents({
        limit: 20,
      });
      const changes = ledger.data[0]?.changes.filter(
        (change) => change.field === "sageModeId",
      );
      expect(changes).toEqual(
        publicBefore === publicAfter
          ? []
          : [{ field: "sageModeId", before: publicBefore, after: publicAfter }],
      );
      expect(JSON.stringify(ledger)).not.toContain('"hidden');
    },
  );

  it.each([false, true])(
    "rejects succession during Elder removal with inventory changes %s",
    async (withInventory) => {
      const db = await getTestDatabase();
      const before = await inventory();
      await db
        .update(userData)
        .set({ isElder: true })
        .where(eq(userData.userId, OWNER));
      vi.spyOn(actualModerator, "validateUserUpdateReason").mockImplementation(
        async () => {
          await clearKageCandidateElderPosition(db, { userId: OWNER });
          return { allowUpdate: true, comment: "" };
        },
      );
      const result = await (await callerFor(profileRouter, STAFF)).updateUser({
        id: OWNER,
        data: editData({
          isElder: false,
          rankedLp: 15,
          ...(withInventory ? { items: [] } : {}),
        }),
      });
      expect(result.success).toBe(false);
      expect(await inventory()).toEqual(before);
      expect(
        await db.query.userData.findFirst({ where: eq(userData.userId, OWNER) }),
      ).toMatchObject({ rankedLp: 0, staffAccount: true, isElder: false });
      expect(
        (await db.query.staffAudit.findMany()).filter((row) => row.appliedAt),
      ).toHaveLength(0);
    },
  );

  it.each([false, true])(
    "rejects a stale source village with inventory changes %s",
    async (withInventory) => {
      const db = await getTestDatabase();
      const before = await inventory();
      await db
        .insert(village)
        .values({ id: "destination", name: "Destination", sector: 2, kageId: STAFF });
      vi.spyOn(actualModerator, "validateUserUpdateReason").mockImplementation(
        async () => {
          await updateUserDataForLeaveVillage(
            db,
            { villagePrestige: 0, rank: "GENIN" },
            { userId: OWNER },
          );
          return { allowUpdate: true, comment: "" };
        },
      );
      const result = await (await callerFor(profileRouter, STAFF)).updateUser({
        id: OWNER,
        data: editData({
          villageId: "destination",
          ...(withInventory ? { items: [] } : {}),
        }),
      });
      expect(result.success).toBe(false);
      expect(await inventory()).toEqual(before);
      expect(
        await db.query.userData.findFirst({ where: eq(userData.userId, OWNER) }),
      ).toMatchObject({ villageId: VILLAGE_SYNDICATE_ID, staffAccount: true });
      expect(
        (await db.query.staffAudit.findMany()).filter((row) => row.appliedAt),
      ).toHaveLength(0);
    },
  );

  it.each([false, true])(
    "guards a null source village against a concurrent departure %s",
    async (departed) => {
      const db = await getTestDatabase();
      await db
        .update(userData)
        .set({ villageId: null })
        .where(eq(userData.userId, OWNER));
      await db
        .insert(village)
        .values({ id: "destination", name: "Destination", sector: 2, kageId: STAFF });
      if (departed)
        vi.spyOn(actualModerator, "validateUserUpdateReason").mockImplementation(
          async () => {
            await updateUserDataForLeaveVillage(
              db,
              { villagePrestige: 0, rank: "GENIN" },
              { userId: OWNER },
            );
            return { allowUpdate: true, comment: "" };
          },
        );
      const result = await (await callerFor(profileRouter, STAFF)).updateUser({
        id: OWNER,
        data: editData({ villageId: "destination" }),
      });
      expect(result.success).toBe(!departed);
      expect(
        (await db.query.userData.findFirst({ where: eq(userData.userId, OWNER) }))
          ?.villageId,
      ).toBe(departed ? VILLAGE_SYNDICATE_ID : "destination");
      if (!departed)
        expect((await db.query.staffAudit.findFirst())?.changes).toContainEqual({
          field: "villageId",
          before: null,
          after: "destination",
        });
    },
  );

  it("omits a village assignment when null resolves to the current Syndicate", async () => {
    const db = await getTestDatabase();
    await db.insert(village).values({
      id: VILLAGE_SYNDICATE_ID,
      name: "Syndicate",
      type: "OUTLAW",
      kageId: STAFF,
      sector: 2,
    });
    await db
      .update(userData)
      .set({ villageId: VILLAGE_SYNDICATE_ID, isOutlaw: true })
      .where(eq(userData.userId, OWNER));
    expect(
      (
        await (
          await callerFor(profileRouter, STAFF)
        ).updateUser({ id: OWNER, data: editData({ villageId: null }) })
      ).success,
    ).toBe(true);
    expect(
      (await db.query.userData.findFirst({ where: eq(userData.userId, OWNER) }))
        ?.villageId,
    ).toBe(VILLAGE_SYNDICATE_ID);
    expect(
      (await db.query.staffAudit.findFirst())?.changes.some(
        (change) => change.field === "villageId",
      ),
    ).toBe(false);
  });

  it("rejects an oversized copy plan before loading definition snapshots", async () => {
    const lookup = vi.spyOn(profileQueries, "listItemForComputeUserContentChanges");
    const before = await inventory();
    const result = await (await callerFor(profileRouter, STAFF)).updateUser({
      id: OWNER,
      data: editData({ items: Array(20000).fill("new-item") }),
    });
    expect(result.success).toBe(false);
    expect(result.message).toContain("2000");
    expect(lookup).not.toHaveBeenCalled();
    expect(await inventory()).toEqual(before);
  });
  it.each([false, true])(
    "clears a missing Sage Mode without exposing its ID (definition reappears: %s)",
    async (reappears) => {
      const db = await getTestDatabase();
      await db
        .update(userData)
        .set({ sageModeId: "removed-secret-mode" })
        .where(eq(userData.userId, OWNER));
      vi.spyOn(actualModerator, "validateUserUpdateReason").mockImplementation(
        async () => {
          if (reappears)
            await db.insert(sageMode).values({
              id: "removed-secret-mode",
              name: "Recreated mode",
              image: "image",
              description: "mode",
              hidden: false,
            });
          return { allowUpdate: true, comment: "" };
        },
      );
      const result = await (await callerFor(profileRouter, STAFF)).updateUser({
        id: OWNER,
        data: editData({ sageModeId: null, rankedLp: 15 }),
      });
      expect(result.success).toBe(!reappears);
      expect(
        (await db.query.userData.findFirst({ where: eq(userData.userId, OWNER) }))
          ?.sageModeId,
      ).toBe(reappears ? "removed-secret-mode" : null);
      const publicRows = (await db.query.staffAudit.findMany()).filter(
        (row) => row.appliedAt !== null,
      );
      expect(JSON.stringify(publicRows.map((row) => row.changes))).not.toContain(
        "removed-secret-mode",
      );
    },
  );

  it("omits an unchanged Sage Mode even if parallel definition reads see different visibility", async () => {
    const db = await getTestDatabase();
    await db.insert(sageMode).values({
      id: "mode",
      name: "Mode",
      image: "image",
      description: "mode",
      hidden: false,
    });
    await db
      .update(userData)
      .set({ sageModeId: "mode" })
      .where(eq(userData.userId, OWNER));
    let targetLoaded!: () => void;
    const ready = new Promise<void>((resolve) => {
      targetLoaded = resolve;
    });
    const withTargetRead = overrideQuery(db, "userData", {
      findFirst: async (read, ...args) => {
        const target = await read(...args);
        if (target?.userId === OWNER) targetLoaded();
        return target;
      },
    });
    const racing = overrideQuery(withTargetRead, "sageMode", {
      findFirst: async (read, ...args) => {
        await ready;
        await db.update(sageMode).set({ hidden: true }).where(eq(sageMode.id, "mode"));
        return read(...args);
      },
    });
    const result = await callerForDatabase(profileRouter, STAFF, racing).updateUser({
      id: OWNER,
      data: editData({ sageModeId: "mode", rankedLp: 15 }),
    });
    expect(result.success).toBe(true);
    expect(
      (await db.query.staffAudit.findFirst())?.changes.some(
        (change) => change.field === "sageModeId",
      ),
    ).toBe(false);
  });
  it.each([false, true])(
    "rejects changed Sage Mode visibility at commit with inventory changes %s",
    async (withInventory) => {
      const db = await getTestDatabase();
      await db.insert(sageMode).values({
        id: "mode",
        name: "Mode",
        image: "image",
        description: "mode",
        hidden: false,
      });
      vi.spyOn(actualModerator, "validateUserUpdateReason").mockImplementation(
        async () => {
          await db
            .update(sageMode)
            .set({ hidden: true })
            .where(eq(sageMode.id, "mode"));
          return { allowUpdate: true, comment: "" };
        },
      );
      const before = await inventory();
      const result = await (await callerFor(profileRouter, STAFF)).updateUser({
        id: OWNER,
        data: editData({ sageModeId: "mode", ...(withInventory ? { items: [] } : {}) }),
      });
      expect(result.success).toBe(false);
      expect(
        (await db.query.userData.findFirst({ where: eq(userData.userId, OWNER) }))
          ?.sageModeId,
      ).toBeNull();
      expect(
        (await (await callerFor(staffAuditRouter, "anonymous")).getEvents({})).data,
      ).toHaveLength(0);
      expect(await inventory()).toEqual(before);
    },
  );
  it("rejects a village move after the target joins a clan during moderation", async () => {
    const db = await getTestDatabase();
    await db
      .insert(village)
      .values({ id: "new-village", name: "New village", sector: 2, kageId: STAFF });
    await db
      .update(userData)
      .set({ role: "CODING-ADMIN" })
      .where(eq(userData.userId, OWNER));
    vi.spyOn(actualModerator, "validateUserUpdateReason").mockImplementation(
      async () => {
        await updateUserDataForInstantJoinAndLead(
          db,
          { id: "joined-clan", village: { id: "inventory-village" } },
          { userId: OWNER },
        );
        return { allowUpdate: true, comment: "" };
      },
    );
    const result = await (await callerFor(profileRouter, STAFF)).updateUser({
      id: OWNER,
      data: editData({ villageId: "new-village", role: "CODING-ADMIN" }),
    });
    expect(result.success).toBe(false);
    expect(
      (await db.query.userData.findFirst({ where: eq(userData.userId, OWNER) }))
        ?.villageId,
    ).toBe("inventory-village");
  });
  it.each([2000, 2001])(
    "bounds the assembled asset set at %s mixed grants and removals",
    async (count) => {
      const db = await getTestDatabase();
      const before = await inventory();
      await insertItems([{ id: "new-item", name: "New item" }]);
      await insertJutsus([
        { id: "new-jutsu", name: "New Jutsu", requiredRank: "GENIN" },
      ]);
      const result = await (await callerFor(profileRouter, STAFF)).updateUser({
        id: OWNER,
        data: editData({
          items: Array(count - 2).fill("new-item"),
          jutsus: ["inventory-jutsu", "new-jutsu"],
        }),
      });
      expect(result.success).toBe(count === 2000);
      if (count === 2000) {
        expect((await db.query.staffAudit.findFirst())?.assets).toHaveLength(2000);
        expect((await inventory()).items).toHaveLength(1998);
      } else {
        expect(result.message).toContain("2000");
        expect(await inventory()).toEqual(before);
        expect(await db.query.staffAudit.findMany()).toHaveLength(0);
        expect(
          (await db.query.userData.findFirst({ where: eq(userData.userId, OWNER) }))
            ?.staffAccount,
        ).toBe(true);
      }
    },
  );

  it("canonicalizes repeated jutsu requests into one owned copy and receipt asset", async () => {
    const db = await getTestDatabase();
    await insertJutsus([{ id: "new-jutsu", name: "New Jutsu", requiredRank: "GENIN" }]);
    const result = await (await callerFor(profileRouter, STAFF)).updateUser({
      id: OWNER,
      data: editData({
        jutsus: ["inventory-jutsu", "new-jutsu", "new-jutsu"],
        rankedLp: 15,
      }),
    });
    expect(result.success).toBe(true);
    const copies = (await inventory()).jutsus.filter(
      (row) => row.jutsuId === "new-jutsu",
    );
    expect(copies).toHaveLength(1);
    expect((await db.query.staffAudit.findFirst())?.assets).toMatchObject([
      { definitionId: "new-jutsu", instanceId: copies[0]?.id, quantity: 1 },
    ]);
    expect(
      (await db.query.userData.findFirst({ where: eq(userData.userId, OWNER) }))
        ?.rankedLp,
    ).toBe(15);
  });

  it.each([false, true])(
    "publishes private history with an inventory privilege grant (staff account: %s)",
    async (staffAccount) => {
      const db = await getTestDatabase();
      const history = await privateHistory();
      await insertItems([{ id: "new-item", name: "New item" }]);
      const result = await (await callerFor(profileRouter, STAFF)).updateUser({
        id: OWNER,
        data: editData({
          role: staffAccount ? "USER" : "CODER",
          staffAccount,
          items: ["inventory-item", "new-item"],
        }),
      });
      expect(result.success).toBe(true);
      expect(
        await db.query.userData.findFirst({ where: eq(userData.userId, OWNER) }),
      ).toMatchObject({
        role: staffAccount ? "USER" : "CODER",
        staffAccount,
        staffAuditTracked: true,
      });
      expect(
        (await inventory()).items.filter((row) => row.itemId === "new-item"),
      ).toHaveLength(1);
      const ledger = await (await callerFor(staffAuditRouter, "anonymous")).getEvents({
        limit: 20,
      });
      expect(ledger.data.filter((row) => row.id === history.id)).toHaveLength(1);
      const profiles = ledger.data.filter((row) => row.kind === "PROFILE_EDIT");
      expect(profiles).toHaveLength(1);
      expect(profiles[0]?.assets).toMatchObject([
        { definitionId: "new-item", operation: "grant", quantity: 1 },
      ]);
      expect(await db.query.staffAudit.findMany()).toHaveLength(2);
    },
  );

  it.each([false, true])(
    "rolls back a privilege grant and history when inventory loses a concurrent grant (staff account: %s)",
    async (staffAccount) => {
      const db = await getTestDatabase();
      const history = await privateHistory();
      const before = await inventory();
      await insertItems([{ id: "new-item", name: "New item" }]);
      await insertJutsus([
        { id: "new-jutsu", name: "New Jutsu", requiredRank: "GENIN" },
      ]);
      vi.spyOn(actualModerator, "validateUserUpdateReason").mockImplementation(
        async () => {
          await db
            .insert(userJutsu)
            .values({ id: "concurrent-copy", userId: OWNER, jutsuId: "new-jutsu" });
          return { allowUpdate: true, comment: "" };
        },
      );
      const result = await (await callerFor(profileRouter, STAFF)).updateUser({
        id: OWNER,
        data: editData({
          role: staffAccount ? "USER" : "CODER",
          staffAccount,
          items: ["inventory-item", "new-item"],
          jutsus: ["inventory-jutsu", "new-jutsu"],
          rankedLp: 15,
        }),
      });
      expect(result.success).toBe(false);
      expect(
        await db.query.userData.findFirst({ where: eq(userData.userId, OWNER) }),
      ).toMatchObject({
        role: "USER",
        staffAccount: false,
        staffAuditTracked: false,
        rankedLp: 0,
      });
      expect(await db.query.staffAudit.findMany()).toEqual([history]);
      expect((await inventory()).items).toEqual(before.items);
      expect(
        (await inventory()).jutsus.find((row) => row.jutsuId === "new-jutsu")?.id,
      ).toBe("concurrent-copy");
    },
  );
});

// Keep staff reason moderation deterministic and restore it for later suites.
beforeEach(() => {
  vi.spyOn(actualModerator, "validateUserUpdateReason").mockResolvedValue({
    allowUpdate: true,
    comment: "",
  });
});
afterEach(() => vi.restoreAllMocks());
