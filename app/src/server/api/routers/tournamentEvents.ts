import { randomInt } from "node:crypto";
import { nanoid } from "nanoid";
import { after } from "next/server";
import { z } from "zod";
import {
  EVENT_TOURNAMENT_LAUNCH_RECOVERY_SECONDS,
  EVENT_TOURNAMENT_READY_SECONDS,
  EVENT_TOURNAMENT_RETENTION_DAYS,
  MAP_WAKE_ISLAND_SECTOR,
  RANKED_PVP_STATS,
} from "@/drizzle/constants";
import type { UserData } from "@/drizzle/schema";
import { finishedFirstLesson } from "@/libs/kessen/academy";
import { CARD_ENGINE_VERSION } from "@/libs/kessen/rules";
import { getExpBracket, getPvpWinRate } from "@/libs/profile";
import { getServerPusher } from "@/libs/pusher";
import { postProcessRewards } from "@/libs/quest/rewards";
import {
  advanceEvent,
  beginEventRound,
  completeEventGame,
  createEventState,
  currentEventRound,
  eligibilityError,
  eligibilityFailures,
  eventRewardFor,
  generateEventBracket,
  isGameInFlight,
  isSeriesAwaitingBegin,
} from "@/libs/tournament/events";
import { fetchJutsuEquipLimits } from "@/queries/jutsuEquipLimit";
import { findKessenProgress } from "@/queries/kessen";
import {
  findKessenPvpMatchById,
  listActiveKessenMatchesForPlayers,
  listTournamentDuels,
} from "@/queries/kessenPvp";
import {
  fetchAllGameSettings,
  findUserById,
  findUserRoleById,
} from "@/queries/profile";
import { deleteTournamentMatches } from "@/queries/tournament";
import {
  deleteTournamentForMaintainEventTournaments,
  deleteTournamentRewardClaimForMaintainEventTournaments,
  fetchEvent,
  fetchEventNoticeState,
  fetchEventUser,
  findBattleForSyncEventTournament,
  findTournamentMatchForSyncEventTournament,
  insertTournamentForSaveEvent,
  insertTournamentMatchForLaunchEventGame,
  insertTournamentMatchForSyncEventTournament,
  insertTournamentRewardClaimForPayEventRewards,
  listRankedLoadoutForLaunchEventGame,
  listTournamentForListEvents,
  listTournamentForMaintainEventTournaments,
  listTournamentRewardClaimForPayEventRewards,
  listUserDataForLaunchEventGame,
  settleTournamentDuel,
  updateTournamentForMarkEventRewardsPaid,
  updateTournamentForPayEventRewards,
  updateTournamentForSaveEventState,
  updateTournamentMatchForSyncEventTournament,
} from "@/queries/tournamentEvents";
import { initiateBattle } from "@/routers/combat";
import { launchKessenTournamentDuel } from "@/routers/kessenPvp";
import {
  baseServerResponse,
  errorResponse,
  protectedProcedure,
} from "@/server/api/trpc";
import type { DrizzleClient } from "@/server/db";
import type { ActionReadiness } from "@/server/utils/actionReadiness";
import {
  actionReadinessResponse,
  prepareActionReadiness,
} from "@/server/utils/actionReadiness";
import { invalidateEventNoticeParticipants } from "@/server/utils/caches/eventNoticeParticipants";
import { abandonPendingKessenMatch } from "@/server/utils/kessenAdmission";
import { advanceKessenDuel, storedDuelOf } from "@/server/utils/kessenPvp";
import { isMysqlDuplicateKeyError, retryOnDeadlock } from "@/server/utils/mysqlErrors";
import { updateRewards } from "@/server/utils/questRewards";
import { cleanRankedProhibitedSelections } from "@/server/utils/ranked";
import { validateTitleRewardIds } from "@/server/utils/titleRewards";
import { shuffle } from "@/utils/array";
import { canManageTournaments } from "@/utils/permissions";
import type { UserRecoveryActivity } from "@/validators/base";
import {
  type EventParticipant,
  type EventTournamentState,
  eventTournamentConfigSchema,
} from "@/validators/tournament";

/** Shared identity for authenticated event reads and mutations. */
const eventTournamentIdSchema = z.object({ tournamentId: z.string().min(1) });

/** An omitted tournament ID creates a draft; an existing ID edits an editable draft. */
const eventTournamentSaveSchema = z.object({
  tournamentId: z.string().optional(),
  config: eventTournamentConfigSchema,
});

/** Staff commands; the router validates each action's fields and current event phase. */
const eventTournamentActionSchema = eventTournamentIdSchema.extend({
  action: z.enum([
    "PUBLISH",
    "SEED",
    "BEGIN",
    "CANCEL",
    "INVITE",
    "REMOVE_INVITE",
    "SUBSTITUTE",
  ]),
  userId: z.string().optional(),
  seatId: z.string().optional(),
  seriesId: z.string().optional(),
  scheduledAt: z.number().int().positive().optional(),
  payRewards: z.boolean().optional(),
});

/** Player commands for registration, advisory series readiness and timed match acceptance. */
const eventTournamentPlayerSchema = eventTournamentIdSchema.extend({
  action: z.enum(["JOIN", "WITHDRAW", "DECLINE", "ACCEPT", "READY", "NOT_READY"]),
  seriesId: z.string().optional(),
});

