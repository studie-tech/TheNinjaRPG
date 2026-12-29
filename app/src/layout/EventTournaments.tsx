"use client";

import { sentenceCase as label } from "change-case";
import { Check } from "lucide-react";
import dynamic from "next/dynamic";
import { useState } from "react";
import { api } from "@/app/_trpc/client";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  EVENT_TOURNAMENT_READY_SECONDS,
  EVENT_TOURNAMENT_RETENTION_DAYS,
} from "@/drizzle/constants";
import { useEventTournamentNoticeCache } from "@/hooks/useEventTournamentNotices";
import { useLiveCountdown } from "@/hooks/useLiveCountdown";
import ContentBox from "@/layout/ContentBox";
import Link from "@/layout/Link";
import Loader from "@/layout/Loader";
import UserSearchSelect from "@/layout/UserSearchSelect";
import { getRewardArray } from "@/libs/objectives";
import { showMutationToast } from "@/libs/toast";
import { currentEventRound } from "@/libs/tournament/events";
import { canManageTournaments, getContentRole } from "@/utils/permissions";
import { useUserPicker } from "@/utils/search";
import { useUserDataSelector, useUserInfo } from "@/utils/UserContext";
import type { EventGame, EventTournamentState } from "@/validators/tournament";
import type { UserDeltaResponse } from "@/validators/userCache";

const TournamentEditor = dynamic(
  () =>
    import("@/layout/EventTournamentEditor").then(
      (module) => module.EventTournamentEditor,
    ),
  { loading: () => <Loader explanation="Loading tournament editor" /> },
);

/**
 * Shared player/staff view with advisory series readiness separate from match acceptance.
 * Mutations refresh details, listings and both global notice surfaces.
 */
