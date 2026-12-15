import { expect, it } from "bun:test";
import { admitKessenMatch, updateKessenMatchForTurn } from "@/queries/kessen";
import {
  listActiveKessenMatchesForPlayers,
  listTournamentDuels,
} from "@/queries/kessenPvp";
import type { KessenStoredMatch } from "@/validators/kessen";
import { planetScaleFixture } from "../setup/planetscale";

it("decodes tournament admission flags from PlanetScale INT64 values", async () => {
  const { database } = planetScaleFixture(() => ({
    fields: [
      { name: "id", type: "VARCHAR" },
      { name: "userId", type: "VARCHAR" },
      { name: "opponentId", type: "VARCHAR" },
      { name: "status", type: "VARCHAR" },
      { name: "turnDeadline", type: "DATETIME" },
      { name: "engineVersion", type: "INT32" },
      { name: "launchPending", type: "INT64" },
      { name: "winner", type: "VARCHAR" },
    ],
    rows: [
      ["admitted", "player", "opponent", "ACTIVE", null, "1", "0", null],
      ["candidate", "player", "opponent", "ACTIVE", null, "1", "1", null],
    ],
  }));

  const matches = await listTournamentDuels(database, ["admitted", "candidate"]);
  expect(matches.map(({ launchPending }) => launchPending)).toEqual([0, 1]);
});

it("decodes active-match admission flags from PlanetScale INT64 values", async () => {
  const { database } = planetScaleFixture(() => ({
    fields: [
      { name: "id", type: "VARCHAR" },
      { name: "kind", type: "VARCHAR" },
      { name: "userId", type: "VARCHAR" },
      { name: "opponentId", type: "VARCHAR" },
      { name: "turnDeadline", type: "DATETIME" },
      { name: "launchPending", type: "INT64" },
      { name: "standing", type: "VARCHAR" },
    ],
    rows: [
      ["admitted", "FRIENDLY", "player", "opponent", null, "0", null],
      ["candidate", "FRIENDLY", "player", "opponent", null, "1", null],
    ],
  }));

  const matches = await listActiveKessenMatchesForPlayers(database, ["player"]);
  expect(matches.map(({ launchPending }) => launchPending)).toEqual([0, 1]);
});

it("encodes atomic turn marker preservation and versioned admission through PlanetScale", async () => {
  const { database, statements } = planetScaleFixture(() => ({ rowsAffected: 1 }));
  const match = { id: "candidate", version: 2 };
  const now = new Date("2026-01-01T00:00:00.000Z");
  const state = {
    launchPending: true,
    result: null,
    plays: [1, 0],
  } as unknown as KessenStoredMatch;
  expect(
    (await updateKessenMatchForTurn(database, match, { state, now })).rowsAffected,
  ).toBe(1);
  expect((await admitKessenMatch(database, match, now)).rowsAffected).toBe(1);
  expect(statements[0]).toContain("JSON_MERGE_PATCH(");
  expect(statements[0]).toContain("JSON_OBJECT('launchPending', JSON_EXTRACT(");
  expect(statements[0]).toContain('\\"launchPending\\":true');
  expect(statements[1]).toContain("JSON_REMOVE(");
  expect(statements[1]).toContain("`KessenMatch`.`version` = 2");
  expect(statements[1]).toContain("`KessenMatch`.`turnDeadline` >");
});