export const eventTournamentProcedures = {
  /** Return invitations and open ready checks that still need this player's response. */
  getEventNotices: protectedProcedure.query(async ({ ctx }) => {
    return (await fetchEventNoticeState(ctx.drizzle, ctx.userId)).notices;
  }),
  /** List public event summaries, including unpublished drafts only for tournament staff. */
  listEvents: protectedProcedure.query(async ({ ctx }) => {
    const [events, user] = await Promise.all([
      listTournamentForListEvents(ctx.drizzle),
      findUserRoleById(ctx.drizzle, ctx.userId),
    ]);
    return events.flatMap((e) => {
      const summary = e.summary;
      if (!summary) return [];
      if (summary.status === "DRAFT" && !canManageTournaments(user?.role ?? "USER"))
        return [];
      return [
        {
          id: e.id,
          eventData: {
            status: summary.status,
            participantCount: (summary.withdrawn ?? []).filter((w) => !w).length,
            config: summary.config,
          },
        },
      ];
    });
  }),
  /**
   * Synchronize authorized event reads before returning the bracket and player eligibility.
   * Reward payout runs after the response; maintenance retries any interrupted payout.
   */
  getEvent: protectedProcedure
    .input(eventTournamentIdSchema)
    .query(async ({ ctx, input }) => {
      const [user, initial] = await Promise.all([
        fetchEventUser(ctx.drizzle, ctx.userId),
        fetchEvent(ctx.drizzle, input.tournamentId),
      ]);
      if (
        !initial?.eventData ||
        !user ||
        (initial.eventData.status === "DRAFT" && !canManageTournaments(user.role))
      )
        return null;
      const { needsRefresh } = await syncEventTournament(
        ctx.drizzle,
        input.tournamentId,
        initial,
        { deferPayout: true },
      );
      const row = needsRefresh
        ? await fetchEvent(ctx.drizzle, input.tournamentId)
        : initial;
      if (!row?.eventData) return null;
      const participant = row.eventData.participants.find(
        (p) => p.userId === ctx.userId && !p.withdrawn,
      );
      const { matches: _matches, ...publicRow } = row;
      return {
        ...publicRow,
        eligibility: eligibilityFailures(row.eventData.config, snapshotFor(user)),
        participantId: participant?.id ?? null,
      };
    }),
  /** Create or edit staff-owned drafts while registration remains in the future. */
  saveEvent: protectedProcedure
    .input(eventTournamentSaveSchema)
    .mutation(async ({ ctx, input }) => {
      const [user, titleError] = await Promise.all([
        findUserRoleById(ctx.drizzle, ctx.userId),
        validateTitleRewardIds(ctx.drizzle, input.config),
      ]);
      if (!canManageTournaments(user?.role ?? "USER"))
        return errorResponse("Tournament staff access required");
      if (input.config.registrationClosesAt <= Date.now())
        return errorResponse("Registration must close in the future");
      if (titleError) return errorResponse(titleError);
      if (input.tournamentId)
        return editEvent(ctx.drizzle, input.tournamentId, (event) => {
          if (event.status !== "DRAFT") return "Only drafts can be edited";
          event.config = input.config;
          audit(event, ctx.userId, "Updated draft");
        });
      const id = nanoid();
      const eventData = createEventState(input.config);
      audit(eventData, ctx.userId, "Created draft");
      await insertTournamentForSaveEvent(ctx.drizzle, id, input, eventData);
      return { success: true, message: "Tournament draft created", tournamentId: id };
    }),
  /** Apply staff lifecycle and roster changes through the event version guard. */
  manageEvent: protectedProcedure
    .input(
      eventTournamentActionSchema.extend({
        originSocketId: z.string().max(128).optional(),
      }),
    )
    .output(baseServerResponse)
    .mutation(async ({ ctx, input }) => {
      const [user, target] = await Promise.all([
        findUserRoleById(ctx.drizzle, ctx.userId),
        input.userId ? fetchEventUser(ctx.drizzle, input.userId) : undefined,
      ]);
      if (!canManageTournaments(user?.role ?? "USER"))
        return errorResponse("Tournament staff access required");
      await syncEventTournament(ctx.drizzle, input.tournamentId);
      const result = await editEvent(ctx.drizzle, input.tournamentId, (event) => {
        const now = Date.now();
        // A cancelled, unpaid event may switch to paying rewards once; nothing else reopens it.
        if (
          event.status === "COMPLETED" ||
          (event.status === "CANCELLED" &&
            (input.action !== "CANCEL" || event.payRewards || !input.payRewards))
        )
          return "Tournament has ended";
        if (input.action === "PUBLISH") {
          if (event.status !== "DRAFT" || now >= event.config.registrationClosesAt)
            return "Registration cannot be opened";
          event.status = "REGISTRATION";
        } else if (input.action === "SEED") {
          if (event.status !== "REGISTRATION")
            return "Open registration before generating the bracket";
          const entrants = event.participants.filter((p) => p.accepted && !p.withdrawn);
          if (entrants.length < 2)
            return "At least two accepted participants are required to start early";
          generateEventBracket(
            event,
            shuffle(
              entrants.map((p) => p.id),
              randomInt,
            ),
          );
        } else if (input.action === "BEGIN") {
          if (!["PREPARED", "RUNNING"].includes(event.status))
            return "Generate the bracket before beginning matches";
          if (input.scheduledAt) {
            if (input.scheduledAt <= now || input.scheduledAt >= event.config.endsAt)
              return "Choose a future time before the event ends";
            if (event.config.scheduling === "SEQUENTIAL" && input.seriesId) {
              const series = event.series.find((s) => s.id === input.seriesId);
              if (!series || !isSeriesAwaitingBegin(series, currentEventRound(event)))
                return "Series is not ready in the current round";
              series.scheduledAt = input.scheduledAt;
            } else event.scheduledRoundAt = input.scheduledAt;
          } else {
            const error = beginEventRound(event, now, input.seriesId);
            if (error) return error;
          }
        } else if (input.action === "CANCEL") {
          if (event.series.some((s) => s.games.some(isGameInFlight)))
            return "Wait for active games to finish before cancelling";
          event.status = "CANCELLED";
          event.finishedAt ??= now;
          event.payRewards = input.payRewards ?? false;
        } else if (input.action === "INVITE") {
          if (
            event.status !== "REGISTRATION" ||
            now >= event.config.registrationClosesAt
          )
            return "Invitations require open registration";
          if (!target || target.isAi || target.isBanned)
            return "An eligible player account is required";
          const failure = eligibilityError(event.config, snapshotFor(target));
          if (failure) return failure;
          if (
            event.participants.some((p) => !p.withdrawn && p.userId === target.userId)
          )
            return "Player already has a reserved slot";
          const replacing = input.seatId
            ? event.participants.find(
                (p) =>
                  p.id === input.seatId && p.invited && !p.accepted && !p.withdrawn,
              )
            : undefined;
          if (input.seatId && !replacing)
            return "Only pending invitations can be overwritten";
          if (!replacing && occupiedSeats(event) >= event.config.capacity)
            return "Tournament is full, including reserved invitations";
          if (replacing)
            event.participants.splice(event.participants.indexOf(replacing), 1);
          event.participants = event.participants.filter(
            (p) => p.userId !== target.userId,
          );
          event.participants.push(makeParticipant(target, true, false));
        } else if (input.action === "REMOVE_INVITE") {
          if (event.status !== "REGISTRATION")
            return "Invitations can only be withdrawn during registration";
          const participant = event.participants.find(
            (p) => p.id === input.seatId && p.invited,
          );
          if (!participant) return "Invitation not found";
          participant.withdrawn = true;
        } else if (input.action === "SUBSTITUTE") {
          if (!["PREPARED", "RUNNING"].includes(event.status))
            return "Substitutions require a generated bracket";
          const seat = event.participants.find(
            (p) => p.id === input.seatId && p.accepted,
          );
          if (!seat || !target || target.isAi || target.isBanned)
            return "Participant or replacement not found";
          if (
            event.participants.some(
              (p) =>
                p.userId === target.userId ||
                p.previousUsers.some((u) => u.userId === target.userId),
            )
          )
            return "Replacement has already participated";
          if (
            event.series.some(
              (s) => s.seats.includes(seat.id) && s.games.some(isGameInFlight),
            )
          )
            return "Wait for this participant's active game to finish";
          if (!event.series.some((s) => !s.complete && s.seats.includes(seat.id)))
            return "This seat has already been eliminated";
          const failure = eligibilityError(event.config, snapshotFor(target));
          if (failure) return failure;
          const originalId = seat.userId;
          seat.previousUsers.push({ userId: seat.userId, username: seat.username });
          seat.userId = target.userId;
          seat.username = target.username;
          seat.snapshot = snapshotFor(target);
          seat.withdrawn = false;
          // Clear readiness tied to the outgoing player when reassigning their seat.
          for (const series of event.series)
            series.readyUserIds = series.readyUserIds?.filter(
              (id) => id !== originalId,
            );
          for (const s of event.series.filter(
            (s) => !s.complete && s.seats.includes(seat.id),
          )) {
            const game = s.games.at(-1);
            if (game?.status === "READY") {
              game.accepted = [];
              game.userIds = game.userIds.map((id) =>
                id === originalId ? target.userId : id,
              );
              game.opensAt = now;
              game.deadline = now + EVENT_TOURNAMENT_READY_SECONDS * 1000;
            }
          }
        }
        audit(
          event,
          ctx.userId,
          `${input.action}${input.userId ? ` ${input.userId}` : ""}${input.seatId ? ` seat ${input.seatId}` : ""}${input.scheduledAt ? ` at ${new Date(input.scheduledAt).toISOString()}` : ""}${input.action === "CANCEL" ? ` rewards=${event.payRewards}` : ""}`,
        );
      });
      if (result.success) {
        await syncEventTournament(ctx.drizzle, input.tournamentId);
        // Remote roster additions must wake notice polling in the incoming player's tabs.
        if (input.userId && ["INVITE", "SUBSTITUTE"].includes(input.action))
          await notifyEventParticipant(
            input.userId,
            input.userId === ctx.userId ? input.originSocketId : undefined,
          );
      }
      return result;
    }),
  /** Manage registration, advisory readiness and match acceptance through the event version guard. */
  participateEvent: protectedProcedure
    .input(
      eventTournamentPlayerSchema.extend({
        originSocketId: z.string().max(128).optional(),
      }),
    )
    .output(baseServerResponse)
    .mutation(async ({ ctx, input }) => {
      let [user, settings, tournament] = await Promise.all([
        fetchEventUser(ctx.drizzle, ctx.userId),
        fetchAllGameSettings(ctx.drizzle),
        fetchEvent(ctx.drizzle, input.tournamentId),
      ]);
      if (!user || user.isAi || user.isBanned)
        return errorResponse("An active player account is required");
      const readiness = ["WITHDRAW", "DECLINE", "NOT_READY"].includes(input.action)
        ? undefined
        : prepareActionReadiness(user, settings);
      if (readiness?.error) return errorResponse(readiness.error);
      if (readiness) user = readiness.user;
      if (!tournament?.eventData) return errorResponse("Tournament not found");
      const checkKessen =
        tournament.eventData.config.rules === "KESSEN" &&
        ["JOIN", "READY", "ACCEPT"].includes(input.action);
      const [, progress, active] = await Promise.all([
        syncEventTournament(ctx.drizzle, input.tournamentId, tournament),
        checkKessen ? findKessenProgress(ctx.drizzle, ctx.userId) : [],
        checkKessen && input.action !== "JOIN"
          ? listActiveKessenMatchesForPlayers(ctx.drizzle, [ctx.userId])
          : [],
      ]);
      if (checkKessen && !finishedFirstLesson(progress[0]?.academy))
        return errorResponse("Complete Lemu's first Kessen lesson first.");
      if (active.length) return errorResponse("Finish your active Kessen match first.");
      const result = await editEvent(
        ctx.drizzle,
        input.tournamentId,
        (event) => {
          const now = Date.now();
          const seat = event.participants.find(
            (p) => p.userId === user.userId && !p.withdrawn,
          );
          if (["DRAFT", "COMPLETED", "CANCELLED"].includes(event.status))
            return "Tournament is not accepting player actions";
          if (input.action === "JOIN") {
            if (
              event.status !== "REGISTRATION" ||
              now >= event.config.registrationClosesAt
            )
              return "Registration is closed";
            if (user.sector !== MAP_WAKE_ISLAND_SECTOR || user.status !== "AWAKE")
              return "Register while awake at Wake Island";
            if (seat?.accepted) return "Already registered";
            if (event.config.registration === "INVITE_ONLY" && !seat?.invited)
              return "A staff invitation is required";
            const failure = eligibilityError(event.config, snapshotFor(user));
            if (failure) return failure;
            if (seat) {
              seat.accepted = true;
              seat.snapshot = snapshotFor(user);
            } else {
              if (occupiedSeats(event) >= event.config.capacity)
                return "Tournament is full, including reserved invitations";
              event.participants = event.participants.filter(
                (p) => p.userId !== user.userId,
              );
              event.participants.push(makeParticipant(user, false, true));
            }
          } else if (input.action === "WITHDRAW" || input.action === "DECLINE") {
            if (!seat) return "No registration or invitation found";
            seat.withdrawn = true;
          } else if (input.action === "READY" || input.action === "NOT_READY") {
            const series = event.series.find((s) => s.id === input.seriesId);
            if (
              !seat?.accepted ||
              !series ||
              !isSeriesAwaitingBegin(series, currentEventRound(event)) ||
              !series.seats.includes(seat.id)
            )
              return "This series is not waiting for staff to begin";
            // Players can cancel readiness anywhere; marking ready requires availability.
            if (input.action === "READY" && !isReadyAtWakeIsland(user))
              return "Be awake and available at Wake Island to mark yourself ready";
            series.readyUserIds = (series.readyUserIds ?? []).filter(
              (id) => id !== user.userId,
            );
            if (input.action === "READY") series.readyUserIds.push(user.userId);
          } else {
            const series = event.series.find(
              (s) => s.id === input.seriesId && !s.complete,
            );
            const game = series?.games.at(-1);
            if (!seat || !series || !game || !series.seats.includes(seat.id))
              return "Ready check not found";
            if (game.status !== "READY" || now < game.opensAt || now >= game.deadline)
              return "Ready check is not open";
            if (!isReadyAtWakeIsland(user))
              return "Ready check failed: be awake and available at Wake Island, outside combat, travel, hospital or queues";
            if (!game.accepted.includes(user.userId)) game.accepted.push(user.userId);
          }
        },
        readiness,
      );
      let activity: UserRecoveryActivity | null | undefined;
      if (result.success) {
        const { activities } = await syncEventTournament(
          ctx.drizzle,
          input.tournamentId,
        );
        activity = activities.find((entry) =>
          entry.userIds.includes(ctx.userId),
        )?.activity;
        // The action's local invalidation does not refresh this player's other tabs.
        if (["JOIN", "WITHDRAW", "DECLINE"].includes(input.action))
          await notifyEventParticipant(ctx.userId, input.originSocketId);
      }
      return result.success
        ? actionReadinessResponse(result, readiness, ctx.drizzle, activity)
        : result;
    }),
};