export const EventTournaments = ({
  tournamentId,
  staff = false,
}: {
  tournamentId?: string;
  staff?: boolean;
}) => {
  const {
    data: user,
    status: userStatus,
    isSignedIn,
  } = useUserDataSelector((u) => ({
    userId: u.userId,
    role: staff ? u.role : getContentRole(u),
  }));
  const reconcile = useEventActionCache();
  const [editing, setEditing] = useState(false);
  const canManage = canManageTournaments(user?.role ?? "USER");
  if (!canManage && editing) setEditing(false);
  // Shared staff URLs give non-managers the player view and registration navigation.
  const staffView = staff && canManage;
  const basePath = staffView ? "/manual/tournaments" : "/tournaments";
  const list = api.tournament.listEvents.useQuery(undefined, {
    enabled: !tournamentId && isSignedIn,
    refetchInterval: 15000,
  });
  const details = api.tournament.getEvent.useQuery(
    { tournamentId: tournamentId ?? "" },
    {
      enabled: !!tournamentId && isSignedIn,
      // A finished event changes only through a staff action, which refreshes its own view.
      refetchInterval: (query) =>
        isTerminalEvent(query.state.data?.eventData?.status) ? false : 5000,
    },
  );
  const utils = api.useUtils();
  const refresh = async () => {
    await Promise.all([
      utils.tournament.getEvent.invalidate(),
      utils.tournament.listEvents.invalidate(),
      reconcile.refreshNotices(),
    ]);
  };
  const [message, setMessage] = useState("");
  const manage = api.tournament.manageEvent.useMutation({
    onSettled: reconcile.settle,
    onSuccess: async (result) => {
      setMessage(result.message);
      showMutationToast(result, { hideSuccess: true, hideError: true });
      await Promise.all([refresh(), reconcile.apply()]);
    },
  });
  const participate = api.tournament.participateEvent.useMutation({
    onMutate: reconcile.prepare,
    onSettled: reconcile.settle,
    onSuccess: async (result, variables, revision) => {
      setMessage(result.message);
      showMutationToast(result, { hideSuccess: true, hideError: true });
      if (result.success && ["JOIN", "ACCEPT"].includes(variables.action))
        void reconcile.markParticipant();
      await Promise.all([refresh(), reconcile.apply(result, revision)]);
    },
  });
  // The server lists drafts for managers; the player page shows them to nobody else.
  const isShown = (status?: string) => status !== "DRAFT" || canManage;
  const loadedEvent = details.data?.eventData;
  const event = isShown(loadedEvent?.status) ? loadedEvent : undefined;
  const events = list.data?.filter((row) => isShown(row.eventData?.status));
  const pending = manage.isPending || participate.isPending;
  const playerAction = (
    action: "JOIN" | "WITHDRAW" | "DECLINE" | "ACCEPT" | "READY" | "NOT_READY",
    seriesId?: string,
  ) => {
    if (tournamentId)
      participate.mutate({
        tournamentId,
        action,
        seriesId,
        originSocketId: reconcile.originSocketId(),
      });
  };
  const staffAction = (
    action: "PUBLISH" | "SEED" | "BEGIN" | "CANCEL",
    extra: { payRewards?: boolean; scheduledAt?: number; seriesId?: string } = {},
  ) => {
    if (tournamentId)
      manage.mutate({
        tournamentId,
        action,
        ...extra,
        originSocketId: reconcile.originSocketId(),
      });
  };
  // Signed-out visitors have no account to load, so they get a way in instead of a spinner.
  if (!isSignedIn)
    return (
      <ContentBox title="Tournaments" subtitle="Compete for rewards">
        <p className="mb-3">
          Sign in to see upcoming tournaments and register your ninja.
        </p>
        <div className="flex flex-wrap gap-2">
          <Button asChild>
            <Link href="/login">Sign in</Link>
          </Button>
          <Button asChild variant="outline">
            <Link href="/signup">Create an account</Link>
          </Button>
        </div>
      </ContentBox>
    );
  if (userStatus === "pending") return <Loader explanation="Loading your account" />;
  if (list.isError || details.isError)
    return (
      <ContentBox title="Tournaments">
        <p role="alert">Could not load tournaments.</p>
        <Button onClick={() => (tournamentId ? details.refetch() : list.refetch())}>
          Try again
        </Button>
      </ContentBox>
    );
  if ((tournamentId && details.isLoading) || (!tournamentId && list.isLoading))
    return <Loader explanation="Loading tournaments" />;
  if (tournamentId && !event)
    return (
      <ContentBox title="Tournament unavailable">
        <Link href="/tournaments">Back to tournaments</Link>
      </ContentBox>
    );
  if (editing && canManage)
    return (
      <TournamentEditor
        tournamentId={tournamentId}
        initial={event?.config}
        onSaved={() => {
          setEditing(false);
          void refresh();
        }}
      />
    );
  if (!event)
    return (
      <ContentBox
        title={staffView ? "Manage tournaments" : "Wake Island Tournaments"}
        subtitle="Staff-hosted competitions at the Colosseum"
        defaultBackHref={staffView ? "/manual" : "/colosseum"}
      >
        <div className="mb-4 flex flex-wrap items-center gap-3">
          <p>Register at Wake Island. Staff generate brackets and begin each round.</p>
          {staffView && <PlayerPageHint href="/tournaments" />}
          {canManage && (
            <Button onClick={() => setEditing(true)}>Create tournament</Button>
          )}
        </div>
        <div className="grid gap-4 md:grid-cols-2">
          {events?.map(
            (row) =>
              row.eventData && (
                <Link
                  key={row.id}
                  href={`${basePath}/${row.id}`}
                  className="rounded-lg border bg-card p-4 text-card-foreground hover:bg-accent"
                >
                  <div className="flex items-start justify-between gap-3">
                    <h2 className="font-bold text-lg">{row.eventData.config.name}</h2>
                    <Badge variant="outline">{label(row.eventData.status)}</Badge>
                  </div>
                  <p className="mt-2 text-sm">{row.eventData.config.description}</p>
                  <p className="mt-3 text-muted-foreground text-sm">
                    {label(row.eventData.config.format)} ·{" "}
                    {label(row.eventData.config.rules)} rules ·{" "}
                    {row.eventData.participantCount}/{row.eventData.config.capacity}{" "}
                    slots
                  </p>
                  <p className="text-muted-foreground text-xs">
                    Registration closes{" "}
                    {date(row.eventData.config.registrationClosesAt)}
                  </p>
                </Link>
              ),
          )}
        </div>
        {!events?.length && (
          <p className="rounded-lg border border-dashed p-8 text-center text-muted-foreground">
            No tournaments have been announced.
          </p>
        )}
        <p className="mt-4 text-muted-foreground text-xs">
          Completed brackets remain available for {EVENT_TOURNAMENT_RETENTION_DAYS}{" "}
          days.
        </p>
      </ContentBox>
    );
  const seat = event.participants.find(
    (p) => p.userId === user?.userId && !p.withdrawn,
  );
  const rounds = [...new Set(event.series.map((s) => s.round))].sort((a, b) => a - b);
  const currentRound = currentEventRound(event);
  const seatName = (id: string | null) =>
    event.participants.find((p) => p.id === id)?.username ??
    "Bye / no advancing player";
  return (
    <ContentBox
      title={event.config.name}
      subtitle="Wake Island Colosseum"
      defaultBackHref={basePath}
    >
      {staffView && <PlayerPageHint href={`/tournaments/${tournamentId}`} />}
      <div className="mb-4 flex flex-wrap gap-2">
        <Badge>{label(event.status)}</Badge>
        <Badge variant="outline">{label(event.config.format)}</Badge>
        <Badge variant="outline">{label(event.config.rules)} rules</Badge>
        <Badge variant="outline">{label(event.config.registration)}</Badge>
        <Badge variant="outline">{label(event.config.scheduling)}</Badge>
      </div>
      <p>{event.config.description}</p>
      {event.config.rules === "KESSEN" && (
        <p>
          Complete Lemu’s first lesson and finish active Kessen matches before readying
          up. Each unrated duel uses your newest playable saved deck or the daily
          loaner. Play in the{" "}
          <Link href="/kessen?tab=duels" className="underline">
            Card Hall
          </Link>
          .
        </p>
      )}
      <p className="mt-2 text-sm">
        Registration closes {date(event.config.registrationClosesAt)}. Event ends{" "}
        {date(event.config.endsAt)}.
      </p>
      <p className="mt-2 text-muted-foreground text-sm">
        Best of {event.config.bestOf}, with round overrides shown below. Each game has a{" "}
        {EVENT_TOURNAMENT_READY_SECONDS / 60}-minute ready check. Be awake and available
        at Wake Island to accept. AI rules can be edited between games. Exhibition
        matches award no ordinary combat progression or PvP statistics.
      </p>
      {event.config.format === "ROUND_ROBIN" && (
        <p className="mt-2 text-sm">
          Standings use series wins, then game wins, then original seed to break ties.
        </p>
      )}
      {event.scheduledRoundAt && (
        <p className="mt-2 font-semibold">
          Next round scheduled for {date(event.scheduledRoundAt)}
        </p>
      )}
      {message && (
        <p role="status" className="my-3 rounded-md border p-3">
          {message}
        </p>
      )}
      <div className="my-4 rounded-lg border p-4">
        <h2 className="font-bold">
          Registration · {event.participants.filter((p) => !p.withdrawn).length}/
          {event.config.capacity} slots reserved
        </h2>
        <p className="text-sm">
          PvP brackets {event.config.minBracket}–{event.config.maxBracket}; at least{" "}
          {event.config.minPvpWins} PvP wins, {event.config.minWinRate}% win rate and{" "}
          {event.config.minMasteredJutsu} mastered jutsu.
        </p>
        <p className="text-muted-foreground text-xs">
          Eligibility is frozen when you register. Invitations reserve a slot and
          require acceptance.
        </p>
        {event.status === "REGISTRATION" && !seat?.accepted && (
          <div className="mt-3 space-y-2">
            {details.data?.eligibility.map((reason) => (
              <p key={reason} className="text-destructive text-sm">
                {reason}
              </p>
            ))}
            <Button
              disabled={pending || !!details.data?.eligibility.length}
              onClick={() => playerAction("JOIN")}
            >
              {seat?.invited ? "Accept invitation" : "Join tournament"}
            </Button>
            {seat?.invited && (
              <Button
                variant="outline"
                className="ml-2"
                disabled={pending}
                onClick={() => playerAction("DECLINE")}
              >
                Decline invitation
              </Button>
            )}
          </div>
        )}
        {seat?.accepted && !["COMPLETED", "CANCELLED"].includes(event.status) && (
          <Button
            className="mt-3"
            variant="outline"
            disabled={pending}
            onClick={() => playerAction("WITHDRAW")}
          >
            Withdraw from tournament
          </Button>
        )}
        <section
          className="mt-4 grid gap-4 sm:grid-cols-2"
          aria-label="Tournament invitation status"
        >
          {[true, false].map((accepted) => {
            const participants = event.participants.filter(
              (p) => !p.withdrawn && p.accepted === accepted,
            );
            return (
              <section key={String(accepted)}>
                <h3 className="mb-2 font-semibold text-sm">
                  {accepted ? "Confirmed participants" : "Pending invitations"} (
                  {participants.length})
                </h3>
                <div className="flex flex-wrap gap-2">
                  {participants.map((p) => (
                    <Badge variant={accepted ? "secondary" : "outline"} key={p.id}>
                      {accepted && (
                        <Check className="mr-1 h-3 w-3" aria-hidden="true" />
                      )}
                      {p.seed ? `#${p.seed} ` : ""}
                      {p.username}
                    </Badge>
                  ))}
                  {!participants.length && (
                    <p className="text-muted-foreground text-sm">None</p>
                  )}
                </div>
              </section>
            );
          })}
        </section>
      </div>
      {canManage && (
        <StaffTournamentControls
          event={event}
          currentRound={currentRound}
          tournamentId={tournamentId ?? ""}
          pending={pending}
          refresh={refresh}
          onEdit={() => setEditing(true)}
          onAction={staffAction}
        />
      )}
      <details className="my-4 rounded-lg border p-3">
        <summary className="cursor-pointer font-bold">Tournament rewards</summary>
        <p className="my-2 text-muted-foreground text-sm">
          Rewards are paid after the entire event completes. Per-win rewards count
          series wins with played games. Cancellation can pay earned participation and
          series-win rewards.
        </p>
        {Object.entries(event.config.rewards).map(([key, reward]) => (
          <div key={key} className="mb-2">
            <h3 className="font-semibold">{label(key)}</h3>
            <p className="text-sm">
              {getRewardArray(reward).join(", ") || "No rewards"}
            </p>
          </div>
        ))}
      </details>
      {!!event.standings.length && (
        <div className="mb-4 rounded-lg border p-4">
          <h2 className="font-bold">Final standings</h2>
          {event.standings.map((id, i) => (
            <p key={id ?? `empty-${i}`}>
              {i + 1}. {id ? seatName(id) : "No placement"}
            </p>
          ))}
        </div>
      )}
      <div className="space-y-6">
        {rounds.map((round) => (
          <section key={round}>
            <h2 className="mb-2 font-bold text-lg">Round {round}</h2>
            <div className="grid gap-3 lg:grid-cols-2">
              {event.series
                .filter((s) => s.round === round)
                .map((series) => {
                  const game = series.games.at(-1);
                  const inSeries = !!seat && series.seats.includes(seat.id);
                  // Readiness tracks players, while bracket rows use stable seat IDs.
                  const readySeatIds = new Set(
                    event.participants
                      .filter(
                        (participant) =>
                          !participant.withdrawn &&
                          series.readyUserIds?.includes(participant.userId),
                      )
                      .map((participant) => participant.id),
                  );
                  return (
                    <div
                      className={`rounded-lg border p-4 ${inSeries && !series.complete ? "border-orange-500 bg-orange-500/5" : "bg-card"}`}
                      key={series.id}
                    >
                      <div className="flex justify-between gap-2">
                        <Badge variant="outline">{label(series.bracket)}</Badge>
                        <span className="text-muted-foreground text-sm">
                          Best of {series.bestOf}
                        </span>
                      </div>
                      <div className="my-3 space-y-2">
                        {series.seats.map((id, i) => (
                          <div
                            key={`${series.id}-${i}`}
                            className="flex justify-between gap-2"
                          >
                            <span
                              className={
                                series.complete && id === series.winnerId
                                  ? "font-bold text-orange-500"
                                  : ""
                              }
                            >
                              {series.resolved
                                ? seatName(id)
                                : "Awaiting previous match"}
                              {!series.begun &&
                                !series.complete &&
                                series.round === currentRound &&
                                id &&
                                readySeatIds.has(id) && (
                                  <span className="ml-2 inline-flex items-center gap-1 text-green-600 dark:text-green-400">
                                    <Check className="h-4 w-4" aria-hidden="true" />{" "}
                                    Ready
                                  </span>
                                )}
                            </span>
                            <b>{series.scores[i]}</b>
                          </div>
                        ))}
                      </div>
                      {series.complete ? (
                        <p className="text-sm">
                          {series.winnerId
                            ? `Advances: ${seatName(series.winnerId)}`
                            : "No advancing player"}
                        </p>
                      ) : event.status === "CANCELLED" ? (
                        <p className="text-sm">Cancelled</p>
                      ) : game?.status === "READY" ? (
                        <ReadyCheck
                          game={game}
                          gameNumber={series.games.length}
                          userId={user?.userId ?? ""}
                          inSeries={inSeries}
                          pending={pending}
                          onAccept={() => playerAction("ACCEPT", series.id)}
                        />
                      ) : game?.status === "FIGHTING" ? (
                        <Link
                          className="font-semibold text-orange-500 underline"
                          href={
                            event.config.rules === "KESSEN"
                              ? inSeries
                                ? "/kessen?tab=duels"
                                : `/kessen/watch/${game.battleId}`
                              : inSeries
                                ? "/combat"
                                : `/battlelog/${game.battleId}`
                          }
                        >
                          {inSeries ? "Enter battle" : "Spectate live"}
                        </Link>
                      ) : (
                        <p className="text-muted-foreground text-sm">
                          {game?.status === "STARTING"
                            ? "Starting battle…"
                            : series.scheduledAt
                              ? `Scheduled ${date(series.scheduledAt)}`
                              : "Waiting for staff to begin"}
                        </p>
                      )}
                      {inSeries &&
                        seat?.accepted &&
                        !series.begun &&
                        !series.complete &&
                        series.resolved &&
                        series.round === currentRound &&
                        ["PREPARED", "RUNNING"].includes(event.status) && (
                          <div className="mt-3 space-y-2">
                            <p className="text-muted-foreground text-sm">
                              Let staff know you are ready for this series. Staff still
                              begin the match.
                            </p>
                            <Button
                              variant="outline"
                              disabled={pending}
                              onClick={() =>
                                playerAction(
                                  series.readyUserIds?.includes(user?.userId ?? "")
                                    ? "NOT_READY"
                                    : "READY",
                                  series.id,
                                )
                              }
                            >
                              {series.readyUserIds?.includes(user?.userId ?? "")
                                ? "Cancel ready"
                                : "Ready for next round"}
                            </Button>
                          </div>
                        )}
                      {canManage &&
                        event.config.scheduling === "SEQUENTIAL" &&
                        ["PREPARED", "RUNNING"].includes(event.status) &&
                        series.round === currentRound &&
                        !series.begun &&
                        !series.complete &&
                        series.resolved && (
                          <Button
                            className="mt-2"
                            variant="outline"
                            disabled={pending}
                            onClick={() =>
                              staffAction("BEGIN", { seriesId: series.id })
                            }
                          >
                            Begin series
                          </Button>
                        )}
                      {!!series.games.length && (
                        <details className="mt-3 text-xs">
                          <summary className="cursor-pointer">Game history</summary>
                          {series.games.map((g, i) => (
                            <p key={g.id}>
                              Game {i + 1}: {label(g.outcome ?? g.status)}
                              {g.winnerId
                                ? ` · ${event.participants.find((p) => p.userId === g.winnerId)?.username ?? g.winnerId}`
                                : ""}
                              {g.outcome === "BATTLE" && (
                                <>
                                  {" "}
                                  ·{" "}
                                  <Link
                                    href={
                                      event.config.rules === "KESSEN"
                                        ? `/kessen/watch/${g.battleId}`
                                        : `/battlelog/${g.battleId}`
                                    }
                                    className="underline"
                                  >
                                    {event.config.rules === "KESSEN"
                                      ? "Duel replay"
                                      : "Battle log"}
                                  </Link>
                                </>
                              )}
                            </p>
                          ))}
                        </details>
                      )}
                    </div>
                  );
                })}
            </div>
          </section>
        ))}
      </div>
      {canManage && (
        <details className="mt-5 rounded-lg border p-3">
          <summary className="cursor-pointer font-bold">Staff audit log</summary>
          {[...event.audit].reverse().map((a, i) => (
            <p className="text-xs" key={`${a.at}-${i}`}>
              {date(a.at)} · {a.action} · {a.userId}
            </p>
          ))}
        </details>
      )}
    </ContentBox>
  );
};

