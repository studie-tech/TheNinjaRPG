/**
 * Database access for tournament; authorization and transaction scopes stay in callers.
 */
import { and, eq, ne, type SQL } from "drizzle-orm";
import type { TournamentMatch } from "@/drizzle/schema";
import { tournament, tournamentMatch, tournamentRecord } from "@/drizzle/schema";
import { actionReadinessSqlSet } from "@/queries/actionReadiness";
import { withoutActivityReservation } from "@/queries/activityReservation";
import { nextSnapshotSql } from "@/queries/concurrency";
import type { DrizzleClient } from "@/server/db";
import type { ActionReadinessWrite } from "@/server/utils/actionReadiness";

const matchUsers = {
  user1: { columns: { userId: true, username: true, avatar: true } },
  user2: { columns: { userId: true, username: true, avatar: true } },
} as const;

/**
 * Fetches a tournament from the database.
 * @param {DrizzleClient} client - The Drizzle client used to query the database.
 * @param {string} tournamentId - The ID of the tournament to fetch.
 * @returns The tournament and matches, or undefined if missing or completed.
 */
export const fetchTournament = async (client: DrizzleClient, tournamentId: string) => {
  return findTournamentWithMatches(
    client,
    and(eq(tournament.id, tournamentId), ne(tournament.status, "COMPLETED")),
  );
};

/** Load a tournament and ordered match/player data, including completed tournaments needed by synchronization. */
export const fetchTournamentForSync = async (
  client: DrizzleClient,
  tournamentId: string,
) => {
  return findTournamentWithMatches(client, eq(tournament.id, tournamentId));
};

/** Build the tournament read with its matches in bracket order and their players. */
const findTournamentWithMatches = (client: DrizzleClient, where: SQL | undefined) =>
  client.query.tournament.findFirst({
    where,
    with: {
      matches: {
        with: matchUsers,
        orderBy: (table, { asc }) => [asc(table.match)],
      },
    },
  });

/** Load a tournament record by its record ID; a missing record yields undefined. */
export const fetchTournamentRecord = async (
  client: DrizzleClient,
  tournamentId: string,
) => {
  return client.query.tournamentRecord.findFirst({
    where: eq(tournamentRecord.id, tournamentId),
  });
};

/**
 * Fetches a tournament match from the database.
 *
 * @param {DrizzleClient} client - The Drizzle client used to query the database.
 * @param {string} matchId - The ID of the match to fetch.
 * @returns {Promise<TournamentMatch | undefined>} - A promise that resolves to the fetched match, or undefined if not found.
 */
export const fetchMatch = async (client: DrizzleClient, matchId: string) => {
  return client.query.tournamentMatch.findFirst({
    where: eq(tournamentMatch.id, matchId),
    with: matchUsers,
  });
};

import { exists, gt, gte, inArray, isNull, or, sql } from "drizzle-orm";
import { nanoid } from "nanoid";

import { clan, userData } from "@/drizzle/schema";

/** Build the `clan` bank debit for `createTournament`, guarded by the bank covering the prize. */
export const updateClanForCreateTournament = (
  client: Pick<DrizzleClient, "update">,
  clanData: { id: string },
  prize: number,
) =>
  client
    .update(clan)
    .set({ bank: sql`${clan.bank} - ${prize}` })
    .where(and(eq(clan.id, clanData.id), gte(clan.bank, prize)));

/** Build the `tournament` insert for `createTournament`. */
export const insertTournamentForCreateTournament = (
  client: Pick<DrizzleClient, "insert">,
  input: import("@/validators/tournament").TournamentCreateSchema,
) => client.insert(tournament).values(input);

/** A tournament that still accepts entrants: open and before its start time. */
const tournamentAcceptsEntrants = (tournamentId: string, now: Date) =>
  and(
    eq(tournament.id, tournamentId),
    eq(tournament.status, "OPEN"),
    gt(tournament.startedAt, now),
  );

/**
 * Build the `tournamentMatch` update for `joinTournament`, claiming `userId2` only while it
 * is still empty, the match is undecided and the tournament still accepts entrants.
 */
export const updateTournamentMatchForJoinTournament = (
  client: Pick<DrizzleClient, "update" | "select">,
  user: { userId: string },
  availableMatch: { id: string; tournamentId: string },
  now: Date,
) =>
  client
    .update(tournamentMatch)
    .set({ userId2: user.userId })
    .where(
      and(
        eq(tournamentMatch.id, availableMatch.id),
        isNull(tournamentMatch.userId2),
        isNull(tournamentMatch.winnerId),
        exists(
          client
            .select({ id: tournament.id })
            .from(tournament)
            .where(tournamentAcceptsEntrants(availableMatch.tournamentId, now)),
        ),
      ),
    );