type EventRow = NonNullable<Awaited<ReturnType<typeof fetchEvent>>>;
type EventSyncResult = {
  needsRefresh: boolean;
  /** Null withholds activity while a matching launch or competing save is unresolved. */
  activities: { userIds: string[]; activity: UserRecoveryActivity | null }[];
};

/** Whole-event CAS serializes roster, bracket and score changes without missing-row locks. */
const saveEventState = async (
  client: DrizzleClient,
  row: EventRow,
  event: EventTournamentState,
  readiness?: ActionReadiness,
  failedLaunchGameId?: string,
) => {
  const saved = await updateTournamentForSaveEventState(
    client,
    event,
    row,
    readiness,
    failedLaunchGameId,
  );
  if (saved.rowsAffected === 0) return false;
  const seated = new Set(noticeParticipantIds(row.eventData));
  // The cache TTL bounds a failed invalidation; the save itself has succeeded.
  if (noticeParticipantIds(event).some((userId) => !seated.has(userId)))
    await invalidateEventNoticeParticipants().catch(() => undefined);
  return true;
};

/** Retry a roster or bracket edit against the latest event when another writer wins its CAS. */
const editEvent = async (
  client: DrizzleClient,
  id: string,
  edit: (event: EventTournamentState) => string | undefined,
  readiness?: ActionReadiness,
  failedLaunchGameId?: string,
) => {
  for (let attempt = 0; attempt < 4; attempt++) {
    const row = await fetchEvent(client, id);
    if (!row?.eventData) return errorResponse("Tournament not found");
    if (
      failedLaunchGameId &&
      !row.matches.some(
        (match) => match.id === failedLaunchGameId && match.state === "WAITING",
      )
    )
      return errorResponse("Game already changed");
    const event = structuredClone(row.eventData);
    const message = edit(event);
    if (message) return errorResponse(message);
    if (await saveEventState(client, row, event, readiness, failedLaunchGameId))
      return { success: true, message: "Tournament updated" };
  }
  return errorResponse("Tournament changed; please try again");
};

