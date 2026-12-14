/** Clan tournament brackets close to entrants at their start, and no match is decided before. */
import { afterEach, beforeEach, expect, it, vi } from "bun:test";
import { eq } from "drizzle-orm";
import {
  clan,
  gameSetting,
  tournament,
  tournamentMatch,
  userData,
} from "@/drizzle/schema";
import { Pusher } from "@/libs/pusher";
import { tournamentRouter } from "@/server/api/routers/tournament";
import { ObjectiveReward } from "@/validators/rewards";
import { insertClans, insertUsers } from "../../../../setup/factories";
import { beforeStatements } from "../../../../setup/statements";
import {
  callerFor,
  callerForDatabase,
  describeWithDatabase,
  getTestDatabase,
  resetTables,
} from "../../../../setup/testDatabase";

const TOURNAMENT_ID = "clan";
const HOUR = 3_600_000;

const insertTournament = async (
  values: { status?: "OPEN" | "IN_PROGRESS"; startedAt?: Date } = {},
) => {
  const startedAt = values.startedAt ?? new Date(Date.now() + HOUR);
  await (await getTestDatabase()).insert(tournament).values({
    id: TOURNAMENT_ID,
    name: "Clan cup",
    image: "",
    description: "",
    type: "CLAN",
    status: values.status ?? "OPEN",
    startedAt,
    roundStartedAt: startedAt,
    rewards: ObjectiveReward.parse({}),
  });
};

const insertMatch = async (startedAt: Date) =>
  (await getTestDatabase()).insert(tournamentMatch).values({
    id: "match",
    tournamentId: TOURNAMENT_ID,
    round: 1,
    match: 1,
    userId1: "first",
    startedAt,
  });

const readMatches = async () =>
  (await getTestDatabase()).query.tournamentMatch.findMany({
    where: eq(tournamentMatch.tournamentId, TOURNAMENT_ID),
  });

describeWithDatabase("clan tournament entry", () => {
  beforeEach(async () => {
    await resetTables(clan, gameSetting, tournament, tournamentMatch, userData);
    await insertUsers([
      { userId: "first", username: "first", clanId: "clan", status: "AWAKE" },
      { userId: "second", username: "second", clanId: "clan", status: "AWAKE" },
    ]);
    await insertClans([
      { id: "clan", name: "Clan", villageId: "village", leaderId: "first", bank: 0 },
    ]);
    vi.spyOn(Pusher.prototype, "trigger").mockResolvedValue(undefined);
  });
  afterEach(() => vi.restoreAllMocks());

  it("seats entrants while the tournament is open", async () => {
    await insertTournament();
    const first = await (await callerFor(tournamentRouter, "first")).joinTournament({
      tournamentId: TOURNAMENT_ID,
    });
    const second = await (await callerFor(tournamentRouter, "second")).joinTournament({
      tournamentId: TOURNAMENT_ID,
    });
    expect([first.success, second.success]).toEqual([true, true]);
    expect(await readMatches()).toEqual([
      expect.objectContaining({
        round: 1,
        match: 1,
        state: "WAITING",
        userId1: "first",
        userId2: "second",
        winnerId: null,
      }),
    ]);
  });

  it.each([
    { status: "IN_PROGRESS" as const, startedAt: new Date(Date.now() - HOUR) },
    { status: "OPEN" as const, startedAt: new Date(Date.now() - HOUR) },
  ])(
    "refuses new entrants once the bracket is $status past its start",
    async (values) => {
      await insertTournament(values);
      const result = await (await callerFor(tournamentRouter, "first")).joinTournament({
        tournamentId: TOURNAMENT_ID,
      });
      expect(result).toMatchObject({ success: false });
      expect(await readMatches()).toEqual([]);
    },
  );

  it("refuses to claim a bye in a bracket that started", async () => {
    const startedAt = new Date(Date.now() - HOUR);
    await insertTournament({ status: "IN_PROGRESS", startedAt });
    await insertMatch(startedAt);
    const result = await (await callerFor(tournamentRouter, "second")).joinTournament({
      tournamentId: TOURNAMENT_ID,
    });
    expect(result).toMatchObject({ success: false });
    expect(await readMatches()).toEqual([
      expect.objectContaining({ userId1: "first", userId2: null }),
    ]);
  });

  it.each([
    ["a new match", false],
    ["an open slot", true],
  ])(
    "does not seat %s when the tournament starts before the write",
    async (_, hasSlot) => {
      await insertTournament();
      if (hasSlot) await insertMatch(new Date(Date.now() + HOUR));
      const db = await getTestDatabase();
      const raced = beforeStatements(db, tournamentMatch, [
        async () => {
          await db
            .update(tournament)
            .set({ status: "IN_PROGRESS" })
            .where(eq(tournament.id, TOURNAMENT_ID));
        },
      ]);
      const result = await callerForDatabase(
        tournamentRouter,
        "second",
        raced,
      ).joinTournament({ tournamentId: TOURNAMENT_ID });
      expect(result).toMatchObject({ success: false });
      expect((await readMatches()).some((match) => match.userId2 === "second")).toBe(
        false,
      );
      expect((await readMatches()).some((match) => match.userId1 === "second")).toBe(
        false,
      );
    },
  );

  it("seats a new entrant beside a decided match rather than in it", async () => {
    const startedAt = new Date(Date.now() + HOUR);
    await insertTournament({ startedAt });
    await insertMatch(startedAt);
    await (await getTestDatabase())
      .update(tournamentMatch)
      .set({ winnerId: "first", state: "NO_SHOW" })
      .where(eq(tournamentMatch.id, "match"));
    const result = await (await callerFor(tournamentRouter, "second")).joinTournament({
      tournamentId: TOURNAMENT_ID,
    });
    expect(result).toMatchObject({ success: true });
    expect(await readMatches()).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ id: "match", userId2: null }),
        expect.objectContaining({ match: 2, userId1: "second", userId2: null }),
      ]),
    );
  });

  it("does not award a bye once an opponent is seated after the match was read", async () => {
    const startedAt = new Date(Date.now() - HOUR);
    await insertTournament({ status: "IN_PROGRESS", startedAt });
    await insertMatch(startedAt);
    const db = await getTestDatabase();
    const raced = beforeStatements(
      db,
      tournamentMatch,
      [
        async () => {
          await db
            .update(tournamentMatch)
            .set({ userId2: "second" })
            .where(eq(tournamentMatch.id, "match"));
        },
      ],
      { when: (values) => values.state === "NO_SHOW" },
    );
    const result = await callerForDatabase(tournamentRouter, "first", raced).joinMatch({
      matchId: "match",
      tournamentId: TOURNAMENT_ID,
    });
    expect(result).toMatchObject({ success: false });
    expect(await readMatches()).toEqual([
      expect.objectContaining({ userId2: "second", winnerId: null, state: "WAITING" }),
    ]);
  });

  it("does not award a bye before the tournament starts", async () => {
    const startedAt = new Date(Date.now() + HOUR);
    await insertTournament({ startedAt });
    await insertMatch(startedAt);
    const result = await (await callerFor(tournamentRouter, "first")).joinMatch({
      matchId: "match",
      tournamentId: TOURNAMENT_ID,
    });
    expect(result).toMatchObject({ success: false });
    expect(await readMatches()).toEqual([
      expect.objectContaining({ winnerId: null, state: "WAITING" }),
    ]);
  });
});
