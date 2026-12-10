import { expect, it } from "bun:test";
import type mysql from "mysql2/promise";
import { readMigration, withMigrationSandbox } from "../setup/migrations";
import { describeWithDatabase } from "../setup/testDatabase";

describeWithDatabase("staff audit schema cleanup", () => {
  it("retains committed facts and completed transfers in the existing models", async () => {
    await withMigrationSandbox(
      {
        snapshot: "0223",
        baseline: ["ActionLog", "StaffAudit", "BankTransfers", "UserData"],
      },
      async ({ query }) => {
        await query(
          "CREATE INDEX UserData_staffAuditTracked_idx ON UserData (staffAuditTracked)",
        );
        await query(
          "INSERT INTO UserData (userId, username, gender, role, staffAuditTracked) VALUES ('staff', 'Staff', 'male', 'OWNER', true)",
        );
        await query(
          "INSERT INTO ActionLog (id, userId, changes) VALUES ('existing', 'staff', JSON_ARRAY('Retained existing entry'))",
        );
        await query(`INSERT INTO StaffAudit
          (id, correlationId, kind, actorId, targetId, actorName, targetName, actorRole,
           actorStaffAccount, targetStaffAccount, isPublic, changes, assets, privateReason, appliedAt)
          VALUES ('completed', 'operation', 'BANK_TRANSFER', 'staff', 'player', 'Staff', 'Player', 'OWNER',
           true, false, true, JSON_ARRAY(JSON_OBJECT('field', 'bank', 'before', 100, 'after', 90)),
           JSON_ARRAY(), 'Retained private evidence', '2026-12-10 12:00:00.123'),
          ('pending', 'pending', 'BANK_TRANSFER', 'staff', 'player', 'Staff', 'Player', 'OWNER',
           true, false, true, JSON_ARRAY(), JSON_ARRAY(), '', NULL)`);
        await query(`INSERT INTO BankTransfers (senderId, receiverId, amount, receiptId, completedAt)
          VALUES ('staff', 'player', 100, NULL, NULL),
          ('staff', 'player', 10, 'completed', '2026-12-10 12:00:00.123'),
          ('staff', 'player', 30, 'pending', NULL)`);

        const migration = await readMigration("0224_overrated_banshee.sql");
        // Archival can be retried before the destructive schema statements are applied.
        const archive = migration.slice(0, migration.indexOf("DELETE FROM"));
        await query(archive);
        await query(migration);

        const [logs] = await query<mysql.RowDataPacket[]>(
          "SELECT userId, relatedId, DATE_FORMAT(createdAt, '%Y-%m-%d %H:%i:%s.%f') AS recordedAt, changes FROM ActionLog ORDER BY id",
        );
        expect(logs).toHaveLength(2);
        const archived = logs.find((row) => row.relatedId === "player")!;
        expect(archived.userId).toBe("staff");
        expect(archived.recordedAt).toBe("2026-12-10 12:00:00.123000");
        const payload =
          typeof archived.changes === "string"
            ? JSON.parse(archived.changes)
            : archived.changes;
        expect(payload.staffAudit).toMatchObject({
          id: "completed",
          correlationId: "operation",
          kind: "BANK_TRANSFER",
          actorId: "staff",
          targetId: "player",
          privateReason: "Retained private evidence",
          changes: [{ field: "bank", before: 100, after: 90 }],
          assets: [],
        });
        const [transfers] = await query<mysql.RowDataPacket[]>(
          "SELECT amount FROM BankTransfers ORDER BY amount",
        );
        expect(transfers.map((row) => Number(row.amount))).toEqual([10, 100]);
        const [userColumns] = await query<mysql.RowDataPacket[]>(
          "SHOW COLUMNS FROM UserData",
        );
        expect(userColumns.map((row) => row.Field)).not.toContain("staffAuditTracked");
        const [bankColumns] = await query<mysql.RowDataPacket[]>(
          "SHOW COLUMNS FROM BankTransfers",
        );
        expect(bankColumns.map((row) => row.Field)).not.toContain("receiptId");
        expect(bankColumns.map((row) => row.Field)).not.toContain("completedAt");
        await expect(query("SELECT id FROM StaffAudit")).rejects.toThrow();
      },
    );
  }, 30_000);
});