/**
 * Build the `tournamentMatch` insert for `joinTournament`, seating the user in a new
 * first-round match only while the tournament still accepts entrants.
 */
export const insertTournamentMatchForJoinTournament = (
  client: Pick<DrizzleClient, "insert" | "select">,
  input: { tournamentId: string },
  tournamentData: { matches: unknown[] },
  user: { userId: string },
  now: Date,
) =>
  client.insert(tournamentMatch).select(
    // Every column in table order, as the insert names them all
    client
      .select({
        id: sql<string>`${nanoid()}`.as("id"),
        tournamentId: tournament.id,
        round: tournament.round,
        match: sql<number>`${tournamentData.matches.length + 1}`.as("match"),
        state: sql<"WAITING">`'WAITING'`.as("state"),
        winnerId: sql<null>`NULL`.as("winnerId"),
        battleId: sql<null>`NULL`.as("battleId"),
        userId1: sql<string>`${user.userId}`.as("userId1"),
        userId2: sql<null>`NULL`.as("userId2"),
        createdAt: sql<Date>`CURRENT_TIMESTAMP(3)`.as("createdAt"),
        startedAt: tournament.startedAt,
      })
      .from(tournament)
      .where(tournamentAcceptsEntrants(input.tournamentId, now)),
  );

/** Reset scheduled participants while claiming any actor recovery atomically and preserving live dungeon reservations. */
export const updateUserDataForJoinMatch = (
  client: Pick<DrizzleClient, "update" | "execute">,
  matchData: { userId1: string; userId2: null | string },
  actorId?: string,
  readiness?: ActionReadinessWrite,
) =>
  readiness?.where && actorId
    ? client.execute(sql`
  UPDATE ${userData} LEFT JOIN ${userData} AS opponent
    ON opponent.userId = ${matchData.userId1 === actorId ? matchData.userId2 : matchData.userId1}
      AND ${withoutActivityReservation(sql`opponent.userId`)}
  SET ${actionReadinessSqlSet(readiness, ["status", "curHealth"])}
    ${userData.status} = 'AWAKE',
    ${userData.curHealth} = ${readiness.set.curHealth ?? sql`GREATEST(1, ${userData.curHealth})`},
    ${userData.updatedAt} = ${nextSnapshotSql(userData.updatedAt)},
    opponent.status = 'AWAKE',
    opponent.curHealth = CASE WHEN opponent.curHealth < 0 THEN 1 ELSE opponent.curHealth END,
    opponent.updatedAt = NOW(3)
  WHERE ${userData.userId} = ${actorId} AND ${readiness.where}
    AND ${withoutActivityReservation()}
`)
    : client
        .update(userData)
        .set({
          status: "AWAKE",
          curHealth: sql`CASE WHEN ${userData.curHealth} < 0 THEN 1 ELSE ${userData.curHealth} END`,
        })
        .where(
          and(
            inArray(userData.userId, [
              matchData.userId1 ?? "",
              matchData.userId2 ?? "",
            ]),
            withoutActivityReservation(),
          ),
        );

/** Build deletion of all matches in a tournament. */
export const deleteTournamentMatches = (
  client: Pick<DrizzleClient, "delete">,
  tournamentId: string,
) =>
  client.delete(tournamentMatch).where(eq(tournamentMatch.tournamentId, tournamentId));

/** Build the `tournament` deletion for `cleanupCompletedTournament`, using predicates on `id` and `status`. */
export const deleteTournamentForCleanupCompletedTournament = (
  client: Pick<DrizzleClient, "delete">,
  tournamentId: string,
) =>
  client
    .delete(tournament)
    .where(and(eq(tournament.id, tournamentId), eq(tournament.status, "COMPLETED")));

/**
 * Build the `tournamentMatch` update for `setMatchWinner`, setting `winnerId` and
 * `state`, using predicates on `id`, `userId1`, `userId2`. A bye (`isBye`) is awarded
 * only while the match still has no opponent, so an entrant seated after the match was
 * read is never skipped.
 */
export const updateTournamentMatchForSetMatchWinner = (
  client: Pick<DrizzleClient, "update">,
  winnerId: string,
  state: "WAITING" | "PLAYED" | "NO_SHOW",
  matchId: string,
  isBye = false,
) =>
  client
    .update(tournamentMatch)
    .set({ winnerId, state })
    .where(
      and(
        eq(tournamentMatch.id, matchId),
        or(
          eq(tournamentMatch.userId1, winnerId),
          eq(tournamentMatch.userId2, winnerId),
        ),
        // A genuine bye needs no battle; a rejected two-player admission is not a forfeit.
        isBye
          ? isNull(tournamentMatch.userId2)
          : state === "NO_SHOW"
            ? or(
                isNull(tournamentMatch.userId2),
                and(
                  withoutActivityReservation(tournamentMatch.userId1),
                  withoutActivityReservation(tournamentMatch.userId2),
                ),
              )
            : undefined,
      ),
    );

