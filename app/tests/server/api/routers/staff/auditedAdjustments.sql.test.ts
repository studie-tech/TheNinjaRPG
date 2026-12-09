import { afterEach, beforeEach, expect, it, vi } from "bun:test";
import { eq } from "drizzle-orm";
import { StaffApprovalGroups } from "@/drizzle/constants";
import {
  actionLog,
  badge,
  bloodlineReskin,
  item,
  jutsu,
  jutsuReskin,
  staffApplication,
  staffApplicationApproval,
  staffAudit,
  storeUserIdAlias,
  userBadge,
  userData,
  userItem,
  userJutsu,
} from "@/drizzle/schema";
import { adjustItemWithAudit } from "@/queries/staffAuditWrites";
import { applicationsRouter } from "@/server/api/routers/applications";
import { jutsuRouter } from "@/server/api/routers/jutsu";
import { staffRouter } from "@/server/api/routers/staff";
import { prepareStaffAudit } from "@/server/utils/staffAudit";
import {
  insertItems,
  insertJutsus,
  insertUserItems,
  insertUsers,
} from "../../../../setup/factories";
import { stubRateLimitTransport } from "../../../../setup/rateLimit";
import { beforeStatements } from "../../../../setup/statements";
import {
  callerForDatabase,
  describeWithDatabase,
  getTestDatabase,
  resetTables,
} from "../../../../setup/testDatabase";

