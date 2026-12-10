import { expect, it } from "bun:test";
import type mysql from "mysql2/promise";
import { readMigration, withMigrationSandbox } from "../setup/migrations";
import { describeWithDatabase } from "../setup/testDatabase";

describeWithDatabase("staff audit forum backfill", () => {
  it("publishes history only for effective global administrators", async () => {
    await withMigrationSandbox(
      { snapshot: "0221", baseline: ["UserData", "ForumGrant", "StaffAudit"] },
      async ({ query }) => {
        const users = [
          "denied-manage",
          "denied-purge",
          "manager",
          "purger",
          "mixed",
          "scoped",
        ];
        for (const id of users) {
          await query(
            "INSERT INTO UserData (userId, username, gender, staffAuditTracked) VALUES (?, ?, 'male', false)",
            [id, id],
          );
          await query(
            "INSERT INTO StaffAudit (id, correlationId, kind, actorId, actorName, targetName, actorRole, actorStaffAccount, targetStaffAccount, isPublic, changes, assets, privateReason, appliedAt) VALUES (?, ?, 'BANK_TRANSFER', ?, ?, 'Recipient', 'USER', false, false, false, JSON_ARRAY(), JSON_ARRAY(), '', CURRENT_TIMESTAMP(3))",
            [id, id, id, id],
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
        const migration = await readMigration("0221_premium_human_cannonball.sql");
        await query(
          migration.slice(migration.indexOf("-- Delegated forum administrators")),
        );
        const [tracked] = await query<mysql.RowDataPacket[]>(
          "SELECT userId FROM UserData WHERE staffAuditTracked = true ORDER BY userId",
        );
        expect(tracked.map((row) => row.userId)).toEqual([
          "manager",
          "mixed",
          "purger",
        ]);
        const [published] = await query<mysql.RowDataPacket[]>(
          "SELECT actorId FROM StaffAudit WHERE isPublic = true ORDER BY actorId",
        );
        expect(published.map((row) => row.actorId)).toEqual([
          "manager",
          "mixed",
          "purger",
        ]);
      },
    );
  });
});
