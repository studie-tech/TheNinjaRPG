import { expect, it } from "bun:test";
import {
  listWarForLoadKageDefense,
  selectVillageForMaintainKageDefenses,
} from "@/queries/kageDefense";
import { planetScaleFixture } from "../setup/planetscale";

const startedAt = "2026-01-01 00:00:00";
const endedAt = "2026-01-02 00:00:00";

it("decodes PlanetScale INT64 pause flags without treating ended wars as active", async () => {
  const { database } = planetScaleFixture(() => ({
    fields: [
      { name: "startedAt", type: "DATETIME" },
      { name: "endedAt", type: "DATETIME" },
      { name: "paused", type: "INT64" },
    ],
    rows: [
      [startedAt, endedAt, "0"],
      [startedAt, null, "0"],
      [startedAt, null, "1"],
    ],
  }));

  const wars = await listWarForLoadKageDefense(database, "village");
  expect(wars.map(({ paused }) => paused)).toEqual([false, false, true]);
});

it("decodes PlanetScale INT64 match and war flags independently for Kage maintenance", async () => {
  const { database } = planetScaleFixture(() => ({
    fields: [
      { name: "id", type: "VARCHAR" },
      { name: "kageId", type: "VARCHAR" },
      { name: "leaderUpdatedAt", type: "DATETIME" },
      { name: "version", type: "INT32" },
      { name: "state", type: "JSON" },
      { name: "hasMatches", type: "INT64" },
      { name: "hasWar", type: "INT64" },
    ],
    rows: [
      ["idle", "a", startedAt, "1", null, "0", "0"],
      ["matches", "b", startedAt, "1", null, "1", "0"],
      ["war", "c", startedAt, "1", null, "0", "1"],
    ],
  }));

  const villages = await selectVillageForMaintainKageDefenses(
    database,
    ["QUEUED", "SCHEDULED", "STARTING", "BATTLE"],
    new Date("2026-01-03T00:00:00Z"),
  );
  expect(villages.map(({ hasMatches, hasWar }) => [hasMatches, hasWar])).toEqual([
    [false, false],
    [true, false],
    [false, true],
  ]);
});