/**
 * Reconcile combat results, recover abandoned launches (never relaunching a battle with the
 * same ID) and apply scheduled starts or event expiry. Terminal events retry unpaid rewards,
 * after the response when `deferPayout` is set; unscheduled rounds remain under staff control.
 * Return whether writes or competing claims require a snapshot refresh, plus observed or
 * newly committed player activity. Reserved launches withhold activity until combat commits.
 */
export const syncEventTournament = async (
  client: DrizzleClient,
  id: string,
  loadedRow?: EventRow,
  { deferPayout = false }: { deferPayout?: boolean } = {},
): Promise<EventSyncResult> => {
  const row = loadedRow ?? (await fetchEvent(client, id));
  if (!row?.eventData) return { needsRefresh: false, activities: [] };
  const event = structuredClone(row.eventData);
  const now = Date.now();
  const settleRewards = async (terminal: EventRow) => {
    if (!terminal.eventData || !hasUnsettledRewards(terminal.eventData)) return false;
    if (!deferPayout) return payEventRewards(client, terminal);
    after(() => payEventRewards(client, terminal));
    return false;
  };
  if (["COMPLETED", "CANCELLED"].includes(event.status)) {
    return { needsRefresh: await settleRewards(row), activities: [] };
  }
  if (
    event.status === "DRAFT" ||
    (event.status === "REGISTRATION" && now < event.config.endsAt)
  )
    return { needsRefresh: false, activities: [] };
  const kessen = event.config.rules === "KESSEN";
  const liveDuels = new Set<string>();
  if (kessen) {
    const games = event.series.flatMap((series) => {
      const game = series.games.at(-1);
      return !series.complete && game && isGameInFlight(game) ? [game] : [];
    });
    const duels = games.length
      ? await listTournamentDuels(
          client,
          games.map((g) => g.battleId),
        )
      : [];
    await Promise.all(
      games.map(async (game) => {
        const token = row.matches.find((m) => m.id === game.id);
        if (token?.state !== "WAITING") return;
        const duel = duels.find((d) => d.id === game.battleId);
        if (
          !duel ||
          duel.userId !== game.userIds[0] ||
          duel.opponentId !== game.userIds[1]
        )
          return;
        if (duel.status === "ACTIVE" && duel.launchPending) {
          // A candidate is not a running game. Recovery may expire it only while
          // it is still pending, so a concurrent admission or decision wins.
          if (now > game.deadline + EVENT_TOURNAMENT_LAUNCH_RECOVERY_SECONDS * 1000)
            await abandonPendingKessenMatch(client, duel.id, new Date(now));
          return;
        }
        liveDuels.add(game.id);
        let winner = duel.winner === "0" ? 0 : duel.winner === "1" ? 1 : null;
        if (duel.status === "ACTIVE") {
          game.status = "FIGHTING";
          if (
            duel.engineVersion === CARD_ENGINE_VERSION &&
            duel.turnDeadline &&
            duel.turnDeadline.getTime() > now
          )
            return;
          const [expired] = await findKessenPvpMatchById(client, game.battleId);
          if (!expired) return;
          const advanced = await advanceKessenDuel(client, expired, {
            now: new Date(now),
          });
          if (advanced.row.status === "ACTIVE") return;
          winner = storedDuelOf(advanced.row).result?.winner ?? null;
        }
        const winnerId = winner == null ? null : (game.userIds[winner] ?? null);
        const write = await settleTournamentDuel(
          client,
          game.id,
          game.battleId,
          winnerId,
        );
        if (write.rowsAffected === 1) {
          token.state = "PLAYED";
          token.winnerId = winnerId;
        }
      }),
    );
  }
  for (const series of event.series.filter((s) => !s.complete)) {
    const game = series.games.at(-1);
    if (!game) continue;
    const activeUserIds = event.participants
      .filter((p) => series.seats.includes(p.id) && !p.withdrawn)
      .map((p) => p.userId);
    const saved = row.matches.find((m) => m.id === game.id);
    if (saved?.state === "PLAYED") {
      const withdrawn = series.seats.some((sid) => isSeatWithdrawn(event, sid));
      completeEventGame(
        event,
        series,
        saved.winnerId,
        saved.winnerId ? "BATTLE" : "DRAW",
        now,
        withdrawn,
      );
      if (withdrawn) {
        series.winnerId =
          series.seats.find((sid) => sid && !isSeatWithdrawn(event, sid)) ?? null;
        series.loserId = null;
        series.winnerUserId =
          event.participants.find((p) => p.id === series.winnerId)?.userId ?? null;
      }
    } else if (
      game.status === "READY" &&
      game.accepted.length < 2 &&
      now >= game.deadline
    ) {
      const ready = game.accepted.filter((uid) => activeUserIds.includes(uid));
      completeEventGame(
        event,
        series,
        ready.length === 1 ? ready[0]! : null,
        ready.length === 1 ? "NO_SHOW" : "DOUBLE_NO_SHOW",
        now,
      );
    } else if (
      game.status === "READY" &&
      series.seats.some((sid) => isSeatWithdrawn(event, sid))
    ) {
      game.accepted = game.userIds.filter((uid) => activeUserIds.includes(uid));
      completeEventGame(
        event,
        series,
        game.accepted[0] ?? null,
        game.accepted.length ? "NO_SHOW" : "DOUBLE_NO_SHOW",
        now,
        true,
      );
      // Withdrawn entrants do not advance into the losers bracket.
      series.loserId = null;
    } else if (
      isGameInFlight(game) &&
      now > game.deadline + EVENT_TOURNAMENT_LAUNCH_RECOVERY_SECONDS * 1000
    ) {
      const running = kessen
        ? liveDuels.has(game.id)
        : await findBattleForSyncEventTournament(client, game);
      if (running) game.status = "FIGHTING";
      else {
        let token = saved;
        if (!token) {
          // STARTING can survive a crash before its token insert. Reserve that same ID
          // as revoked so the delayed launch cannot create a token after recovery.
          await insertTournamentMatchForSyncEventTournament(client, game, id, series);
          // FOUND_ROWS can report a matched WAITING row for the no-op duplicate branch.
          // Read its actual state before deciding whether this recovery owns the game.
          token = await findTournamentMatchForSyncEventTournament(client, game);
        }
        // Combat verifies this token while claiming both players in its transaction.
        // A committed battle wins; a revoked token rolls back a delayed initiation.
        const revoked =
          token?.state === "WAITING"
            ? await updateTournamentMatchForSyncEventTournament(client, game)
            : undefined;
        if (token?.state === "NO_SHOW" || revoked?.rowsAffected === 1)
          completeEventGame(event, series, null, "DRAW", now);
      }
    }
  }
  advanceEvent(event, now);
  if (
    !["COMPLETED", "CANCELLED"].includes(event.status) &&
    now >= event.config.endsAt
  ) {
    if (!event.series.some((s) => s.games.some(isGameInFlight))) {
      event.status = "CANCELLED";
      event.finishedAt = now;
      event.payRewards = false;
      audit(event, "system", "Event deadline reached; cancelled without rewards");
    }
  } else if (event.scheduledRoundAt && now >= event.scheduledRoundAt)
    beginEventRound(event, now);
  if (now < event.config.endsAt)
    for (const s of event.series)
      if (s.scheduledAt && now >= s.scheduledAt) beginEventRound(event, now, s.id);
  const activeGames = event.series.flatMap((series) => {
    const game = series.games.at(-1);
    return !series.complete &&
      game &&
      (isGameInFlight(game) ||
        (game.status === "READY" && game.accepted.length === 2 && now >= game.opensAt))
      ? [{ seriesId: series.id, game }]
      : [];
  });
  const activities: EventSyncResult["activities"] = activeGames.map(({ game }) => ({
    userIds: game.userIds,
    // FIGHTING is published only after combat commits; STARTING is only a reservation.
    activity:
      !kessen && game.status === "FIGHTING"
        ? { status: "BATTLE", battleId: game.battleId }
        : null,
  }));
  const changed = JSON.stringify(event) !== JSON.stringify(row.eventData);
  if (changed && !(await saveEventState(client, row, event)))
    return {
      needsRefresh: true,
      activities: activities.map((entry) => ({ ...entry, activity: null })),
    };
  if (["COMPLETED", "CANCELLED"].includes(event.status)) {
    const paid = await settleRewards({ ...row, eventData: event });
    return { needsRefresh: changed || paid, activities: [] };
  }
  let needsRefresh = changed;
  // Each launch first claims the event version. Acceptance never starts a second battle.
  for (const [index, { seriesId, game }] of activeGames.entries()) {
    if (game.status === "READY") {
      const launched = await launchEventGame(client, id, seriesId, event.config.rules);
      if (launched) activities[index] = launched;
      needsRefresh = true;
    }
  }
  return { needsRefresh, activities };
};