/** Point staff at the player URL so shared links open the page with registration. */
const PlayerPageHint = ({ href }: { href: string }) => (
  <p className="mb-3 w-full rounded-md border border-dashed p-2 text-sm">
    Staff view. Players register on the{" "}
    <Link className="font-bold text-orange-500 underline" href={href}>
      player page
    </Link>
    ; share that link with them, not this one.
  </p>
);

/** Show the current game's acceptance window, including the delay between series games. */
const ReadyCheck = ({
  game,
  gameNumber,
  userId,
  inSeries,
  pending,
  onAccept,
}: {
  game: EventGame;
  gameNumber: number;
  userId: string;
  inSeries: boolean;
  pending: boolean;
  onAccept: () => void;
}) => {
  const { timeDiff } = useUserInfo();
  const seconds = useLiveCountdown((game.deadline - (Date.now() - timeDiff)) / 1000);
  // Re-read each render; the live countdown ticks every second while the window is open
  const isOpen = Date.now() - timeDiff >= game.opensAt;
  const accepted = game.accepted.includes(userId);
  return (
    <div className="space-y-2">
      <p className="text-sm">
        Game {gameNumber}:{" "}
        {!isOpen
          ? `Opens ${date(game.opensAt)}`
          : `Accept by ${date(game.deadline)} (${Math.ceil(seconds)}s)`}
      </p>
      <p className="text-sm">
        {game.accepted.length}/2 accepted{accepted ? " · You accepted" : ""}
      </p>
      {inSeries && (
        <Button
          disabled={pending || !isOpen || seconds <= 0 || accepted}
          onClick={onAccept}
        >
          Accept match
        </Button>
      )}
    </div>
  );
};

