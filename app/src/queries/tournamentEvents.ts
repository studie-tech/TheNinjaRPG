/**
 * Database access for tournament events; authorization and transaction scopes stay in callers.
 */
import { and, eq, exists, gte, inArray, isNull, notExists, or, sql } from "drizzle-orm";
import { IMG_MANUAL_TOURNAMENTS, JUTSU_TRAIN_LEVEL_CAP } from "@/drizzle/constants";
import {
  battle,
  kessenMatch,
  rankedLoadout,
  tournament,
  tournamentMatch,
  tournamentRewardClaim,
  userData,
  userJutsu,
} from "@/drizzle/schema";
import { actionReadinessSqlSet } from "@/queries/actionReadiness";
import type { DrizzleClient } from "@/server/db";
import type { ActionReadiness } from "@/server/utils/actionReadiness";
import { fetchEventNoticeParticipants } from "@/server/utils/caches/eventNoticeParticipants";
import { fetchProfileUser } from "@/server/utils/profileDefinitions";
import { ObjectiveReward } from "@/validators/rewards";
import type { EventTournamentState } from "@/validators/tournament";

/** Load an event and its combat tokens together for synchronization and versioned edits. */
export const fetchEvent = (client: DrizzleClient, id: string) =>
  client.query.tournament.findFirst({
    where: and(eq(tournament.id, id), eq(tournament.type, "EVENT")),
    with: { matches: true },
  });

/** Fetch the account and distinct mastered jutsu needed for event eligibility in parallel. */
export const fetchEventUser = async (client: DrizzleClient, id: string) => {
  const [user, mastered] = await Promise.all([
    fetchProfileUser(client, id),
    client.query.userJutsu.findMany({
      where: and(eq(userJutsu.userId, id), gte(userJutsu.level, JUTSU_TRAIN_LEVEL_CAP)),
      columns: { jutsuId: true },
    }),
  ]);
  return user
    ? { ...user, masteredJutsu: new Set(mastered.map((j) => j.jutsuId)).size }
    : null;
};

/**
 * Share actionable invitations and match notices between global prompts and navigation.
 * Reuse the same rows for profile participation, including seats between actionable checks.
 * Restrict the capped query to this player, then discard withdrawn seats and closed checks.
 */
export const fetchEventNoticeState = async (client: DrizzleClient, userId: string) => {
  const now = Date.now();
  const participants = await fetchEventNoticeParticipants(client);
  const events = participants.includes(userId)
    ? await client.query.tournament.findMany({
        where: and(
          eq(tournament.type, "EVENT"),
          inArray(tournament.status, ["OPEN", "IN_PROGRESS"]),
          sql`JSON_CONTAINS(JSON_EXTRACT(${tournament.eventData}, '$.participants[*].userId'), JSON_QUOTE(${userId}))`,
        ),
        columns: { id: true, eventData: true },
        limit: 100,
      })
    : [];
  const participations = events.flatMap((row) => {
    const event = row.eventData;
    const seat = event?.participants.find((p) => p.userId === userId && !p.withdrawn);
    return event && seat ? [{ id: row.id, event, seat }] : [];
  });
  const notices = participations.flatMap(({ id, event, seat }) => {
    const readyGame = event.series
      .filter((s) => !s.complete && s.seats.includes(seat.id))
      .map((s) => s.games.at(-1))
      .find(
        (game) =>
          game?.status === "READY" &&
          game.opensAt <= now &&
          game.deadline > now &&
          !game.accepted.includes(userId),
      );
    if (readyGame)
      return [
        {
          tournamentId: id,
          name: event.config.name,
          message: "Your tournament match is ready",
          deadline: readyGame.deadline,
        },
      ];
    if (
      !seat.accepted &&
      event.status === "REGISTRATION" &&
      event.config.registrationClosesAt > now
    )
      return [
        {
          tournamentId: id,
          name: event.config.name,
          message: "You have a tournament invitation",
          deadline: event.config.registrationClosesAt,
        },
      ];
    return [];
  });
  return { notices, isEventParticipant: participations.length > 0 };
};

/**
 * Build the `tournament` listing for `listEvents`, using predicates on `type`. Only the
 * summary fields leave the database; brackets, games and audit trails stay behind.
 */
