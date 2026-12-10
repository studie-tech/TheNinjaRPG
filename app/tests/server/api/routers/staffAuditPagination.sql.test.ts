import { afterEach, beforeEach, expect, it, vi } from "bun:test";
import { eq } from "drizzle-orm";
import { staffAudit, storeUserIdAlias, userData } from "@/drizzle/schema";
import { updateUserDataForUpdateUserId } from "@/queries/staff";
import { listPublicStaffAudit, unlinkStaffAuditUser } from "@/queries/staffAudit";
import { staffAuditRouter } from "@/server/api/routers/staffAudit";
import { staffAuditAssetsSchema } from "@/validators/staffAudit";
import { insertUsers } from "../../../setup/factories";
import { stubRateLimitTransport } from "../../../setup/rateLimit";
import { beforeStatements } from "../../../setup/statements";
import {
  describeWithDatabase,
  getTestDatabase,
  recordQueries,
  resetTables,
  runRawSql,
} from "../../../setup/testDatabase";

describeWithDatabase("public staff audit receipt pagination", () => {
  afterEach(() => vi.restoreAllMocks());
  beforeEach(async () => {
    stubRateLimitTransport();
    await resetTables(staffAudit, storeUserIdAlias, userData);
    await insertUsers([
      { userId: "staff", username: "StaffMember", role: "OWNER" },
      { userId: "player", username: "Player" },
      { userId: "other", username: "Other" },
    ]);
  });

  it("pages complete owned-copy receipts through selective participant filters", async () => {
    const db = await getTestDatabase();
    const assets = staffAuditAssetsSchema.parse(
      Array.from({ length: 2000 }, (_, index) => ({
        type: "item",
        operation: "remove",
        definitionId: "stack-definition",
        name: "Inventory stack with individually recorded owned copies",
        instanceId: `merged-copy-${String(index).padStart(6, "0")}`,
        sourceInstanceId: "merged-source-copy",
        quantity: 1,
        quantityBefore: 1,
        quantityAfter: 0,
      })),
    );
    await db.insert(staffAudit).values([
      { ...receipt, id: "receipt-z", assets },
      { ...receipt, id: "receipt-a", actorId: "player" },
      ...Array.from({ length: 500 }, (_, index) => ({
        ...receipt,
        id: `unrelated-${String(index).padStart(6, "0")}`,
        actorId: "other",
        targetId: "other",
      })),
    ]);
    await runRawSql("ANALYZE TABLE StaffAudit");
    const caller = staffAuditRouter.createCaller({
      drizzle: db,
      userId: "staff",
      userIp: "127.0.0.1",
    } as never);
    const filters = {
      participantId: "staff",
      kind: "ITEM_MERGE" as const,
      startDate: "2026-12-08",
      endDate: "2026-12-08",
    };
    const complete = await caller.getEvents({ ...filters, limit: 20 });
    expect(complete.data.map((row) => row.id)).toEqual(["receipt-z", "receipt-a"]);
    expect(complete.data[0]?.assets).toEqual(assets);
    expect(complete.nextCursor).toBeNull();
    expect(JSON.stringify(complete)).not.toContain("private security evidence");
    expect(Object.keys(complete.data[0]!)).not.toContain("privateReason");
    const first = await caller.getEvents({ ...filters, limit: 1 });
    expect(first.data.map((row) => row.id)).toEqual(["receipt-z"]);
    expect(first.nextCursor).toEqual({
      at: "2026-12-08T23:59:59.000Z",
      id: "receipt-z",
    });
    const next = await caller.getEvents({
      ...filters,
      limit: 1,
      cursor: first.nextCursor,
    });
    expect(next.data.map((row) => row.id)).toEqual(["receipt-a"]);
    expect(next.nextCursor).toBeNull();
    expect(
      (await caller.getEvents({ ...filters, search: "merged-copy-001999" })).data.map(
        (row) => row.id,
      ),
    ).toEqual(["receipt-z"]);
    expect(
      (
        await caller.getEvents({
          ...filters,
          startDate: "2026-12-09",
          endDate: "2026-12-09",
        })
      ).data,
    ).toEqual([]);
  });
  it.each(["rename", "delete", "private", "pending"] as const)(
    "reads current publication and identity after a %s between page and payload reads",
    async (change) => {
      const db = await getTestDatabase();
      await db.insert(staffAudit).values([
        { ...receipt, id: "receipt-z" },
        { ...receipt, id: "receipt-a" },
      ]);
      const client = beforeStatements(
        db,
        staffAudit,
        [
          () => undefined,
          async () => {
            if (change === "rename") {
              await updateUserDataForUpdateUserId(db, {
                userId: "staff",
                newUserId: "renamed",
              });
            } else if (change === "delete") {
              await unlinkStaffAuditUser(db, "staff");
              await db.delete(userData).where(eq(userData.userId, "staff"));
            } else {
              await db
                .update(staffAudit)
                .set(change === "private" ? { isPublic: false } : { appliedAt: null });
            }
          },
        ],
        { operations: ["select"] },
      );
      const rows = await listPublicStaffAudit(client, {
        participantId: "staff",
        limit: 1,
      });
      if (change === "private" || change === "pending") {
        expect(rows).toEqual([]);
        return;
      }
      expect(rows.map((row) => row.id)).toEqual(["receipt-z", "receipt-a"]);
      expect(
        rows.every((row) => row.actorId === (change === "rename" ? "renamed" : null)),
      ).toBe(true);
      expect(
        rows.every((row) => row.targetId === (change === "rename" ? "renamed" : null)),
      ).toBe(true);
      if (change === "delete")
        expect(rows.every((row) => row.actorName === "Deleted player")).toBe(true);
      expect(JSON.stringify(rows)).not.toContain("private security evidence");
    },
  );

  it("does not load payloads when the filtered page is empty", async () => {
    const db = await getTestDatabase();
    await db.insert(staffAudit).values({ ...receipt, id: "receipt" });
    const read = await recordQueries(() =>
      listPublicStaffAudit(db, { participantId: "missing", limit: 20 }),
    );
    expect(read.result).toEqual([]);
    expect(read.statements).toHaveLength(1);
  });
});

const receipt = {
  correlationId: "merged-stack",
  kind: "ITEM_MERGE",
  actorId: "staff",
  targetId: "staff",
  actorName: "StaffMember",
  targetName: "StaffMember",
  actorRole: "OWNER" as const,
  targetRole: "OWNER" as const,
  actorStaffAccount: false,
  targetStaffAccount: false,
  isPublic: true,
  changes: [],
  assets: [],
  privateReason: "private security evidence",
  appliedAt: new Date("2026-12-08T23:59:59.000Z"),
};