/** Staff roster and scheduling actions, using the same current round as the series cards. */
const StaffTournamentControls = ({
  event,
  currentRound,
  tournamentId,
  pending: lifecyclePending,
  refresh,
  onEdit,
  onAction,
}: {
  event: EventTournamentState;
  currentRound: number;
  tournamentId: string;
  pending: boolean;
  refresh: () => Promise<void>;
  onEdit: () => void;
  onAction: (
    action: "PUBLISH" | "SEED" | "BEGIN" | "CANCEL",
    extra?: { payRewards?: boolean; scheduledAt?: number; seriesId?: string },
  ) => void;
}) => {
  const [scheduledAt, setScheduledAt] = useState("");
  const [seatId, setSeatId] = useState("");
  const [message, setMessage] = useState("");
  const { methods: form } = useUserPicker();
  const reconcile = useEventActionCache();
  const mutation = api.tournament.manageEvent.useMutation({
    onSettled: reconcile.settle,
    onSuccess: async (result) => {
      setMessage(result.message);
      showMutationToast(result, { hideSuccess: true, hideError: true });
      await Promise.all([refresh(), reconcile.apply()]);
    },
  });
  // Roster and lifecycle actions edit the same event, so either one blocks the other.
  const pending = lifecyclePending || mutation.isPending;
  const applyRoster = (action: "INVITE" | "REMOVE_INVITE" | "SUBSTITUTE") =>
    mutation.mutate({
      tournamentId,
      action,
      seatId: seatId || undefined,
      userId: form.getValues("users")[0]?.userId,
      originSocketId: reconcile.originSocketId(),
    });
  if (event.status === "COMPLETED") return null;
  if (event.status === "CANCELLED")
    return !event.payRewards ? (
      <div className="my-4 rounded-lg border p-4">
        <p className="mb-2">
          This tournament was cancelled without rewards. Staff may still pay earned
          participation and series-win rewards.
        </p>
        <Button
          disabled={pending}
          onClick={() => onAction("CANCEL", { payRewards: true })}
        >
          Pay earned cancellation rewards
        </Button>
      </div>
    ) : null;
  return (
    <div className="my-4 space-y-3 rounded-lg border border-orange-500/50 p-4">
      <h2 className="font-bold">Staff controls</h2>
      <div className="flex flex-wrap gap-2">
        {event.status === "DRAFT" && (
          <>
            <Button onClick={onEdit}>Edit draft</Button>
            <Button disabled={pending} onClick={() => onAction("PUBLISH")}>
              Open registration
            </Button>
          </>
        )}
        {event.status === "REGISTRATION" && (
          <Button disabled={pending} onClick={() => onAction("SEED")}>
            Close registration & generate bracket
          </Button>
        )}
        {["PREPARED", "RUNNING"].includes(event.status) && (
          <Button disabled={pending} onClick={() => onAction("BEGIN")}>
            {event.config.scheduling === "SEQUENTIAL"
              ? "Begin next series"
              : "Begin round"}
          </Button>
        )}
      </div>
      {["PREPARED", "RUNNING"].includes(event.status) && (
        <div className="flex flex-wrap items-end gap-2">
          <label htmlFor="event-scheduled-start" className="space-y-1 text-sm">
            Schedule next round / series
            <Input
              id="event-scheduled-start"
              type="datetime-local"
              value={scheduledAt}
              onChange={(e) => setScheduledAt(e.target.value)}
            />
          </label>
          <Button
            variant="outline"
            disabled={pending || !scheduledAt}
            onClick={() =>
              onAction("BEGIN", {
                scheduledAt: new Date(scheduledAt).getTime(),
                seriesId:
                  event.config.scheduling === "SEQUENTIAL"
                    ? event.series.find(
                        (s) =>
                          s.round === currentRound &&
                          !s.complete &&
                          !s.begun &&
                          s.resolved,
                      )?.id
                    : undefined,
              })
            }
          >
            Schedule start
          </Button>
        </div>
      )}
      {event.status !== "DRAFT" && (
        <details>
          <summary className="cursor-pointer font-semibold">
            Invitations & substitutions
          </summary>
          <div className="mt-3 space-y-3">
            <UserSearchSelect
              useFormMethods={form}
              showYourself
              showAi={false}
              maxUsers={1}
              label="Player"
            />
            <label className="block text-sm">
              Existing seat (for overwrite, removal or substitution)
              <select
                className="mt-1 block w-full rounded-md border bg-background p-2"
                value={seatId}
                onChange={(e) => setSeatId(e.target.value)}
              >
                <option value="">New invitation</option>
                {event.participants.map((p) => (
                  <option value={p.id} key={p.id}>
                    {p.username}
                    {p.withdrawn ? " (withdrawn)" : !p.accepted ? " (invited)" : ""}
                  </option>
                ))}
              </select>
            </label>
            <div className="flex flex-wrap gap-2">
              {event.status === "REGISTRATION" ? (
                <>
                  <Button disabled={pending} onClick={() => applyRoster("INVITE")}>
                    Invite / overwrite invitation
                  </Button>
                  <Button
                    variant="outline"
                    disabled={pending || !seatId}
                    onClick={() => applyRoster("REMOVE_INVITE")}
                  >
                    Withdraw invitation
                  </Button>
                </>
              ) : (
                <Button
                  disabled={pending || !seatId}
                  onClick={() => applyRoster("SUBSTITUTE")}
                >
                  Substitute player in seat
                </Button>
              )}
            </div>
            {message && (
              <p role="status" className="text-sm">
                {message}
              </p>
            )}
          </div>
        </details>
      )}
      <details>
        <summary className="cursor-pointer text-destructive">Cancel tournament</summary>
        <p className="my-2 text-sm">
          Cancellation closes the tournament. Finish active games first. Choose whether
          earned participation and series-win rewards are paid.
        </p>
        <div className="flex flex-wrap gap-2">
          <Button
            variant="destructive"
            disabled={pending}
            onClick={() => onAction("CANCEL", { payRewards: false })}
          >
            Cancel without rewards
          </Button>
          <Button
            variant="outline"
            disabled={pending}
            onClick={() => onAction("CANCEL", { payRewards: true })}
          >
            Cancel and pay earned rewards
          </Button>
        </div>
      </details>
    </div>
  );
};