/**
 * Build the `tournament` update for `promoteOpenTournamentIfStarted`, setting
 * `status`, using predicates on `id` and `status`.
 */
export const updateTournamentForPromoteOpenTournamentIfStarted = (
  client: Pick<DrizzleClient, "update">,
  tournamentId: string,
) =>
  client
    .update(tournament)
    .set({ status: "IN_PROGRESS" })
    .where(and(eq(tournament.id, tournamentId), eq(tournament.status, "OPEN")));

/**
 * Build the `tournament` update for `tryAdvanceTournamentRoundOrWait`, setting `round`
 * and `roundStartedAt`, including predicates on `id`, `status`, `round`.
 */
export const updateTournamentForTryAdvanceTournamentRoundOrWait = (
  client: Pick<DrizzleClient, "update">,
  currentData: { round: number; roundStartedAt: Date },
  nextRoundStartedAt: Date,
  tournamentId: string,
) =>
  client
    .update(tournament)
    .set({ round: currentData.round + 1, roundStartedAt: nextRoundStartedAt })
    .where(
      and(
        eq(tournament.id, tournamentId),
        eq(tournament.status, "IN_PROGRESS"),
        eq(tournament.round, currentData.round),
        eq(tournament.roundStartedAt, currentData.roundStartedAt),
      ),
    );

/** Build the `tournamentMatch` insert for `tryAdvanceTournamentRoundOrWait`. */
export const insertTournamentMatchForTryAdvanceTournamentRoundOrWait = (
  client: Pick<DrizzleClient, "insert">,
  nextRoundMatches: import("@/drizzle/schema").TournamentMatch[],
) => client.insert(tournamentMatch).values(nextRoundMatches);

/** Build the `tournamentRecord` insert for `finalizeTournamentAndPayWinner`. */
export const insertTournamentRecordForFinalizeTournamentAndPayWinner = (
  client: Pick<DrizzleClient, "insert">,
  tournamentId: string,
  currentData: {
    name: string;
    image: string;
    description: string;
    round: number;
    type: "EVENT" | "CLAN";
    rewards: import("@/validators/rewards").ObjectiveRewardType;
    startedAt: Date;
  },
) =>
  client.insert(tournamentRecord).values({
    id: tournamentId,
    name: currentData.name,
    image: currentData.image,
    description: currentData.description,
    round: currentData.round,
    type: currentData.type,
    rewards: currentData.rewards,
    startedAt: currentData.startedAt,
    winnerId: null,
  });

/**
 * Build the `tournament` update for `finalizeTournamentAndPayWinner`, setting
 * `status`, including predicates on `id`, `status`, `round`.
 */
export const updateTournamentForFinalizeTournamentAndPayWinner = (
  client: Pick<DrizzleClient, "update">,
  tournamentId: string,
  currentData: { round: number; roundStartedAt: Date },
) =>
  client
    .update(tournament)
    .set({ status: "COMPLETED" })
    .where(
      and(
        eq(tournament.id, tournamentId),
        eq(tournament.status, "IN_PROGRESS"),
        eq(tournament.round, currentData.round),
        eq(tournament.roundStartedAt, currentData.roundStartedAt),
      ),
    );

/** Build the `tournamentRecord` deletion for `finalizeTournamentAndPayWinner`, using predicates on `id` and `winnerId`. */
export const deleteTournamentRecordForFinalizeTournamentAndPayWinner = (
  client: Pick<DrizzleClient, "delete">,
  tournamentId: string,
) =>
  client
    .delete(tournamentRecord)
    .where(
      and(eq(tournamentRecord.id, tournamentId), isNull(tournamentRecord.winnerId)),
    );

/**
 * Build the `tournamentRecord` update for `finalizeTournamentAndPayWinner`, setting
 * `winnerId`, using predicates on `id` and `winnerId`.
 */
export const updateTournamentRecordForFinalizeTournamentAndPayWinner = (
  client: Pick<DrizzleClient, "update">,
  winnerId: string,
  tournamentId: string,
) =>
  client
    .update(tournamentRecord)
    .set({ winnerId })
    .where(
      and(eq(tournamentRecord.id, tournamentId), isNull(tournamentRecord.winnerId)),
    );

/** Build the seated user ids of each open or running event, withdrawn seats included. */
export const selectOpenEventParticipantIds = (client: Pick<DrizzleClient, "select">) =>
  client
    .select({
      userIds: sql<
        string[] | null
      >`JSON_EXTRACT(${tournament.eventData}, '$.participants[*].userId')`,
    })
    .from(tournament)
    .where(
      and(
        eq(tournament.type, "EVENT"),
        inArray(tournament.status, ["OPEN", "IN_PROGRESS"]),
      ),
    );
