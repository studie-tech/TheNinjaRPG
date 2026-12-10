import { expect, it } from "bun:test";
import type mysql from "mysql2/promise";
import { readMigration, withMigrationSandbox } from "../setup/migrations";
import { describeWithDatabase } from "../setup/testDatabase";

describeWithDatabase("staff audit migration", () => {
  it("tracks existing staff and effective global administrators", async () => {
    await withMigrationSandbox(
      {
        snapshot: "0222",
        baseline: ["UserData", "ForumGrant", "BankTransfers"],
        created: ["StaffAudit"],
      },
      async ({ query }) => {
        const users = [
          ["denied-manage", "USER", false],
          ["denied-purge", "USER", false],
          ["manager", "USER", false],
          ["purger", "USER", false],
          ["mixed", "USER", false],
          ["scoped", "USER", false],
          ["player", "USER", false],
          ["role-staff", "CONTENT", false],
          ["staff-account", "USER", true],
        ];
        for (const [id, role, staffAccount] of users) {
          await query(
            "INSERT INTO UserData (userId, username, gender, role, staffAccount) VALUES (?, ?, 'male', ?, ?)",
            [id, id, role, staffAccount],
          );
        }
        const grants = [
          ["denied-manage", "GLOBAL", ["manage"], ["manage"]],
          ["denied-purge", "GLOBAL", ["purge"], ["purge"]],
          ["manager", "GLOBAL", ["manage"], ["purge"]],
          ["purger", "GLOBAL", ["purge"], ["manage"]],
          ["mixed", "GLOBAL", ["manage", "purge"], ["manage"]],
          ["scoped", "BOARD", ["manage"], []],
        ];
        for (const [id, scope, permissions, denies] of grants)
          await query(
            "INSERT INTO ForumGrant (id, userId, scope, scopeId, permissions, denies) VALUES (?, ?, ?, '*', ?, ?)",
            [id, id, scope, JSON.stringify(permissions), JSON.stringify(denies)],
          );
        await query(await readMigration("0223_nostalgic_dark_phoenix.sql"));
        const [tracked] = await query<mysql.RowDataPacket[]>(
          "SELECT userId FROM UserData WHERE staffAuditTracked = true ORDER BY userId",
        );
        expect(tracked.map((row) => row.userId)).toEqual([
          "manager",
          "mixed",
          "purger",
          "role-staff",
          "staff-account",
        ]);
        const [receipts] = await query<mysql.RowDataPacket[]>(
          "SELECT id FROM StaffAudit",
        );
        expect(receipts).toEqual([]);
      },
    );
  });
});