describeWithDatabase("staff adjustments publish only committed facts", () => {
  beforeEach(async () => {
    stubRateLimitTransport();
    await resetTables(
      jutsu,
      bloodlineReskin,
      userJutsu,
      jutsuReskin,
      badge,
      userBadge,
      staffAudit,
      storeUserIdAlias,
      actionLog,
      userData,
      item,
      userItem,
      staffApplication,
      staffApplicationApproval,
    );
    await insertUsers([
      { userId: "staff", username: "Staff", role: "OWNER" },
      { userId: "player", username: "Player", role: "USER" },
    ]);
    await (await getTestDatabase())
      .insert(badge)
      .values({ id: "badge", name: "Badge", image: "image", description: "Award" });
  });
  afterEach(() => vi.restoreAllMocks());

  it.each(["", "   "])(
    "rejects an empty badge recipient %j before any write",
    async (userId) => {
      const db = await getTestDatabase();
      await expect(
        callerForDatabase(staffRouter, "staff", db).insertUserBadge({
          userId,
          badgeId: "badge",
        }),
      ).rejects.toThrow();
      expect(await db.query.userBadge.findMany()).toHaveLength(0);
      expect(await db.query.staffAudit.findMany()).toHaveLength(0);
      expect(await db.query.actionLog.findMany()).toHaveLength(0);
    },
  );

  it("rejects a missing badge recipient and grants to an existing recipient", async () => {
    const db = await getTestDatabase();
    const caller = callerForDatabase(staffRouter, "staff", db);
    expect(
      (await caller.insertUserBadge({ userId: "missing", badgeId: "badge" })).success,
    ).toBe(false);
    expect(await db.query.userBadge.findMany()).toHaveLength(0);
    expect(await db.query.staffAudit.findMany()).toHaveLength(0);
    expect(
      (await caller.insertUserBadge({ userId: "player", badgeId: "badge" })).success,
    ).toBe(true);
    expect(await db.query.userBadge.findMany()).toHaveLength(1);
  });

  it.each([1, 2])(
    "removes %s badge assignments and records the actual quantity",
    async (count) => {
      const db = await getTestDatabase();
      const caller = callerForDatabase(staffRouter, "staff", db);
      for (let i = 0; i < count; i++)
        expect(
          (await caller.insertUserBadge({ userId: "player", badgeId: "badge" }))
            .success,
        ).toBe(true);
      expect(
        (await caller.removeUserBadge({ userId: "player", badgeId: "badge" })).success,
      ).toBe(true);
      expect(await db.query.userBadge.findMany()).toHaveLength(0);
      const removal = (await db.query.staffAudit.findMany()).find(
        (row) => row.assets[0]?.operation === "remove",
      );
      expect(removal?.assets[0]?.quantity).toBe(-count);
      expect(removal?.appliedAt).toBeInstanceOf(Date);
    },
  );

  it("does not publish a removal when a concurrent delete leaves no badge", async () => {
    const db = await getTestDatabase();
    await db.insert(userBadge).values({ userId: "player", badgeId: "badge" });
    const racing = new Proxy(db, {
      get(target, key, receiver) {
        if (key !== "transaction") return Reflect.get(target, key, receiver);
        return async (work: Parameters<typeof db.transaction>[0]) => {
          await db.delete(userBadge);
          return db.transaction(work);
        };
      },
    });
    expect(
      (
        await callerForDatabase(staffRouter, "staff", racing).removeUserBadge({
          userId: "player",
          badgeId: "badge",
        })
      ).success,
    ).toBe(false);
    expect(await db.query.staffAudit.findMany()).toHaveLength(0);
  });

  it.each([false, true])(
    "guards the owned item definition when evolution races: %s",
    async (evolved) => {
      const db = await getTestDatabase();
      await insertItems([
        { id: "parent", name: "Parent" },
        { id: "child", name: "Child", parentItemId: "parent" },
      ]);
      await insertUserItems([
        { id: "copy", userId: "player", itemId: "parent", level: 25, experience: 0 },
      ]);
      const owned = (await db.query.userItem.findFirst())!;
      const id = (await prepareStaffAudit(db, {
        actorId: "staff",
        targetId: "player",
        kind: "ITEM_ADJUSTMENT",
        changes: [{ field: "level", before: 25, after: 30 }],
        assets: [
          {
            type: "item",
            operation: "adjust",
            definitionId: "parent",
            instanceId: "copy",
            quantity: 1,
          },
        ],
      }))!;
      if (evolved)
        await db
          .update(userItem)
          .set({ itemId: "child" })
          .where(eq(userItem.id, "copy"));
      const result = await adjustItemWithAudit(
        db,
        id,
        { userItemId: "copy", userId: "player", level: 30 },
        owned,
      );
      expect(result.rowsAffected > 0).toBe(!evolved);
      expect((await db.query.userItem.findFirst())?.level).toBe(evolved ? 25 : 30);
      expect(!!(await db.query.staffAudit.findFirst())?.appliedAt).toBe(!evolved);
    },
  );

  it.each(["admission", "promotion"])(
    "reports a saved vote when %s fails after the final approval",
    async (phase) => {
      const db = await getTestDatabase();
      await db.insert(staffApplication).values({
        id: "application",
        applicantUserId: "player",
        targetRole: "CONTENT",
        conversationId: "conversation",
      });
      await db.insert(staffApplicationApproval).values(
        StaffApprovalGroups.filter((group) => group !== "CODING-ADMIN").map(
          (group, i) => ({
            id: `approval-${i}`,
            applicationId: "application",
            approverUserId: `approver-${i}`,
            group,
            state: "APPROVED" as const,
          }),
        ),
      );
      const racing = beforeStatements(
        db,
        staffAudit,
        phase === "admission"
          ? [
              () =>
                db
                  .update(userData)
                  .set({ isBanned: true })
                  .where(eq(userData.userId, "staff")),
            ]
          : [
              () => undefined,
              () =>
                db
                  .update(userData)
                  .set({ role: "MODERATOR" })
                  .where(eq(userData.userId, "player")),
            ],
        { operations: ["execute"] },
      );
      const result = await callerForDatabase(
        applicationsRouter,
        "staff",
        racing,
      ).approve({ id: "application" });
      expect(result).toMatchObject({ success: false, approvalRecorded: true });
      expect(result.message).toContain(
        "Approval recorded, but promotion was not completed",
      );
      expect(await db.query.staffApplicationApproval.findMany()).toHaveLength(
        StaffApprovalGroups.length,
      );
      expect((await db.query.staffApplication.findFirst())?.state).toBe("PENDING");
      expect(
        (await db.query.staffAudit.findMany()).filter((row) => row.appliedAt),
      ).toHaveLength(0);
    },
  );

  it.each([false, true])(
    "records the base definition while clearing a personal cosmetic with linked cosmetic %s",
    async (linked) => {
      const db = await getTestDatabase();
      await insertJutsus([{ id: "base", name: "Base Jutsu" }]);
      if (linked) {
        await db.insert(bloodlineReskin).values({
          id: "group",
          bloodlineId: "blood",
          name: "Group",
          description: "Group",
          image: "image",
          createdBy: "staff",
        });
        await insertJutsus([
          {
            id: "linked",
            name: "Linked Cosmetic",
            reskinParentJutsuId: "base",
            bloodlineReskinId: "group",
          },
        ]);
        await db
          .update(userData)
          .set({ bloodlineId: "blood", bloodlineReskinId: "group" })
          .where(eq(userData.userId, "player"));
      }

      await db.insert(jutsuReskin).values({
        id: "skin",
        userId: "player",
        jutsuId: "base",
        name: "Personal Name",
        image: "image",
        description: "skin",
        battleDescription: "skin",
      });
      await db.insert(userJutsu).values({
        id: "copy",
        userId: "player",
        jutsuId: "base",
        level: 1,
        reskinId: "skin",
      });
      const result = await callerForDatabase(jutsuRouter, "staff", db).adjustUserJutsu({
        userId: "player",
        jutsuId: "base",
        level: 1,
        reskinId: null,
      });
      expect(result.success).toBe(true);
      const base = (await db.query.jutsu.findFirst({ where: eq(jutsu.id, "base") }))!;
      expect((await db.query.staffAudit.findFirst())?.assets[0]).toMatchObject({
        definitionId: "base",
        name: "Base Jutsu",
        definitionVersion: base.updatedAt.toISOString(),
      });
      expect((await db.query.userJutsu.findFirst())?.reskinId).toBeNull();
    },
  );
});
