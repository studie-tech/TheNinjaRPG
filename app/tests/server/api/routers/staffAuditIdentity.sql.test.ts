import { beforeEach, expect, it } from "bun:test";
import { eq } from "drizzle-orm";
import { staffAudit, storeUserIdAlias, userData } from "@/drizzle/schema";
import { updateUserDataForUpdateUserId } from "@/queries/staff";
import { listPublicStaffAudit } from "@/queries/staffAudit";
import { profileRouter } from "@/server/api/routers/profile";
import { staffRouter } from "@/server/api/routers/staff";
import { retireStoreUserId } from "@/server/utils/purchases/storeIdentity";
import { insertUsers } from "../../../setup/factories";
import { aroundStatements } from "../../../setup/statements";
import {
  callerForDatabase,
  describeWithDatabase,
  getTestDatabase,
  resetTables,
} from "../../../setup/testDatabase";

describeWithDatabase("staff audit identity moves", () => {
  beforeEach(async () => {
    await resetTables(staffAudit, storeUserIdAlias, userData);
    await insertUsers([
      { userId: "owner", username: "Terriator", role: "OWNER" },
      { userId: "A", username: "Named character", deletionAt: new Date(0) },
    ]);
  });
  const receipts = async () => {
    const db = await getTestDatabase();
    await db.insert(staffAudit).values([
      {
        id: "actor",
        correlationId: "actor",
        kind: "PROFILE_EDIT",
        sourceId: "A",
        actorId: "A",
        targetId: "owner",
        actorName: "Named character",
        targetName: "Terriator",
        actorRole: "USER",
        targetRole: "OWNER",
        actorStaffAccount: false,
        targetStaffAccount: false,
        isPublic: true,
        changes: [],
        assets: [],
        privateReason: "private evidence",
        appliedAt: new Date(),
      },
      {
        id: "target",
        correlationId: "target",
        kind: "DEBUG_COPY",
        sourceId: "A",
        actorId: "owner",
        targetId: "A",
        actorName: "Terriator",
        targetName: "Named character",
        actorRole: "OWNER",
        targetRole: "USER",
        actorStaffAccount: false,
        targetStaffAccount: false,
        isPublic: true,
        changes: [],
        assets: [],
        privateReason: "private evidence",
        appliedAt: new Date(),
      },
      {
        id: "source",
        correlationId: "source",
        kind: "DEBUG_COPY",
        sourceId: "A",
        actorId: "owner",
        targetId: "owner",
        actorName: "Terriator",
        targetName: "Terriator",
        actorRole: "OWNER",
        targetRole: "OWNER",
        actorStaffAccount: false,
        targetStaffAccount: false,
        isPublic: true,
        changes: [],
        assets: [],
        privateReason: "private evidence",
        appliedAt: new Date(),
      },
    ]);
  };
  it("moves actor, target and source identities with the character in one statement", async () => {
    const db = await getTestDatabase();
    await receipts();
    expect(
      (await updateUserDataForUpdateUserId(db, { userId: "A", newUserId: "B" }))
        .rowsAffected,
    ).toBe(4);
    const rows = await db.select().from(staffAudit);
    expect(rows.find((row) => row.id === "actor")).toMatchObject({
      actorId: "B",
      sourceId: "B",
    });
    expect(rows.find((row) => row.id === "target")).toMatchObject({
      targetId: "B",
      sourceId: "B",
    });
    expect(rows.find((row) => row.id === "source")?.sourceId).toBe("B");
  });
  it("keeps receipts scrubbed when the moved character is immediately deleted", async () => {
    const db = await getTestDatabase();
    await receipts();
    let deleted = false;
    const client = aroundStatements(db, staffAudit, async (run) => {
      const result = await run();
      expect(
        (
          await callerForDatabase(profileRouter, "owner", db).confirmDeletion({
            userId: "B",
          })
        ).success,
      ).toBe(true);
      deleted = true;
      return result;
    });
    expect(
      (
        await callerForDatabase(staffRouter, "owner", client).updateUserId({
          userId: "A",
          newUserId: "B",
        })
      ).success,
    ).toBe(true);
    expect(deleted).toBe(true);
    const rows = await listPublicStaffAudit(db, { limit: 50 });
    expect(JSON.stringify(rows)).not.toContain("Named character");
    expect(rows.every((row) => row.sourceId === null)).toBe(true);
    expect(rows.find((row) => row.id === "actor")).toMatchObject({
      actorId: null,
      actorName: "Deleted player",
    });
    expect(rows.find((row) => row.id === "target")).toMatchObject({
      targetId: null,
      targetName: "Deleted player",
    });
  });
  it("keeps history on the canonical character through overlapping renames", async () => {
    const db = await getTestDatabase();
    await receipts();
    const client = aroundStatements(db, staffAudit, async (run) => {
      const result = await run();
      expect(
        (
          await callerForDatabase(staffRouter, "owner", db).updateUserId({
            userId: "B",
            newUserId: "C",
          })
        ).success,
      ).toBe(true);
      return result;
    });
    expect(
      (
        await callerForDatabase(staffRouter, "owner", client).updateUserId({
          userId: "A",
          newUserId: "B",
        })
      ).success,
    ).toBe(true);
    expect(
      await listPublicStaffAudit(db, { participantId: "C", limit: 50 }),
    ).toHaveLength(2);
    expect(
      await listPublicStaffAudit(db, { participantId: "B", limit: 50 }),
    ).toHaveLength(0);
    expect(
      (await db.select().from(staffAudit)).every((row) => row.sourceId === "C"),
    ).toBe(true);
  });
  it("rejects a destination retired after the router checks it", async () => {
    const db = await getTestDatabase();
    await receipts();
    const client = aroundStatements(db, staffAudit, async (run) => {
      await retireStoreUserId(db, "B");
      return run();
    });
    expect(
      (
        await callerForDatabase(staffRouter, "owner", client).updateUserId({
          userId: "A",
          newUserId: "B",
        })
      ).success,
    ).toBe(false);
    expect(
      await db.query.userData.findFirst({ where: eq(userData.userId, "A") }),
    ).toBeDefined();
    expect(
      (await db.select().from(staffAudit)).every((row) => row.sourceId === "A"),
    ).toBe(true);
  });
});