/** Display event timestamps in the player's browser locale and time zone. */
const date = (value: number) => new Date(value).toLocaleString();

/** Completed and cancelled events no longer advance on their own. */
const isTerminalEvent = (status: EventTournamentState["status"] | undefined) =>
  status === "COMPLETED" || status === "CANCELLED";

/** Reconcile synchronized launches, rewards and participation through the profile query. */
const useEventActionCache = () => {
  const { pusher, prepareUserUpdate, updateUser } = useUserInfo();
  const utils = api.useUtils();
  const { refreshEventTournamentNotices, markEventParticipant } =
    useEventTournamentNoticeCache();
  return {
    originSocketId: () => pusher?.connection.socket_id,
    prepare: prepareUserUpdate,
    refreshNotices: refreshEventTournamentNotices,
    markParticipant: markEventParticipant,
    // Preserve the global error toast while recovering an action whose response was lost.
    settle: (_result: unknown, error: unknown) => {
      if (error)
        return Promise.all([
          utils.profile.getUser.invalidate(),
          utils.tournament.getEvent.invalidate(),
          utils.tournament.listEvents.invalidate(),
          refreshEventTournamentNotices(),
        ]);
    },
    apply: (result?: UserDeltaResponse, revision?: number) =>
      updateUser(result, { revision }),
  };
};