/** Claim the current ready roster once, then publish the revocable token combat must claim. */
const launchEventGame = async (
  client: DrizzleClient,
  id: string,
  seriesId: string,
  rules: EventTournamentState["config"]["rules"],
) => {
  // Published rules are immutable. Load combat configuration before reserving the game,
  // so a failed read leaves it ready for the next acceptance or synchronization.
  const [row, jutsuEquipLimits] = await Promise.all([
    fetchEvent(client, id),
    rules === "KESSEN" ? [] : fetchJutsuEquipLimits(client),
  ]);
  const event = row?.eventData;
  const series = event?.series.find((s) => s.id === seriesId && !s.complete);
  const game = series?.games.at(-1);
  if (
    !row ||
    !event ||
    !series ||
    !game ||
    game.status !== "READY" ||
    game.accepted.length !== 2 ||
    Date.now() >= event.config.endsAt
  )
    return;
  game.status = "STARTING";
  // READY substitutions keep the game ID but replace its users, so publish a token
  // only after winning the roster's version. Recovery tombstones any crash gap.
  if (!(await retryOnDeadlock(() => saveEventState(client, row, event)))) return;
  try {
    await insertTournamentMatchForLaunchEventGame(client, game, id, series);
  } catch (error) {
    // A duplicate belongs to another launch or recovery. Recovery alone advances
    // a tombstoned game; recording a setup failure here could overwrite its draw.
    if (isMysqlDuplicateKeyError(error)) return;
    throw error;
  }
  const [users, loadouts] = await Promise.all([
    listUserDataForLaunchEventGame(client, game),
    event.config.rules === "RANKED"
      ? listRankedLoadoutForLaunchEventGame(client, game)
      : [],
  ]);
  const available = users.filter(
    (u) =>
      u.status === "AWAKE" &&
      !u.battleId &&
      !u.isBanned &&
      u.sector === MAP_WAKE_ISLAND_SECTOR,
  );
  if (available.length !== 2) {
    await recordLaunchFailure(
      client,
      id,
      seriesId,
      game.id,
      available.map((u) => u.userId),
    );
    return;
  }
  if (event.config.rules === "KESSEN") {
    const duel = await launchKessenTournamentDuel(client, game);
    if ("error" in duel) {
      // Only an admitted conflict proves absence; provisional overlap is a setup failure.
      const unavailable =
        "unavailableUserIds" in duel ? duel.unavailableUserIds : undefined;
      await recordLaunchFailure(
        client,
        id,
        seriesId,
        game.id,
        unavailable ? game.userIds.filter((id) => !unavailable.includes(id)) : [],
        unavailable ? undefined : duel.error,
      );
      return;
    }
    await editEvent(client, id, (e) => {
      const current = e.series.find((s) => s.id === seriesId)?.games.at(-1);
      if (current?.id === game.id && current.status === "STARTING")
        current.status = "FIGHTING";
    });
    return;
  }
  const cleaned = await Promise.all(
    loadouts.map((l) => cleanRankedProhibitedSelections(client, l, jutsuEquipLimits)),
  );
  if (
    event.config.rules === "RANKED" &&
    (cleaned.length !== 2 ||
      cleaned.some(
        (l) =>
          !l.loadout.loadout.jutsuIds.length &&
          !l.loadout.loadout.weaponIds.length &&
          !l.loadout.loadout.consumableIds.length,
      ))
  ) {
    await recordLaunchFailure(
      client,
      id,
      seriesId,
      game.id,
      [],
      "Ranked loadouts must contain allowed equipped selections",
    );
    return;
  }
  const result = await initiateBattle(
    {
      client,
      userIds: [game.userIds[0]!],
      targetIds: [game.userIds[1]!],
      biome: "arena",
      tournamentGame: {
        id: game.id,
        battleId: game.battleId,
        aiOnly: event.config.rules === "AI",
      },
      userStatDistribution:
        event.config.rules === "RANKED" ? RANKED_PVP_STATS : undefined,
      targetStatDistribution:
        event.config.rules === "RANKED" ? RANKED_PVP_STATS : undefined,
      forceLoadouts: cleaned.map((l) => l.loadout),
      jutsuEquipLimits,
      autoCombatUserIds: event.config.rules === "AI" ? game.userIds : undefined,
    },
    event.config.rules === "RANKED" ? "RANKED_SPARRING" : "SPARRING",
    0,
  );
  if (!result.success) {
    await recordLaunchFailure(client, id, seriesId, game.id, [], result.message);
    return;
  }
  await editEvent(client, id, (e) => {
    const g = e.series
      .find((s) => s.id === seriesId)
      ?.games.find((g) => g.id === game.id);
    if (g?.status === "STARTING") g.status = "FIGHTING";
  });
  return {
    userIds: game.userIds,
    activity: { status: "BATTLE" as const, battleId: game.battleId },
  };
};