export const listTournamentForListEvents = (client: Pick<DrizzleClient, "query">) =>
  client.query.tournament.findMany({
    where: eq(tournament.type, "EVENT"),
    columns: { id: true },
    extras: {
      summary:
        sql<EventListSummary | null>`IF(${tournament.eventData} IS NULL, NULL, JSON_OBJECT(
        'status', JSON_EXTRACT(${tournament.eventData}, '$.status'),
        'withdrawn', JSON_EXTRACT(${tournament.eventData}, '$.participants[*].withdrawn'),
        'config', JSON_OBJECT(
          'name', JSON_EXTRACT(${tournament.eventData}, '$.config.name'),
          'description', JSON_EXTRACT(${tournament.eventData}, '$.config.description'),
          'format', JSON_EXTRACT(${tournament.eventData}, '$.config.format'),
          'rules', JSON_EXTRACT(${tournament.eventData}, '$.config.rules'),
          'capacity', JSON_EXTRACT(${tournament.eventData}, '$.config.capacity'),
          'registrationClosesAt', JSON_EXTRACT(${tournament.eventData}, '$.config.registrationClosesAt')
        )
      ))`.as("summary"),
    },
    orderBy: (t, { desc }) => [desc(t.createdAt)],
    limit: 100,
  });

/** Build the `tournament` insert for `saveEvent`. */
export const insertTournamentForSaveEvent = (
  client: Pick<DrizzleClient, "insert">,
  id: string,
  input: { config: { name: string; description: string } },
  eventData: import("@/validators/tournament").EventTournamentState,
) =>
  client.insert(tournament).values({
    id,
    type: "EVENT",
    name: `${input.config.name} (${id})`,
    description: input.config.description,
    image: IMG_MANUAL_TOURNAMENTS,
    rewards: ObjectiveReward.parse({}),
    eventData,
  });

/**
 * Save the event revision, claiming a failed launch in the same statement when requested.
 * Publishing its outcome together with token revocation prevents recovery from winning in between.
 * A duel's recorded result takes priority over launch cleanup, including an early concession.
 */
export const updateTournamentForSaveEventState = (
  client: Pick<DrizzleClient, "update" | "execute">,
  event: EventTournamentState,
  row: { id: string; version: number },
  readiness?: ActionReadiness,
  failedLaunchGameId?: string,
) => {
  const status = ["COMPLETED", "CANCELLED"].includes(event.status)
    ? "COMPLETED"
    : event.series.length
      ? "IN_PROGRESS"
      : "OPEN";
  if (failedLaunchGameId)
    return client.execute(sql`
      UPDATE ${tournament}
      INNER JOIN ${tournamentMatch} ON ${tournamentMatch.tournamentId} = ${tournament.id}
        AND ${tournamentMatch.id} = ${failedLaunchGameId}
      LEFT JOIN ${kessenMatch} ON ${kessenMatch.id} = ${tournamentMatch.battleId}
      SET ${tournament.eventData} = CAST(${JSON.stringify(event)} AS JSON),
        ${tournament.version} = ${tournament.version} + 1,
        ${tournament.status} = ${status},
        ${tournamentMatch.state} = 'NO_SHOW'
      WHERE ${tournament.id} = ${row.id} AND ${tournament.version} = ${row.version}
        AND ${tournamentMatch.state} = 'WAITING'
        AND (${kessenMatch.id} IS NULL
          OR COALESCE(JSON_TYPE(JSON_EXTRACT(${kessenMatch.state}, '$.result')), 'NULL') <> 'OBJECT')
    `);
  return readiness?.notice
    ? client.execute(sql`
    UPDATE ${tournament} INNER JOIN ${userData} ON ${userData.userId} = ${readiness.initial.userId}
    SET ${actionReadinessSqlSet(readiness, [])}
      ${tournament.eventData} = CAST(${JSON.stringify(event)} AS JSON),
      ${tournament.version} = ${tournament.version} + 1,
      ${tournament.status} = ${status}
    WHERE ${tournament.id} = ${row.id} AND ${tournament.version} = ${row.version} AND ${readiness.where}
  `)
    : client
        .update(tournament)
        .set({
          eventData: event,
          version: sql`${tournament.version} + 1`,
          status,
        })
        .where(and(eq(tournament.id, row.id), eq(tournament.version, row.version)));
};

/** Build the `battle` lookup for `syncEventTournament`, selecting only `id`, using predicates on `id`. */
export const findBattleForSyncEventTournament = (
  client: Pick<DrizzleClient, "query">,
  game: { battleId: string },
) =>
  client.query.battle.findFirst({
    where: eq(battle.id, game.battleId),
    columns: { id: true },
  });

