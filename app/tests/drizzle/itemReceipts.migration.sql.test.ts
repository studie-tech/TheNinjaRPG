import { expect, it } from "bun:test";
import type mysql from "mysql2/promise";
import { isNewItem } from "@/libs/itemsPage";
import { updateUserItemForJoinFinishedCrafts } from "@/queries/item";
import { readMigration, withMigrationSandbox } from "../setup/migrations";
import { describeWithDatabase, getTestDatabase } from "../setup/testDatabase";

describeWithDatabase("item receipt migration", () => {
  it("keeps running crafts new after completion while available inventory starts seen", async () => {
    await withMigrationSandbox(
      { snapshot: "0220", baseline: ["UserItem"] },
      async ({ query }) => {
        await query("SET time_zone = '+00:00'");
        await query("SET timestamp = UNIX_TIMESTAMP('2026-03-01 00:00:00')");
        await query(
          "INSERT INTO UserItem (id, userId, itemId, craftingFinishedAt) VALUES ('available', 'crafter', 'kit', NULL), ('finished', 'crafter', 'kit', '2026-02-28 23:59:00'), ('running', 'crafter', 'kit', '2026-03-01 00:01:00')",
        );
        await query(await readMigration("0221_salty_trauma.sql"));

        // A visit before completion must not consume the running craft's future receipt.
        const lastVisit = new Date("2026-03-01T00:00:30Z");
        const acknowledgement = updateUserItemForJoinFinishedCrafts(
          await getTestDatabase(),
          "crafter",
          ["finished", "running"],
          new Date("2026-03-01T00:02:00Z"),
        ).toSQL();
        await query(acknowledgement.sql, acknowledgement.params);
        const [rows] = await query<mysql.RowDataPacket[]>(
          "SELECT id, UNIX_TIMESTAMP(receivedAt) * 1000 AS receivedAt, craftingFinishedAt FROM UserItem ORDER BY id",
        );
        expect(
          rows.map((row) => [
            row.id,
            Number(row.receivedAt),
            row.craftingFinishedAt,
            isNewItem(new Date(Number(row.receivedAt)), lastVisit),
          ]),
        ).toEqual([
          ["available", Date.parse("2026-03-01T00:00:00Z"), null, false],
          ["finished", Date.parse("2026-03-01T00:00:00Z"), null, false],
          ["running", Date.parse("2026-03-01T00:01:00Z"), null, true],
        ]);
      },
    );
  });
});