/** Publish a failed launch and revoke its token atomically, before recovery can claim it. */
const recordLaunchFailure = async (
  client: DrizzleClient,
  id: string,
  seriesId: string,
  gameId: string,
  available: string[],
  message?: string,
) => {
  await editEvent(
    client,
    id,
    (event) => {
      const series = event.series.find((s) => s.id === seriesId);
      const game = series?.games.at(-1);
      if (!series || !game || game.id !== gameId || !isGameInFlight(game))
        return "Game already changed";
      if (message) {
        // Setup failures do not count as a player dodge. Staff can repair loadouts and begin again.
        game.status = "COMPLETE";
        game.outcome = "DRAW";
        series.begun = false;
        audit(event, "system", `Game setup failed: ${message}`);
      } else {
        game.accepted = available;
        completeEventGame(
          event,
          series,
          available.length === 1 ? available[0]! : null,
          available.length === 1 ? "NO_SHOW" : "DOUBLE_NO_SHOW",
          Date.now(),
        );
      }
    },
    undefined,
    gameId,
  );
};

/**
 * Grant each entrant's configured rewards once. A single guarded update cannot deliver
 * rewards spanning multiple tables, so retention, the receipt and recipient grants commit
 * together. A receipt alone could lose a payout; grants without it could pay twice, and
 * cleanup must not delete receipts while a payer is in flight. Once every entrant holds a
 * receipt, `rewardsPaidAt` records the finished payout.
 */
