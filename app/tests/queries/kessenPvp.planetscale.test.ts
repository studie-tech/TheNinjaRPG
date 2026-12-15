import { expect, it } from "bun:test";
import {
  listActiveKessenMatchesForPlayers,
  listTournamentDuels,
} from "@/queries/kessenPvp";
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
