import { expect, it } from "bun:test";
import { quickPvpRouter } from "@/server/api/routers/quickPvp";
import { planetScaleFixture } from "../../../setup/planetscale";
import { callerForDatabase } from "../../../setup/testDatabase";

for (const expired of ["0", "1"]) {
  it.each([
    ["omitted", undefined],
    ["null", null],
  ] as const)(
    `releases a Quick PvP entry only when its PlanetScale expiry flag is set (${expired}) with %s input`,
    async (_label, input) => {
      const { database, statements } = planetScaleFixture((query) => {
        if (
          query.startsWith("select") &&
          query.includes("NOT (") &&
          !query.includes("quickSeeker")
        )
          return {
            fields: [
              { name: "id", type: "VARCHAR" },
              { name: "createdAt", type: "DATETIME" },
              { name: "expired", type: "INT64" },
            ],
            rows: [["entry", "2026-12-12 12:00:00.000", expired]],
          };
        if (query.startsWith("select")) return {};
        if (query.startsWith("UPDATE")) return { rowsAffected: 1 };
        throw new Error(`Unexpected query: ${query}`);
      });
      const result = await callerForDatabase(quickPvpRouter, "player", database).match(
        input,
      );
      expect(result).toEqual({ inQueue: expired === "0" });
      expect(statements.filter((query) => query.startsWith("UPDATE"))).toHaveLength(
        expired === "1" ? 1 : 0,
      );
    },
  );
}
