import { afterEach, beforeEach, expect, it, vi } from "bun:test";
import { eq } from "drizzle-orm";
import { RYO_CAP, StaffApprovalGroups, UserRoles } from "@/drizzle/constants";
import {
  actionLog,
  bankTransfers,
  staffApplication,
  staffApplicationApproval,
  staffAudit,
  storeUserIdAlias,
  userData,
  userRewards,
} from "@/drizzle/schema";
import { buildStaffProfileAuditChanges } from "@/libs/staffAudit";
import { insertBankTransfersForTransfer } from "@/queries/bank";
import {
  updateUserDataForAwardExperienceToAll,
  updateUserDataForUpdateUser,
} from "@/queries/profile";
import { updateUserDataForUpdateUserId } from "@/queries/staff";
import {
  completeCurrencyAwardAudits,
  completeStaffAudit,
  insertAuctionRefundAudits,
  insertCurrencyAwardAuditIntents,
  listPublicStaffAudit,
  unlinkStaffAuditUser,
} from "@/queries/staffAudit";
import {
  adjustSilverWithAudit,
  approveStaffWithAudit,
  awardExperienceWithAudit,
  transferBankWithAudit,
} from "@/queries/staffAuditWrites";
import { bankRouter } from "@/server/api/routers/bank";
import { miscRouter } from "@/server/api/routers/misc";
import { profileRouter } from "@/server/api/routers/profile";
import { staffAuditRouter } from "@/server/api/routers/staffAudit";
import { retireStoreUserId } from "@/server/utils/purchases/storeIdentity";
import {
  prepareStaffAudit,
  requireStaffAuditWrite,
  runStaffAuditTransaction,
} from "@/server/utils/staffAudit";
import { insertUsers } from "../../../setup/factories";
import { stubRateLimitTransport } from "../../../setup/rateLimit";
import { beforeStatements, failStatements } from "../../../setup/statements";
import {
  callerForDatabase,
  describeWithDatabase,
  getTestDatabase,
  resetTables,
} from "../../../setup/testDatabase";

