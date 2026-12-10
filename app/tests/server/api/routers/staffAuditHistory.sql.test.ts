import { afterEach, beforeEach, expect, it } from "bun:test";
import { eq, sql } from "drizzle-orm";
import { staffAudit, userData } from "@/drizzle/schema";
import { trackForumPrivilegeParticipants } from "@/queries/forum";
import { updateUserDataForUpdateUser } from "@/queries/profile";
import {
  completeStaffAudit,
  listPublicStaffAudit,
  listPublicStaffAuditSubjects,
} from "@/queries/staffAudit";
import { prepareStaffAudit } from "@/server/utils/staffAudit";
import { insertUsers } from "../../../setup/factories";
import {
  describeWithDatabase,
  getTestDatabase,
  resetTables,
} from "../../../setup/testDatabase";

describeWithDatabase("materialized staff audit visibility", () => {
  beforeEach(async () => {
    await resetTables(staffAudit, userData);
    await insertUsers([
      { userId: "editor", role: "OWNER" },
      { userId: "appointee" },
      { userId: "other" },
    ]);
  });
  afterEach(async () => {
    await (await getTestDatabase()).execute(
      sql`DROP TRIGGER IF EXISTS reject_history_visibility`,
    );
  });
  const history = async () => {
    const db = await getTestDatabase();
    const id = await prepareStaffAudit(db, {
      actorId: "other",
      targetId: "appointee",
      kind: "BANK_TRANSFER",
      changes: [{ field: "bank", effect: "delta", before: null, after: 1 }],
    });
    await completeStaffAudit(db, id!);
    return id!;
  };
  const profile = async (role: "CONTENT" | "USER", staffAccount = false) => {
    const db = await getTestDatabase();
    const target = await db.query.userData.findFirst({
      where: eq(userData.userId, "appointee"),
    });
    if (!target) throw new Error("Missing appointee");
    const id = await prepareStaffAudit(db, {
      actorId: "editor",
      targetId: target.userId,
      kind: "PROFILE_EDIT",
      changes: [],
    });
    return updateUserDataForUpdateUser(
      db,
      target,
      false,
      { data: { ...target, role, staffAccount } },
      false,
      false,
      false,
      false,
      false,
      target.staffAccount !== staffAccount,
      false,
      target.role !== role,
      { type: "VILLAGE", sector: 1 },
      id!,
    );
  };
  it.each([false, true])(
    "publishes historical recipient receipts atomically with a profile privilege grant (staff account: %s)",
    async (staffAccount) => {
      const db = await getTestDatabase();
      const id = await history();
      expect(await listPublicStaffAudit(db, { limit: 20 })).toHaveLength(0);
      expect(await listPublicStaffAuditSubjects(db)).toEqual([]);
      expect(
        (await profile(staffAccount ? "USER" : "CONTENT", staffAccount)).rowsAffected,
      ).toBeGreaterThan(0);
      expect(
        (await listPublicStaffAudit(db, { limit: 20 })).map((row) => row.id),
      ).toContain(id);
      expect(
        (await listPublicStaffAuditSubjects(db)).map((row) => row.userId),
      ).toContain("appointee");
      await profile("USER");
      expect(
        (await db.query.userData.findFirst({ where: eq(userData.userId, "appointee") }))
          ?.staffAuditTracked,
      ).toBe(true);
      expect(
        (await listPublicStaffAudit(db, { limit: 20 })).map((row) => row.id),
      ).toContain(id);
      expect(
        (await listPublicStaffAuditSubjects(db)).map((row) => row.userId),
      ).toContain("appointee");
    },
  );
  it("keeps a transfer admitted before promotion discoverable when it commits afterward", async () => {
    const db = await getTestDatabase();
    const id = await prepareStaffAudit(db, {
      actorId: "appointee",
      targetId: "other",
      kind: "BANK_TRANSFER",
      changes: [{ field: "bank", effect: "delta", before: null, after: 1 }],
    });
    expect(
      (await db.query.staffAudit.findFirst({ where: eq(staffAudit.id, id!) }))
        ?.isPublic,
    ).toBe(false);
    await profile("CONTENT");
    expect(
      await listPublicStaffAudit(db, { kind: "BANK_TRANSFER", limit: 20 }),
    ).toHaveLength(0);
    await completeStaffAudit(db, id!);
    expect(
      (await listPublicStaffAudit(db, { kind: "BANK_TRANSFER", limit: 20 })).map(
        (row) => row.id,
      ),
    ).toEqual([id!]);
  });

  it("rejects the profile grant when historical visibility cannot commit", async () => {
    const db = await getTestDatabase();
    const id = await history();
    await db.execute(
      sql`CREATE TRIGGER reject_history_visibility BEFORE UPDATE ON StaffAudit FOR EACH ROW BEGIN IF OLD.id = ${id} AND NEW.isPublic = true THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'History rejected'; END IF; END`,
    );
    await expect(profile("CONTENT")).rejects.toThrow();
    expect(
      await db.query.userData.findFirst({ where: eq(userData.userId, "appointee") }),
    ).toMatchObject({ role: "USER", staffAuditTracked: false });
    expect(await listPublicStaffAudit(db, { limit: 20 })).toHaveLength(0);
  });
  it("backfills both delegated forum participants while keeping empty rewards private", async () => {
    const db = await getTestDatabase();
    const id = await history();
    const empty = await prepareStaffAudit(db, {
      actorId: "appointee",
      targetId: "appointee",
      kind: "REWARD_GRANT",
      changes: [],
      assets: [],
    });
    await completeStaffAudit(db, empty!);
    const pending = await prepareStaffAudit(db, {
      actorId: "other",
      targetId: "appointee",
      kind: "FORUM_PERMISSION",
      changes: [],
    });
    expect(
      (await trackForumPrivilegeParticipants(db, "other", pending!, "appointee"))
        .rowsAffected,
    ).toBeGreaterThan(0);
    expect(
      (await db.query.staffAudit.findFirst({ where: eq(staffAudit.id, id) }))?.isPublic,
    ).toBe(true);
    expect(
      (await db.query.staffAudit.findFirst({ where: eq(staffAudit.id, empty!) }))
        ?.isPublic,
    ).toBe(false);
    expect(
      (await db.query.staffAudit.findFirst({ where: eq(staffAudit.id, pending!) }))
        ?.appliedAt,
    ).toBeNull();
    expect((await listPublicStaffAuditSubjects(db)).map((row) => row.userId)).toEqual([
      "appointee",
      "other",
    ]);
  });
});
