import { beforeEach, expect, it } from "bun:test";
import { BLACKSTEEL_CHAPTERS } from "@/drizzle/constants";
import { actionLog, gameAsset, quest } from "@/drizzle/schema";
import { insertQuests } from "../setup/factories";
import { readMigration } from "../setup/migrations";
import {
  describeWithDatabase,
  getTestDatabase,
  resetTables,
  runRawSql,
} from "../setup/testDatabase";

const OWNER = "user_2SBp5J5epcr9DwIiRJX5lg7Scgp";
const migration = await readMigration("0210_aspiring_felicia_hardy.sql");
const attribution = migration
  .slice(migration.indexOf("-- Staff attribution"))
  .split(/;\n/)
  .map((entry) => entry.replace(/^\s*--.*$/gm, "").trim())
  .filter(Boolean);

const ASSET = {
  type: "SCENE_CHARACTER" as const,
  image: "https://ui0arpl8sm.ufs.sh/f/art",
  url: "",
  hidden: true,
  folder: "GeninTrials",
  licenseDetails: "TNR",
};
const LONG_AGO = new Date("2026-01-01T00:00:00Z");

describeWithDatabase("blacksteel release attribution", () => {
  beforeEach(async () => {
    await resetTables(actionLog, gameAsset, quest);
    await insertQuests([{ id: BLACKSTEEL_CHAPTERS[0].questId, name: "The Ledger" }]);
    await (await getTestDatabase()).insert(gameAsset).values([
      // Renamed by the release although it already existed.
      {
        ...ASSET,
        id: "Ujjb0ahNxfBnxR5ieZUkn",
        name: "Archivist Sora",
        createdAt: LONG_AGO,
      },
      // Created by the release.
      { ...ASSET, id: "eZ-4PCxoQExOQkqrdDw4F", name: "Academy Scout" },
      { ...ASSET, id: "1B5XtlPGA7kPhvRYjhsvC", name: "New scene art" },
      // Scene art the release found in place and left alone.
      {
        ...ASSET,
        id: "1TjPakroW5q8m6nylQRcT",
        name: "Old scene art",
        createdAt: LONG_AGO,
      },
    ]);
  });

  it("logs every row the release wrote to the owner, once", async () => {
    for (const statement of [...attribution, ...attribution])
      await runRawSql(statement);
    const logs = await (await getTestDatabase()).select().from(actionLog);
    expect(logs.every((log) => log.userId === OWNER)).toBe(true);
    expect(
      Object.fromEntries(
        logs.map((log) => [log.relatedId ?? log.tableName, log.relatedMsg]),
      ),
    ).toEqual({
      [BLACKSTEEL_CHAPTERS[0].questId]: "Create: The Ledger",
      Ujjb0ahNxfBnxR5ieZUkn: "Update: Archivist Sora",
      "eZ-4PCxoQExOQkqrdDw4F": "Create: Academy Scout",
      "1B5XtlPGA7kPhvRYjhsvC": "Create: New scene art",
      user: "Update: Academy Trials progress",
    });
  });
});