/** Build the `tournamentMatch` insert for `syncEventTournament`, updating duplicate keys. */
export const insertTournamentMatchForSyncEventTournament = (
  client: Pick<DrizzleClient, "insert">,
  game: { id: string; userIds: string[]; battleId: string },
  id: string,
  series: { round: number; games: import("@/validators/tournament").EventGame[] },
) =>
  client
    .insert(tournamentMatch)
    .values({
      id: game.id,
      tournamentId: id,
      round: series.round,
      match: series.games.length,
      userId1: game.userIds[0] ?? "",
      userId2: game.userIds[1] ?? "",
      battleId: game.battleId,
      startedAt: new Date(),
      state: "NO_SHOW",
    })
    .onDuplicateKeyUpdate({ set: { id: sql`${tournamentMatch.id}` } });

/** Build the `tournamentMatch` lookup for `syncEventTournament`, using predicates on `id`. */
export const findTournamentMatchForSyncEventTournament = (
  client: Pick<DrizzleClient, "query">,
  game: { id: string },
) =>
  client.query.tournamentMatch.findFirst({
    where: eq(tournamentMatch.id, game.id),
  });

/**
 * Build the `tournamentMatch` update for `syncEventTournament`, setting `state`, using
 * predicates on `id`, `state`, `winnerId`.
 */
export const updateTournamentMatchForSyncEventTournament = (
  client: Pick<DrizzleClient, "update" | "select">,
  game: { id: string; battleId: string },
) =>
  client
    .update(tournamentMatch)
    .set({ state: "NO_SHOW" })
    .where(
      and(
        eq(tournamentMatch.id, game.id),
        eq(tournamentMatch.state, "WAITING"),
        isNull(tournamentMatch.winnerId),
        notExists(
          client
            .select({ id: kessenMatch.id })
            .from(kessenMatch)
            .where(
              and(
                eq(kessenMatch.id, game.battleId),
                // A voided launch has no result and must remain recoverable.
                or(
                  eq(kessenMatch.status, "ACTIVE"),
                  sql`JSON_TYPE(JSON_EXTRACT(${kessenMatch.state}, '$.result')) = 'OBJECT'`,
                ),
              ),
            ),
        ),
        notExists(
          client
            .select({ id: battle.id })
            .from(battle)
            .where(eq(battle.id, game.battleId)),
        ),
      ),
    );

/** Claim a recorded duel result once, so stale polls cannot settle a voided launch. */
export const settleTournamentDuel = (
  client: DrizzleClient,
  id: string,
  battleId: string,
  winnerId: string | null,
) =>
  client
    .update(tournamentMatch)
    .set({ state: "PLAYED", winnerId })
    .where(
      and(
        eq(tournamentMatch.id, id),
        eq(tournamentMatch.battleId, battleId),
        eq(tournamentMatch.state, "WAITING"),
        exists(
          client
            .select({ id: kessenMatch.id })
            .from(kessenMatch)
            .where(
              and(
                eq(kessenMatch.id, battleId),
                sql`JSON_TYPE(JSON_EXTRACT(${kessenMatch.state}, '$.result')) = 'OBJECT'`,
              ),
            ),
        ),
      ),
    );

/** Build the `tournamentMatch` insert for `launchEventGame`. */
export const insertTournamentMatchForLaunchEventGame = (
  client: Pick<DrizzleClient, "insert">,
  game: { id: string; userIds: string[]; battleId: string },
  id: string,
  series: { round: number; games: import("@/validators/tournament").EventGame[] },
) =>
  client.insert(tournamentMatch).values({
    id: game.id,
    tournamentId: id,
    round: series.round,
    match: series.games.length,
    userId1: game.userIds[0] ?? "",
    userId2: game.userIds[1] ?? "",
    battleId: game.battleId,
    startedAt: new Date(),
  });

/** Build the `userData` listing for `launchEventGame`, using predicates on `userId`. */
export const listUserDataForLaunchEventGame = (
  client: Pick<DrizzleClient, "query">,
  game: { userIds: string[] },
) =>
  client.query.userData.findMany({
    where: inArray(userData.userId, game.userIds),
    columns: {
      userId: true,
      status: true,
      battleId: true,
      sector: true,
      isBanned: true,
    },
  });

/** Build the `rankedLoadout` listing for `launchEventGame`, using predicates on `userId`. */
export const listRankedLoadoutForLaunchEventGame = (
  client: Pick<DrizzleClient, "query">,
  game: { userIds: string[] },
) =>
  client.query.rankedLoadout.findMany({
    where: inArray(rankedLoadout.userId, game.userIds),
  });