const payEventRewards = async (client: DrizzleClient, row: EventRow) => {
  const event = row.eventData;
  if (!event || !hasUnsettledRewards(event)) return false;
  const users = [
    ...new Set(
      event.participants
        .filter((p) => p.accepted && p.seed > 0)
        .flatMap((p) => [p.userId, ...p.previousUsers.map((u) => u.userId)]),
    ),
  ];
  const receipts = await listTournamentRewardClaimForPayEventRewards(client, row);
  const unpaid = users.filter((id) => !receipts.some((r) => r.userId === id));
  let receipted = 0;
  for (const userId of unpaid) {
    const committed = await retryOnDeadlock(() =>
      client.transaction(async (database) => {
        // Claim the still-retained terminal event, preventing cleanup from removing receipts
        // while a delayed payer is in flight. The version increment also fences deletion.
        const retained = await updateTournamentForPayEventRewards(database, row);
        if (retained.rowsAffected !== 1) return false;
        try {
          await insertTournamentRewardClaimForPayEventRewards(database, row, userId);
        } catch (error) {
          if (!isMysqlDuplicateKeyError(error)) throw error;
          // Only a receipt conflict proves another payer committed; grant failures must roll back.
          return true;
        }
        const user = await findUserById(database, userId);
        // Deleted entrants are nonpayable; retain their receipt so payout can finish.
        if (!user) return true;
        const rewards = eventRewardFor(event, userId);
        if (!rewards) return true;
        await updateRewards({
          client: database,
          inTransaction: true,
          user,
          rewards: postProcessRewards(rewards, user),
          reason: `TOURNAMENT_${row.id}`,
          persistQuestData: false,
        });
        return true;
      }),
    );
    if (committed) receipted++;
  }
  if (receipted === unpaid.length)
    await updateTournamentForMarkEventRewardsPaid(client, row, Date.now());
  return true;
};