describeWithDatabase("committed staff audit", () => {
  afterEach(() => vi.restoreAllMocks());
  beforeEach(async () => {
    stubRateLimitTransport();
    await resetTables(
      actionLog,
      staffAudit,
      storeUserIdAlias,
      bankTransfers,
      userRewards,
      staffApplicationApproval,
      staffApplication,
      userData,
    );
    await insertUsers([
      { userId: "viewer", username: "AuditViewer", role: "OWNER" },
      {
        userId: "staff",
        username: "StaffMember",
        role: "OWNER",
        bank: 1000,
        seichiSilver: 100,
      },
      { userId: "player", username: "Player", role: "USER", bank: 100 },
      { userId: "other", username: "Other", role: "USER", bank: 100 },
    ]);
  });
  const intent = async (targetId = "player", delta = 5) =>
    prepareStaffAudit(await getTestDatabase(), {
      actorId: "staff",
      targetId,
      kind: "SILVER_ADJUSTMENT",
      reason: "private support and security evidence",
      changes: [{ field: "seichiSilver", effect: "delta", before: null, after: delta }],
      assets: [
        {
          type: "item",
          operation: "grant",
          definitionId: "definition",
          instanceId: "copy-123",
          sourceInstanceId: "source-copy-456",
          quantity: 1,
        },
      ],
    });
  const staffCaller = async () =>
    staffAuditRouter.createCaller({
      drizzle: await getTestDatabase(),
      userId: "viewer",
      userIp: "127.0.0.1",
    } as never);

  it("rejects anonymous calls to both audit queries", async () => {
    const caller = callerForDatabase(staffAuditRouter, "", await getTestDatabase());
    await expect(caller.getSubjects()).rejects.toMatchObject({ code: "UNAUTHORIZED" });
    await expect(caller.getEvents({})).rejects.toMatchObject({ code: "UNAUTHORIZED" });
  });
  it.each([
    { staffAccount: false, staffAuditTracked: false },
    { staffAccount: true, staffAuditTracked: false },
    { staffAccount: false, staffAuditTracked: true },
  ])("rejects a USER with flags %j from both audit queries", async (flags) => {
    const db = await getTestDatabase();
    await db.update(userData).set(flags).where(eq(userData.userId, "player"));
    const id = await intent();
    await completeStaffAudit(db, id!);
    const caller = callerForDatabase(staffAuditRouter, "player", db);
    await expect(caller.getSubjects()).rejects.toMatchObject({ code: "FORBIDDEN" });
    await expect(caller.getEvents({})).rejects.toMatchObject({ code: "FORBIDDEN" });
  });
  it.each(UserRoles.filter((role) => role !== "USER"))(
    "admits the current %s role to both queries and revokes access after demotion",
    async (role) => {
      const db = await getTestDatabase();
      const id = await intent();
      await completeStaffAudit(db, id!);
      await db.update(userData).set({ role }).where(eq(userData.userId, "viewer"));
      const caller = await staffCaller();
      expect(await caller.getSubjects()).toHaveLength(1);
      expect((await caller.getEvents({})).data).toHaveLength(1);
      await db
        .update(userData)
        .set({ role: "USER", staffAuditTracked: true })
        .where(eq(userData.userId, "viewer"));
      await expect(caller.getSubjects()).rejects.toMatchObject({ code: "FORBIDDEN" });
      await expect(caller.getEvents({})).rejects.toMatchObject({ code: "FORBIDDEN" });
    },
  );

  it("serves staff only committed public facts and never private reasons or balances", async () => {
    const db = await getTestDatabase();
    const id = await intent();
    expect(id).toBeString();
    expect((await (await staffCaller()).getEvents({})).data).toEqual([]);
    await completeStaffAudit(db, id!);
    const data = (await (await staffCaller()).getEvents({})).data;
    expect(data).toHaveLength(1);
    expect(data[0]).toMatchObject({
      actorName: "StaffMember",
      targetName: "Player",
      actorRole: "OWNER",
      targetRole: "USER",
      assets: [{ instanceId: "copy-123" }],
    });
    expect(Object.keys(data[0]!)).not.toContain("privateReason");
    expect(JSON.stringify(data)).not.toContain("security evidence");
    expect(Object.keys(data[0]!)).not.toContain("bank");
  });
  it("keeps ordinary player transfers private, and publishes designated staff accounts", async () => {
    const db = await getTestDatabase();
    const caller = callerForDatabase(bankRouter, "player", db);
    expect((await caller.transfer({ targetId: "other", amount: 10 })).success).toBe(
      true,
    );
    expect((await (await staffCaller()).getEvents({})).data).toHaveLength(0);
    await db
      .update(userData)
      .set({ staffAccount: true })
      .where(eq(userData.userId, "player"));
    expect((await caller.transfer({ targetId: "other", amount: 10 })).success).toBe(
      true,
    );
    expect((await (await staffCaller()).getEvents({})).data[0]).toMatchObject({
      actorRole: "USER",
      actorStaffAccount: true,
    });
  });
  it("shows recorded pre-promotion history after appointment and demotion", async () => {
    const db = await getTestDatabase();
    const before = await prepareStaffAudit(db, {
      actorId: "player",
      targetId: "other",
      kind: "BANK_TRANSFER",
      changes: [],
    });
    await completeStaffAudit(db, before!);
    const caller = await staffCaller();
    expect((await caller.getEvents({ participantId: "player" })).data).toEqual([]);
    const app = {
      id: "history-application",
      applicantUserId: "player",
      targetRole: "CONTENT" as const,
    };
    await db
      .insert(staffApplication)
      .values({ ...app, conversationId: "history-conversation" });
    await db.insert(staffApplicationApproval).values(
      StaffApprovalGroups.map((group, index) => ({
        id: `history-approval-${index}`,
        applicationId: app.id,
        approverUserId: `history-approver-${index}`,
        group,
        state: "APPROVED" as const,
      })),
    );
    const emptyReward = await prepareStaffAudit(db, {
      actorId: "player",
      targetId: "player",
      kind: "REWARD_GRANT",
      changes: [],
      assets: [],
    });
    await completeStaffAudit(db, emptyReward!);
    const appointment = await prepareStaffAudit(db, {
      actorId: "staff",
      targetId: "player",
      kind: "STAFF_APPOINTMENT",
      changes: [],
    });
    expect(
      (await approveStaffWithAudit(db, appointment!, app)).rowsAffected,
    ).toBeGreaterThan(0);
    expect(
      (await db.query.staffAudit.findFirst({ where: eq(staffAudit.id, before!) }))
        ?.isPublic,
    ).toBe(true);
    expect(
      (await db.query.staffAudit.findFirst({ where: eq(staffAudit.id, emptyReward!) }))
        ?.isPublic,
    ).toBe(false);
    expect(
      (await caller.getEvents({ participantId: "player" })).data.map((row) => row.id),
    ).toContain(before!);
    expect((await caller.getSubjects()).map((row) => row.userId)).toContain("player");
    const during = await prepareStaffAudit(db, {
      actorId: "player",
      targetId: "player",
      kind: "BANK_TRANSFER",
      changes: [],
    });
    await completeStaffAudit(db, during!);
    await db
      .update(userData)
      .set({ role: "USER" })
      .where(eq(userData.userId, "player"));
    expect(
      (await caller.getEvents({ participantId: "player" })).data.map((row) => row.id),
    ).toContain(before!);
    expect((await caller.getSubjects()).map((row) => row.userId)).toContain("player");
  });
  it("attributes confirmed fulfillment to the system without resurrecting a deleted buyer", async () => {
    const db = await getTestDatabase();
    const id = await prepareStaffAudit(db, {
      actorId: "staff",
      targetId: "staff",
      systemActor: true,
      kind: "PURCHASE_GIFT",
      changes: [],
    });
    await completeStaffAudit(db, id!);
    const event = (await (await staffCaller()).getEvents({})).data[0];
    expect(event).toMatchObject({
      actorId: null,
      actorName: "Game system",
      actorRole: "USER",
      targetId: "staff",
    });
  });
  it("keeps escrow refunds to a tracked former staff account public", async () => {
    const db = await getTestDatabase();
    await db
      .update(userData)
      .set({ staffAuditTracked: true })
      .where(eq(userData.userId, "other"));
    await insertAuctionRefundAudits(db, {
      actorId: "player",
      sourceId: "auction",
      correlationId: "refund-group",
      field: "bank",
      refunds: [{ id: "former-refund", targetId: "other", amount: 5 }],
    });
    expect(
      (await (await staffCaller()).getEvents({ participantId: "other" })).data,
    ).toEqual([
      expect.objectContaining({
        id: "former-refund",
        kind: "AUCTION_REFUND",
        actorRole: "USER",
        targetRole: "USER",
      }),
    ]);
  });
  it("retains the recorded staff role after demotion", async () => {
    const db = await getTestDatabase();
    const id = await intent();
    await completeStaffAudit(db, id!);
    await db.update(userData).set({ role: "USER" }).where(eq(userData.userId, "staff"));
    expect((await (await staffCaller()).getEvents({})).data[0]?.actorRole).toBe(
      "OWNER",
    );
  });
  it("filters by owned copy and UTC dates and keyset-paginates tied timestamps without duplicates", async () => {
    const db = await getTestDatabase();
    const ids = await Promise.all([intent(), intent(), intent()]);
    for (const id of ids) await completeStaffAudit(db, id!);
    await db.update(staffAudit).set({ appliedAt: new Date("2026-12-08T23:59:59Z") });
    const caller = await staffCaller();
    expect((await caller.getEvents({ search: "source-copy-456" })).data).toHaveLength(
      3,
    );
    const first = await caller.getEvents({
      limit: 2,
      search: "copy-123",
      startDate: "2026-12-08",
      endDate: "2026-12-08",
    });
    expect(first.data).toHaveLength(2);
    expect(first.nextCursor).not.toBeNull();
    const next = await caller.getEvents({ limit: 2, cursor: first.nextCursor });
    expect(next.data).toHaveLength(1);
    expect(new Set([...first.data, ...next.data].map((row) => row.id)).size).toBe(3);
    expect((await caller.getEvents({ startDate: "2026-12-09" })).data).toHaveLength(0);
    await expect(
      caller.getEvents({ startDate: "2026-12-10", endDate: "2026-12-08" }),
    ).rejects.toMatchObject({ code: "BAD_REQUEST" });
  });
  it("lists only recorded public staff identities and filters exact incoming and outgoing participation", async () => {
    const db = await getTestDatabase();
    const caller = await staffCaller();
    await intent();
    expect(await caller.getSubjects()).toEqual([]);
    const outgoing = await intent();
    await completeStaffAudit(db, outgoing!);
    await db
      .update(userData)
      .set({ staffAccount: true, staffAuditTracked: true })
      .where(eq(userData.userId, "other"));
    const incoming = await prepareStaffAudit(db, {
      actorId: "player",
      targetId: "other",
      kind: "BANK_TRANSFER",
      changes: [],
    });
    await completeStaffAudit(db, incoming!);
    const privateId = await prepareStaffAudit(db, {
      actorId: "player",
      targetId: "player",
      kind: "BANK_TRANSFER",
      changes: [],
    });
    await completeStaffAudit(db, privateId!);
    // Current labels follow a renamed character; the tracked marker survives demotion.
    await db
      .update(userData)
      .set({ role: "USER", username: "FormerStaff" })
      .where(eq(userData.userId, "staff"));
    expect(await caller.getSubjects()).toEqual([
      { userId: "staff", username: "FormerStaff", role: "USER", staffAccount: false },
      { userId: "other", username: "Other", role: "USER", staffAccount: true },
    ]);
    expect(
      (await caller.getEvents({ participantId: "staff" })).data.map((row) => row.id),
    ).toEqual([outgoing!]);
    expect(
      (await caller.getEvents({ participantId: "other" })).data.map((row) => row.id),
    ).toEqual([incoming!]);
    expect((await caller.getEvents({ participantId: "player" })).data).toHaveLength(2);
    expect((await caller.getEvents({ participantId: "missing" })).data).toEqual([]);
    await unlinkStaffAuditUser(db, "staff");
    expect((await caller.getSubjects()).map((value) => value.userId)).toEqual([
      "other",
    ]);
  });
  it("excludes tracked identities without a committed public receipt", async () => {
    const db = await getTestDatabase();
    await insertUsers([
      { userId: "pending-only", role: "CONTENT" },
      { userId: "private-only", staffAuditTracked: true },
      { userId: "no-receipts", role: "OWNER" },
    ]);
    const pending = await prepareStaffAudit(db, {
      actorId: "pending-only",
      targetId: "pending-only",
      kind: "PROFILE_EDIT",
      changes: [],
    });
    const privateId = await prepareStaffAudit(db, {
      actorId: "private-only",
      targetId: "private-only",
      kind: "REWARD_GRANT",
      changes: [],
    });
    await db
      .update(staffAudit)
      .set({ isPublic: false })
      .where(eq(staffAudit.id, privateId!));
    await completeStaffAudit(db, privateId!);
    expect(await (await staffCaller()).getSubjects()).toEqual([]);
    await completeStaffAudit(db, pending!);
    expect(
      (await (await staffCaller()).getSubjects()).map((row) => row.userId),
    ).toEqual(["pending-only"]);
  });
  it("includes a current appointee whose public receipt predates the promotion", async () => {
    const db = await getTestDatabase();
    const id = await prepareStaffAudit(db, {
      actorId: "staff",
      targetId: "player",
      kind: "STAFF_APPOINTMENT",
      changes: [],
    });
    await completeStaffAudit(db, id!);
    expect((await db.query.staffAudit.findFirst())?.targetRole).toBe("USER");
    await db
      .update(userData)
      .set({ role: "CONTENT", staffAuditTracked: true })
      .where(eq(userData.userId, "player"));
    expect(
      (await (await staffCaller()).getSubjects()).map((value) => value.userId),
    ).toContain("player");
    await db
      .update(userData)
      .set({ role: "USER" })
      .where(eq(userData.userId, "player"));
    expect(
      (await (await staffCaller()).getSubjects()).map((value) => value.userId),
    ).toContain("player");
  });
  it.each(["global", "xp", "silver", "profile"] as const)(
    "rejects a pending %s delivery after the actor was unlinked and deleted",
    async (kind) => {
      const db = await getTestDatabase();
      const target = (await db.query.userData.findFirst({
        where: eq(userData.userId, "player"),
      }))!;
      const id = await prepareStaffAudit(db, {
        actorId: "staff",
        targetId: kind === "global" ? undefined : "player",
        kind: "EXPERIENCE_AWARD",
        changes: [],
      });
      if (!id) throw new Error("Expected pending receipt");
      await retireStoreUserId(db, "staff");
      await unlinkStaffAuditUser(db, "staff");
      await db.delete(userData).where(eq(userData.userId, "staff"));
      const result =
        kind === "global"
          ? await updateUserDataForAwardExperienceToAll(db, id, "staff", { amount: 5 })
          : kind === "xp"
            ? await awardExperienceWithAudit(db, id, "player", 5)
            : kind === "silver"
              ? await adjustSilverWithAudit(db, id, "player", 5)
              : await updateUserDataForUpdateUser(
                  db,
                  target,
                  false,
                  { data: { ...target, rankedLp: 5 } },
                  false,
                  false,
                  false,
                  false,
                  false,
                  false,
                  true,
                  false,
                  { type: "VILLAGE", sector: 1 },
                  id,
                );
      expect(result.rowsAffected).toBe(0);
      expect(
        (await db.query.staffAudit.findFirst({ where: eq(staffAudit.id, id) }))
          ?.appliedAt,
      ).toBeNull();
      expect(
        await db.query.userData.findFirst({ where: eq(userData.userId, "player") }),
      ).toEqual(target);
    },
  );
  it.each(["staff", "player"])(
    "rejects a silver delivery after %s retires but before receipt scrubbing",
    async (retiredId) => {
      const db = await getTestDatabase();
      const id = await intent();
      await retireStoreUserId(db, retiredId);
      expect((await adjustSilverWithAudit(db, id!, "player", 5)).rowsAffected).toBe(0);
      expect((await db.query.staffAudit.findFirst())?.appliedAt).toBeNull();
    },
  );
  it("treats participant text and owned-copy patterns as literal search terms", async () => {
    const db = await getTestDatabase();
    for (const [name, copy] of [
      ["Name_one", "copy_%\\tail"],
      ["NameXone", "copyxa%\\tail"],
    ] as const) {
      const receipt = await intent();
      await db
        .update(staffAudit)
        .set({
          actorName: name,
          assets: [
            {
              type: "item",
              operation: "grant",
              definitionId: "definition",
              instanceId: copy,
              quantity: 1,
            },
          ],
        })
        .where(eq(staffAudit.id, receipt!));
      await completeStaffAudit(db, receipt!);
    }
    const caller = await staffCaller();
    expect(
      (await caller.getEvents({ search: "Name_one" })).data.map((row) => row.actorName),
    ).toEqual(["Name_one"]);
    expect((await caller.getEvents({ search: "copy_%\\tail" })).data).toHaveLength(1);
    expect(
      (await caller.getEvents({ search: "_" })).data.map((row) => row.actorName),
    ).toEqual(["Name_one"]);
  });
  it("commits an adjustment once and refuses a replay or insufficient balance", async () => {
    const db = await getTestDatabase();
    const id = await intent("staff", -5);
    expect(
      (await adjustSilverWithAudit(db, id!, "staff", -5)).rowsAffected,
    ).toBeGreaterThan(0);
    expect((await adjustSilverWithAudit(db, id!, "staff", -5)).rowsAffected).toBe(0);
    const second = await intent("staff", -500);
    expect((await adjustSilverWithAudit(db, second!, "staff", -500)).rowsAffected).toBe(
      0,
    );
    expect((await (await staffCaller()).getEvents({})).data).toHaveLength(1);
    expect(
      (await db.select().from(userData).where(eq(userData.userId, "staff")))[0]
        ?.seichiSilver,
    ).toBe(95);
  });
  it("leaves both bank balances and the visible history unchanged when a recipient fills up before delivery", async () => {
    const db = await getTestDatabase();
    const racing = beforeStatements(
      db,
      bankTransfers,
      [
        async () => {
          await db
            .update(userData)
            .set({ bank: RYO_CAP })
            .where(eq(userData.userId, "player"));
        },
      ],
      { operations: ["insert"] },
    );
    const result = await callerForDatabase(bankRouter, "staff", racing).transfer({
      targetId: "player",
      amount: 10,
    });
    expect(result.success).toBe(false);
    expect(
      (await db.select().from(userData).where(eq(userData.userId, "staff")))[0]?.bank,
    ).toBe(1000);
    expect((await (await staffCaller()).getEvents({})).data).toHaveLength(0);
    expect(
      await callerForDatabase(bankRouter, "staff", db).getTransfers({
        senderId: "staff",
        limit: 10,
      }),
    ).toMatchObject({ data: [] });
  });
  it("does not grant value when admitting the receipt fails", async () => {
    const db = await getTestDatabase();
    const broken = failStatements(db, staffAudit, 1, { operations: ["execute"] });
    await expect(
      callerForDatabase(bankRouter, "staff", broken).transfer({
        targetId: "player",
        amount: 10,
      }),
    ).rejects.toThrow();
    expect(
      (await db.select().from(userData).where(eq(userData.userId, "staff")))[0]?.bank,
    ).toBe(1000);
  });
  it("rolls back a multi-row grant and its pending receipt on a later write failure", async () => {
    const db = await getTestDatabase();
    await expect(
      runStaffAuditTransaction(
        db,
        { actorId: "staff", targetId: "player", kind: "CURRENCY_AWARD", changes: [] },
        async (tx) => {
          await tx
            .update(userData)
            .set({ bank: 500 })
            .where(eq(userData.userId, "player"));
          throw new Error("delivery failed");
        },
      ),
    ).rejects.toThrow("delivery failed");
    expect(await db.select().from(staffAudit)).toHaveLength(0);
    expect(
      (await db.select().from(userData).where(eq(userData.userId, "player")))[0]?.bank,
    ).toBe(100);
  });
  it("rolls back a lost guard as a recoverable conflict", async () => {
    const db = await getTestDatabase();
    expect(
      await runStaffAuditTransaction(
        db,
        { actorId: "staff", targetId: "player", kind: "PROFILE_EDIT", changes: [] },
        async () => requireStaffAuditWrite(0),
      ),
    ).toEqual({ committed: false });
    expect(await db.select().from(staffAudit)).toHaveLength(0);
  });
  it("commits batch currency rewards and a correlated public receipt per recipient", async () => {
    const db = await getTestDatabase();
    const before = new Map(
      (await db.select().from(userData)).map((row) => [row.userId, row]),
    );
    const result = await callerForDatabase(miscRouter, "staff", db).awardReputation({
      userIds: ["player", "other"],
      reputationAmount: 5,
      moneyAmount: 10,
      reason: "Compensation for a verified game defect",
    });
    expect(result.success).toBe(true);
    const rows = (await (await staffCaller()).getEvents({ kind: "CURRENCY_AWARD" }))
      .data;
    expect(rows).toHaveLength(2);
    expect(new Set(rows.map((row) => row.correlationId)).size).toBe(1);
    expect(await db.select().from(userRewards)).toHaveLength(2);
    const targets = await db.select().from(userData);
    expect(
      targets
        .filter((row) => ["player", "other"].includes(row.userId))
        .map((row) => row.reputationPoints),
    ).toEqual([
      before.get("player")!.reputationPoints + 5,
      before.get("other")!.reputationPoints + 5,
    ]);
  });

  it("records the whole currency and XP increments actually delivered for fractional requests", async () => {
    const db = await getTestDatabase();
    const before = (
      await db.select().from(userData).where(eq(userData.userId, "player"))
    )[0]!;
    expect(
      (
        await callerForDatabase(miscRouter, "staff", db).awardReputation({
          userIds: ["player"],
          reputationAmount: 0.5,
          moneyAmount: 1.5,
          reason: "Compensation for a verified game defect",
        })
      ).success,
    ).toBe(true);
    expect(
      (
        await callerForDatabase(profileRouter, "staff", db).awardExperience({
          targetUserId: "player",
          amount: 1.5,
        })
      ).success,
    ).toBe(true);
    const after = (
      await db.select().from(userData).where(eq(userData.userId, "player"))
    )[0]!;
    expect(after.reputationPoints - before.reputationPoints).toBe(1);
    expect(after.money - before.money).toBe(2);
    expect(after.earnedExperience - before.earnedExperience).toBe(2);
    const events = (await (await staffCaller()).getEvents({})).data;
    expect(events.find((row) => row.kind === "CURRENCY_AWARD")?.changes).toEqual([
      { field: "reputationPoints", effect: "delta", before: null, after: 1 },
      { field: "money", effect: "delta", before: null, after: 2 },
    ]);
    expect(events.find((row) => row.kind === "EXPERIENCE_AWARD")?.changes).toEqual([
      { field: "experience", effect: "delta", before: null, after: 2 },
    ]);
  });

  it("commits rounded global experience with one receipt and refuses replay even if the private log fails", async () => {
    const db = await getTestDatabase();
    const before = await db.select().from(userData);
    const brokenLog = failStatements(db, actionLog, 1, { operations: ["insert"] });
    expect(
      (
        await callerForDatabase(profileRouter, "staff", brokenLog).awardExperienceToAll(
          { amount: 1.5 },
        )
      ).success,
    ).toBe(true);
    const after = await db.select().from(userData);
    for (const user of after)
      expect(
        user.earnedExperience -
          before.find((row) => row.userId === user.userId)!.earnedExperience,
      ).toBe(2);
    const events = (await (await staffCaller()).getEvents({})).data;
    expect(events).toHaveLength(1);
    expect(events[0]?.changes).toEqual([
      { field: "experience", effect: "delta", party: "all", before: null, after: 2 },
    ]);
    expect(
      (
        await updateUserDataForAwardExperienceToAll(db, events[0]!.id, "staff", {
          amount: 2,
        })
      ).rowsAffected,
    ).toBe(0);
    expect(await db.select().from(userData)).toEqual(after);
  });

  it("does not publish a global experience receipt when no recipients remain", async () => {
    const db = await getTestDatabase();
    const id = await prepareStaffAudit(db, {
      actorId: "staff",
      kind: "EXPERIENCE_AWARD",
      changes: [
        { field: "experience", effect: "delta", party: "all", before: null, after: 2 },
      ],
    });
    if (!id) throw new Error("Expected a pending global award receipt");
    await db.delete(userData);
    expect(
      (await updateUserDataForAwardExperienceToAll(db, id, "staff", { amount: 2 }))
        .rowsAffected,
    ).toBe(0);
    expect((await db.select().from(staffAudit))[0]?.appliedAt).toBeNull();
    expect(await listPublicStaffAudit(db, { limit: 20 })).toHaveLength(0);
  });

  it("promotes and publishes the appointment only after every approval group still agrees", async () => {
    const db = await getTestDatabase();
    const app = {
      id: "application",
      applicantUserId: "player",
      targetRole: "CONTENT" as const,
    };
    await db
      .insert(staffApplication)
      .values({ ...app, conversationId: "application-conversation" });
    const approvals = StaffApprovalGroups.map((group, index) => ({
      id: `approval-${index}`,
      applicationId: app.id,
      approverUserId: `approver-${index}`,
      group,
      state: "APPROVED" as const,
    }));
    await db.insert(staffApplicationApproval).values(approvals.slice(0, -1));
    const id = await prepareStaffAudit(db, {
      actorId: "staff",
      targetId: "player",
      kind: "STAFF_APPOINTMENT",
      sourceId: app.id,
      changes: [{ field: "role", effect: "set", before: null, after: "CONTENT" }],
    });
    if (!id) throw new Error("Expected a pending appointment receipt");
    expect((await approveStaffWithAudit(db, id, app)).rowsAffected).toBe(0);
    expect(
      (await (await staffCaller()).getEvents({ kind: "STAFF_APPOINTMENT" })).data,
    ).toHaveLength(0);
    await db.insert(staffApplicationApproval).values(approvals.slice(-1));
    expect((await approveStaffWithAudit(db, id, app)).rowsAffected).toBeGreaterThan(0);
    expect(
      (await db.select().from(userData).where(eq(userData.userId, "player")))[0]?.role,
    ).toBe("CONTENT");
    expect((await db.select().from(staffApplication))[0]?.state).toBe("APPROVED");
    expect(
      (await (await staffCaller()).getEvents({ kind: "STAFF_APPOINTMENT" })).data,
    ).toHaveLength(1);
    expect((await approveStaffWithAudit(db, id, app)).rowsAffected).toBe(0);
  });

  it("unlinks deleted identities and follows renamed IDs while retaining committed facts", async () => {
    const db = await getTestDatabase();
    const id = await intent();
    await completeStaffAudit(db, id!);
    await updateUserDataForUpdateUserId(db, { userId: "staff", newUserId: "renamed" });
    expect((await db.select().from(staffAudit))[0]?.actorId).toBe("renamed");
    await unlinkStaffAuditUser(db, "renamed");
    const [row] = await db.select().from(staffAudit);
    expect(row).toMatchObject({
      actorId: null,
      actorName: "Deleted player",
      privateReason: "",
      kind: "SILVER_ADJUSTMENT",
    });
    expect(row?.appliedAt).toBeInstanceOf(Date);
  });
  it.each(["staff", "player"])(
    "rejects a retired currency batch participant %s",
    async (retiredId) => {
      const db = await getTestDatabase();
      await retireStoreUserId(db, retiredId);
      const result = await callerForDatabase(miscRouter, "staff", db).awardReputation({
        userIds: ["player"],
        moneyAmount: 5,
        reputationAmount: 1,
        reason: "Staff reward",
      });
      expect(result.success).toBe(false);
      expect(await db.query.staffAudit.findMany()).toHaveLength(0);
      expect(await db.query.userRewards.findMany()).toHaveLength(0);
    },
  );

  it.each(["staff", "player"])(
    "rejects batch publication after %s retires, including an established read view",
    async (retiredId) => {
      const db = await getTestDatabase();
      expect(
        (
          await insertCurrencyAwardAuditIntents(db, {
            actorId: "staff",
            actorRole: "OWNER",
            correlationId: "batch",
            reputationAmount: 1,
            moneyAmount: 5,
            reason: "Reward",
            receipts: [{ id: "batch-receipt", sourceId: "reward", targetId: "player" }],
          })
        ).rowsAffected,
      ).toBe(1);
      await db.transaction(async (tx) => {
        expect(await tx.select().from(storeUserIdAlias)).toHaveLength(0);
        await retireStoreUserId(db, retiredId);
        expect(await tx.select().from(storeUserIdAlias)).toHaveLength(0);
        expect(
          (await completeCurrencyAwardAudits(tx, "batch", "staff")).rowsAffected,
        ).toBe(0);
      });
      expect((await db.query.staffAudit.findFirst())?.appliedAt).toBeNull();
    },
  );

  it("rejects an experience award admitted after the target was retired and unlinked", async () => {
    const db = await getTestDatabase();
    const before = await db.query.userData.findFirst({
      where: eq(userData.userId, "player"),
    });
    await retireStoreUserId(db, "player");
    await unlinkStaffAuditUser(db, "player");
    const result = await callerForDatabase(profileRouter, "staff", db).awardExperience({
      targetUserId: "player",
      amount: 10,
    });
    expect(result.success).toBe(false);
    expect(
      (await db.query.userData.findFirst({ where: eq(userData.userId, "player") }))
        ?.earnedExperience,
    ).toBe(before?.earnedExperience);
    expect(await db.query.staffAudit.findMany()).toHaveLength(0);
  });

  it.each(["staff", "player"])(
    "rejects a retired bank participant %s before receipt admission",
    async (retiredId) => {
      const db = await getTestDatabase();
      await retireStoreUserId(db, retiredId);
      await unlinkStaffAuditUser(db, retiredId);
      const result = await callerForDatabase(bankRouter, "staff", db).transfer({
        targetId: "player",
        amount: 10,
      });
      expect(result.success).toBe(false);
      expect(
        (await db.query.userData.findFirst({ where: eq(userData.userId, "staff") }))
          ?.bank,
      ).toBe(1000);
      expect(
        (await db.query.userData.findFirst({ where: eq(userData.userId, "player") }))
          ?.bank,
      ).toBe(100);
      expect(await db.query.staffAudit.findMany()).toHaveLength(0);
    },
  );

  it.each(["staff", "player"])(
    "rejects bank participant %s retired after receipt preparation",
    async (retiredId) => {
      const db = await getTestDatabase();
      const id = (await prepareStaffAudit(db, {
        actorId: "staff",
        targetId: "player",
        kind: "BANK_TRANSFER",
        changes: [],
      }))!;
      await insertBankTransfersForTransfer(
        db,
        { userId: "staff" },
        { targetId: "player" },
        10,
        id,
      );
      await retireStoreUserId(db, retiredId);
      expect(
        (await transferBankWithAudit(db, id, "staff", "player", 10)).rowsAffected,
      ).toBe(0);
      expect(
        (await db.query.userData.findFirst({ where: eq(userData.userId, "staff") }))
          ?.bank,
      ).toBe(1000);
      expect(
        (await db.query.userData.findFirst({ where: eq(userData.userId, "player") }))
          ?.bank,
      ).toBe(100);
      expect((await db.query.staffAudit.findFirst())?.appliedAt).toBeNull();
      expect((await db.query.bankTransfers.findFirst())?.completedAt).toBeNull();
    },
  );
});

it("excludes private and unsupported profile fields from public diffs", () => {
  expect(
    buildStaffProfileAuditChanges(
      { role: "USER", reason: "secret", username: "Before" },
      { role: "MODERATOR", reason: "secret2", username: "After", email: "private" },
    ),
  ).toEqual([{ field: "role", before: "USER", after: "MODERATOR" }]);
});