/** Build the `tournamentRewardClaim` listing for `payEventRewards`, using predicates on `tournamentId`. */
export const listTournamentRewardClaimForPayEventRewards = (
  client: Pick<DrizzleClient, "query">,
  row: { id: string },
) =>
  client.query.tournamentRewardClaim.findMany({
    where: eq(tournamentRewardClaim.tournamentId, row.id),
  });

/** Build the `tournament` update for `payEventRewards`, setting `version`, using predicates on `id`, `type`, `status`. */
export const updateTournamentForPayEventRewards = (
  client: Pick<DrizzleClient, "update">,
  row: { id: string },
) =>
  client
    .update(tournament)
    .set({ version: sql`${tournament.version} + 1` })
    .where(
      and(
        eq(tournament.id, row.id),
        eq(tournament.type, "EVENT"),
        eq(tournament.status, "COMPLETED"),
      ),
    );

/**
 * Build the `tournament` update for `payEventRewards` that records a completed payout, using
 * predicates on `id`, `type`, `status` and the event's reward flag. The version increment
 * fences retention cleanup like each payout claim.
 */
export const updateTournamentForMarkEventRewardsPaid = (
  client: Pick<DrizzleClient, "update">,
  row: { id: string },
  paidAt: number,
) =>
  client
    .update(tournament)
    .set({
      eventData: sql`JSON_SET(${tournament.eventData}, '$.rewardsPaidAt', ${paidAt})`,
      version: sql`${tournament.version} + 1`,
    })
    .where(
      and(
        eq(tournament.id, row.id),
        eq(tournament.type, "EVENT"),
        eq(tournament.status, "COMPLETED"),
        sql`JSON_EXTRACT(${tournament.eventData}, '$.payRewards') = true`,
      ),
    );

/** Build the `tournamentRewardClaim` insert for `payEventRewards`. */
export const insertTournamentRewardClaimForPayEventRewards = (
  client: Pick<DrizzleClient, "insert">,
  row: { id: string },
  userId: string,
) =>
  client
    .insert(tournamentRewardClaim)
    .values({ id: `${row.id}:${userId}`, tournamentId: row.id, userId });

/**
 * Build the `tournament` listing for `maintainEventTournaments`, using predicates on `type`.
 * Synchronization loads each event it needs, so the listing carries only the lifecycle
 * fields that decide whether an event needs it.
 */
export const listTournamentForMaintainEventTournaments = (
  client: Pick<DrizzleClient, "query">,
) =>
  client.query.tournament.findMany({
    where: eq(tournament.type, "EVENT"),
    columns: { id: true, version: true },
    extras: {
      lifecycle:
        sql<EventLifecycle | null>`IF(${tournament.eventData} IS NULL, NULL, JSON_OBJECT(
        'status', JSON_EXTRACT(${tournament.eventData}, '$.status'),
        'finishedAt', JSON_EXTRACT(${tournament.eventData}, '$.finishedAt'),
        'payRewards', JSON_EXTRACT(${tournament.eventData}, '$.payRewards'),
        'rewardsPaidAt', JSON_EXTRACT(${tournament.eventData}, '$.rewardsPaidAt')
      ))`.as("lifecycle"),
    },
  });

/** Build the `tournament` deletion for `maintainEventTournaments`, using predicates on `id` and `version`. */
export const deleteTournamentForMaintainEventTournaments = (
  client: Pick<DrizzleClient, "delete">,
  row: { id: string; version: number },
) =>
  client
    .delete(tournament)
    .where(and(eq(tournament.id, row.id), eq(tournament.version, row.version)));

/** Build the `tournamentRewardClaim` deletion for `maintainEventTournaments`, using predicates on `tournamentId`. */
export const deleteTournamentRewardClaimForMaintainEventTournaments = (
  client: Pick<DrizzleClient, "delete">,
  row: { id: string },
) =>
  client
    .delete(tournamentRewardClaim)
    .where(eq(tournamentRewardClaim.tournamentId, row.id));

/** Event summary fields `listEvents` returns, with each participant's withdrawal flag. */
type EventListSummary = Pick<EventTournamentState, "status"> & {
  withdrawn: boolean[] | null;
  config: Pick<
    EventTournamentState["config"],
    "name" | "description" | "format" | "rules" | "capacity" | "registrationClosesAt"
  >;
};

/** Lifecycle fields deciding whether maintenance must synchronize or remove an event. */
type EventLifecycle = Pick<
  EventTournamentState,
  "status" | "finishedAt" | "payRewards"
> & {
  rewardsPaidAt: number | null;
};