/** Synchronize events and remove expired terminal events only after pending payouts finish. */
export const maintainEventTournaments = async (client: DrizzleClient) => {
  const rows = await listTournamentForMaintainEventTournaments(client);
  for (const row of rows) {
    const event = row.lifecycle;
    if (!event) continue;
    if (
      event.finishedAt &&
      Date.now() - event.finishedAt > EVENT_TOURNAMENT_RETENTION_DAYS * 86400_000
    ) {
      // Finish any interrupted payout before removing its event and receipts.
      await syncEventTournament(client, row.id);
      const removed = await deleteTournamentForMaintainEventTournaments(client, row);
      if (removed.rowsAffected !== 1) continue;
      await Promise.all([
        deleteTournamentMatches(client, row.id),
        deleteTournamentRewardClaimForMaintainEventTournaments(client, row),
      ]);
    } else if (
      !["COMPLETED", "CANCELLED"].includes(event.status) ||
      hasUnsettledRewards(event)
    )
      await syncEventTournament(client, row.id);
  }
};
/** Freeze the account's current eligibility values for its registration or substitution. */
const snapshotFor = (
  user: NonNullable<Awaited<ReturnType<typeof fetchEventUser>>>,
): EventParticipant["snapshot"] => ({
  bracket: getExpBracket(user.experience, user.rank),
  pvpWins: user.pvpWins,
  winRate: getPvpWinRate(user.pvpWins, user.pvpLosses),
  masteredJutsu: user.masteredJutsu,
});
/** Reserve a stable bracket seat while retaining the player's eligibility snapshot. */
const makeParticipant = (
  user: NonNullable<Awaited<ReturnType<typeof fetchEventUser>>>,
  invited: boolean,
  accepted: boolean,
): EventParticipant => ({
  id: nanoid(),
  userId: user.userId,
  username: user.username,
  invited,
  accepted,
  withdrawn: false,
  seed: 0,
  snapshot: snapshotFor(user),
  previousUsers: [],
});
/** Count live registrations and reserved invitations against the shared event capacity. */
const occupiedSeats = (event: EventTournamentState) =>
  event.participants.filter((p) => !p.withdrawn).length;
/** Append a timestamped actor action to the versioned event's audit trail. */
const audit = (event: EventTournamentState, userId: string, action: string) => {
  event.audit.push({ userId, action, at: Date.now() });
};

/** Best-effort cache refresh; polling remains available when websocket delivery fails. */
const notifyEventParticipant = async (userId: string, originSocketId?: string) => {
  await Promise.allSettled([
    getServerPusher().trigger(userId, "event", {
      type: "eventTournament",
      ...(originSocketId ? { originSocketId } : {}),
    }),
  ]);
};

/** A player can only take part in an event match while free at Wake Island. */
const isReadyAtWakeIsland = (user: Pick<UserData, "status" | "battleId" | "sector">) =>
  user.status === "AWAKE" && !user.battleId && user.sector === MAP_WAKE_ISLAND_SECTOR;

/** Whether a rewarded event still needs payout work; settled and unrewarded events skip it. */
const hasUnsettledRewards = (
  event: Pick<EventTournamentState, "payRewards"> & { rewardsPaidAt?: number | null },
) => event.payRewards && !event.rewardsPaidAt;

/** Players an open event seats, as the notice participant cache lists them. */
const noticeParticipantIds = (event: EventTournamentState | null) =>
  !event || ["COMPLETED", "CANCELLED"].includes(event.status)
    ? []
    : event.participants.map((participant) => participant.userId);

/** Resolve stored seat IDs against the event's current withdrawal flags. */
const isSeatWithdrawn = (event: EventTournamentState, seatId: string | null) =>
  !!event.participants.find((p) => p.id === seatId)?.withdrawn;
