import { expect, it } from "bun:test";
import type mysql from "mysql2/promise";
import {
  CS_SFX,
  ID_SFX_TRANSFORMATION_BURST,
  ID_SFX_TRANSFORMATION_SURGE,
  TD_SFX,
} from "@/drizzle/constants";
import { readMigration, withMigrationSandbox } from "../setup/migrations";
import { describeWithDatabase } from "../setup/testDatabase";

const ids = [ID_SFX_TRANSFORMATION_BURST, ID_SFX_TRANSFORMATION_SURGE, TD_SFX.heal];
const insert = (await readMigration("0240_dusty_mole_man.sql"))
  .split(/;\n/)
  .find((statement) => ids.every((id) => statement.includes(`'${id}'`)));
if (!insert) throw new Error("Missing game sounds");

describeWithDatabase("Boss transformation and minigame sounds", () => {
  it("provides distinct playable effects and preserves edits when applied again", async () => {
    await withMigrationSandbox(
      { snapshot: "0232", baseline: ["GameAsset"] },
      async ({ query }) => {
        const select = "SELECT id, name, type, url, hidden FROM GameAsset ORDER BY id";
        await query(insert);
        const [rows] = await query<mysql.RowDataPacket[]>(select);
        expect(rows.map((row) => row.id)).toEqual(ids);
        expect(new Set(rows.map((row) => row.url)).size).toBe(ids.length);
        expect(CS_SFX.heal).toBe(TD_SFX.heal);
        expect(rows.find((row) => row.id === CS_SFX.heal)?.url).toBe(
          "https://uploadthing.b-cdn.net/f/Hzww9EQvYURJZOF1zZCaYQrBIUTu69nkMxWmS4ah0O7LVCp8",
        );
        for (const row of rows) {
          expect(row.type).toBe("SFX");
          expect(row.hidden).toBe(0);
          expect(row.url).toMatch(/^https:\/\/uploadthing\.b-cdn\.net\/f\/[\w-]+$/);
        }

        await query("UPDATE GameAsset SET url = ? WHERE id = ?", [
          "staff-sound",
          ids[0],
        ]);
        await query("UPDATE GameAsset SET name = ?, type = 'ANIMATION' WHERE id = ?", [
          "Staff animation",
          ids[1],
        ]);
        const [edited] = await query<mysql.RowDataPacket[]>(select);
        await query(insert);
        const [updated] = await query<mysql.RowDataPacket[]>(select);
        expect(updated).toEqual(edited);
      },
    );
  });
});
