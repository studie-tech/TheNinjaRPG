"use client";

import { useEffect, useRef } from "react";
import { api } from "@/app/_trpc/client";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import {
  TERRITORY_WAR_AI_POINTS,
  TERRITORY_WAR_BOOST_HOURS,
  TERRITORY_WAR_BOOST_PERCENT,
  TERRITORY_WAR_DURATION_MINUTES,
  TERRITORY_WAR_INTERVAL_HOURS,
  TERRITORY_WAR_PVP_POINTS,
  TERRITORY_WAR_TARGET_POINTS,
  TERRITORY_WAR_TEAM_SIZE,
  TERRITORY_WAR_TOKEN_REWARD,
} from "@/drizzle/constants";
import { useCombatEntry } from "@/hooks/combatEntry";
import { useNavigationRouter as useRouter } from "@/hooks/navigation";
import { useRefreshAt } from "@/hooks/useRefreshAt";
import ContentBox from "@/layout/ContentBox";
import Countdown from "@/layout/Countdown";
import Link from "@/layout/Link";
import Loader from "@/layout/Loader";
import { canAttemptAwakeAction } from "@/libs/actionReadiness";
import { showMutationToast } from "@/libs/toast";
import { pushToCombat } from "@/utils/routing";
import { useRequiredUserDataSelector } from "@/utils/UserContext";
import type { UserDeltaResponse } from "@/validators/userCache";

/** Live standings/lobbies, with server-clock deadline refresh and recoverable action feedback. */
export function TerritoryWarScreen() {
  const {
    data: user,
    timeDiff,
    updateUser,
    prepareUserUpdate,
  } = useRequiredUserDataSelector((profile) => ({
    userId: profile.userId,
    username: profile.username,
    sector: profile.sector,
    status: profile.status,
    autoWakeUp: profile.autoWakeUp,
  }));
  const router = useRouter();
  const { prepareCombatEntry, loadBattle } = useCombatEntry();
  const utils = api.useUtils();
  const ownTeamRef = useRef<HTMLDivElement>(null);
  // Standings and lobbies move while an event runs; between events the deadline refresh
  // below reads the opening, and the slow poll covers a scheduler that opens it late.
  const current = api.territoryWar.getCurrent.useQuery(undefined, {
    refetchInterval: (query) =>
      isEventRunning(query.state.data?.event, timeDiff) ? 10000 : 60000,
  });
  const onSuccess = async (
    result: UserDeltaResponse,
    _variables: unknown,
    revision: number | undefined,
  ) => {
    // Battle launch can settle timed work before returning an expected rejection.
    await updateUser(result, { revision });
    showMutationToast(
      { ...result, message: result.message ?? "Updated team" },
      { hideSuccess: true },
    );
    await utils.territoryWar.invalidate();
  };
  const create = api.territoryWar.createTeam.useMutation({
    onSuccess,
    onMutate: prepareUserUpdate,
  });
  const join = api.territoryWar.joinTeam.useMutation({
    onSuccess,
    onMutate: prepareUserUpdate,
  });
  const leave = api.territoryWar.leaveTeam.useMutation({
    onSuccess,
    onMutate: prepareUserUpdate,
  });
  const start = api.territoryWar.startBattle.useMutation({
    onMutate: () => {
      prepareCombatEntry();
      return prepareUserUpdate();
    },
    onSuccess: async (result, variables, revision) => {
      if (result.success && result.battleId) {
        loadBattle(result.battleId);
        await updateUser(result, { revision, delta: result.userDelta });
        pushToCombat(router, result.battleId);
      } else await onSuccess(result, variables, revision);
    },
  });
  useRefreshAt(
    [current.data?.event?.endsAt, current.data?.boostUntil, current.data?.nextStartsAt],
    () => void current.refetch(),
    timeDiff,
  );
  const pending =
    create.isPending || join.isPending || leave.isPending || start.isPending;
  const {
    event,
    teams = [],
    scores = [],
    competitor,
    boostUntil,
    nextStartsAt,
  } = current.data ?? {};
  const active = isEventRunning(event, timeDiff);
  const ownTeam = teams.find((team) =>
    team.queue.some((member) => member.userId === user?.userId),
  );
  const ownTeamId = ownTeam?.id;
  useEffect(() => {
    // Removing earlier lobbies after a join can leave the retained team above the viewport.
    const row = ownTeamRef.current;
    if (!ownTeamId || !row) return;
    const bounds = row.getBoundingClientRect();
    if (bounds.top < 0 || bounds.bottom > window.innerHeight) {
      row.scrollIntoView({ block: "center" });
    }
  }, [ownTeamId]);
  const inSector = user?.sector === event?.sector;
  return (
    <ContentBox
      title="Territory Wars"
      subtitle="One battlefield. Every village and faction."
      defaultBackHref="/travel"
    >
      <div className="space-y-5">
        {current.isLoading && <Loader explanation="Loading Territory War" />}
        {current.error && (
          <Alert variant="destructive">
            <AlertDescription>
              Unable to load Territory Wars.{" "}
              <Button variant="outline" onClick={() => void current.refetch()}>
                Try again
              </Button>
            </AlertDescription>
          </Alert>
        )}
        {boostUntil && boostUntil.getTime() > Date.now() - timeDiff && (
          <Alert>
            <AlertDescription>
              <p>
                Victory bonus: +{TERRITORY_WAR_BOOST_PERCENT}% training and profession
                experience, and {TERRITORY_WAR_BOOST_PERCENT}% shorter crafting and
                cooking. Ends in{" "}
                <Countdown targetDate={boostUntil} timeDiff={timeDiff} />.
              </p>
            </AlertDescription>
          </Alert>
        )}
        {active && event ? (
          <section
            className="space-y-3 rounded-lg border bg-popover p-4"
            aria-label="Active Territory War"
          >
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="font-bold text-xl">Sector {event.sector}</h2>
                <p>
                  Closes in{" "}
                  <Countdown
                    targetDate={event.endsAt}
                    timeDiff={timeDiff}
                    onEndShow="Closed"
                  />
                </p>
              </div>
              <Link
                href={`/travel?sector=${event.sector}`}
                className="font-semibold text-orange-600 underline"
              >
                View sector on map
              </Link>
            </div>
            <p>
              You represent <b>{competitor?.name}</b>. Defeat the War Camp guardian for{" "}
              {TERRITORY_WAR_AI_POINTS} points per winning teammate, or win PvP here for{" "}
              {TERRITORY_WAR_PVP_POINTS} points per opponent. These PvP wins also
              advance PvP missions.
            </p>
            {!inSector && (
              <p className="text-muted-foreground">
                Travel to sector {event.sector} to form or join a guardian team.
              </p>
            )}
            {user?.status === "BATTLE" && (
              <Link href="/combat" className="underline">
                Return to your battle
              </Link>
            )}
            {!ownTeam && (
              <Button
                disabled={pending || !inSector || !canAttemptAwakeAction(user)}
                loading={create.isPending}
                onClick={() => create.mutate({ eventId: event.id })}
              >
                Create guardian team
              </Button>
            )}
            <fieldset className="min-w-0 space-y-3">
              <legend className="sr-only">Guardian teams</legend>
              {teams
                .filter(
                  (team) =>
                    team.queue.length > 0 && (!ownTeam || team.id === ownTeam.id),
                )
                .map((team) => {
                  const joined = team.id === ownTeam?.id;
                  return (
                    <div
                      key={team.id}
                      ref={joined ? ownTeamRef : undefined}
                      className="flex flex-wrap items-center justify-between gap-3 rounded-md border p-3"
                    >
                      <div>
                        <b>
                          {joined ? "Your team" : "Open team"} · {team.queue.length}/
                          {TERRITORY_WAR_TEAM_SIZE}
                        </b>
                        <p className="text-sm">
                          {team.queue.map((member) => member.user.username).join(", ")}
                        </p>
                      </div>
                      <div className="flex gap-2">
                        {joined ? (
                          <>
                            <Button
                              disabled={pending || !inSector}
                              loading={start.isPending}
                              onClick={() => start.mutate({ teamId: team.id })}
                            >
                              Attack guardian
                            </Button>
                            <Button
                              variant="outline"
                              disabled={pending}
                              loading={leave.isPending}
                              onClick={() => leave.mutate({ teamId: team.id })}
                            >
                              Leave
                            </Button>
                          </>
                        ) : (
                          <Button
                            variant="outline"
                            disabled={
                              pending ||
                              !!ownTeam ||
                              !inSector ||
                              !canAttemptAwakeAction(user) ||
                              team.queue.length >= TERRITORY_WAR_TEAM_SIZE
                            }
                            loading={
                              join.isPending && join.variables?.teamId === team.id
                            }
                            onClick={() => join.mutate({ teamId: team.id })}
                          >
                            Join team
                          </Button>
                        )}
                      </div>
                    </div>
                  );
                })}
            </fieldset>
            {ownTeam && (
              <p className="text-muted-foreground text-sm">
                Start with one to {TERRITORY_WAR_TEAM_SIZE} players from your
                competitor. Each team fights one guardian.
              </p>
            )}
          </section>
        ) : (
          !current.isLoading &&
          !current.error && (
            <section className="rounded-lg border p-4">
              <h2 className="font-semibold">No Territory War is active</h2>
              {nextStartsAt ? (
                <p>
                  Next event in{" "}
                  <Countdown
                    targetDate={nextStartsAt}
                    timeDiff={timeDiff}
                    onEndShow="a moment"
                  />
                  .
                </p>
              ) : (
                <p>
                  The next guardian will be announced here and in global notifications.
                </p>
              )}
              {event && !scores.some((score) => score.rewarded) && (
                <p>
                  {event.resolvedAt
                    ? "No rewards were awarded."
                    : "Results are being finalized."}
                </p>
              )}
            </section>
          )
        )}
        <section className="space-y-2" aria-label="Territory War standings">
          <h2 className="font-bold text-lg">
            {active ? "Live standings" : "Latest standings"} · First to{" "}
            {TERRITORY_WAR_TARGET_POINTS}
          </h2>
          {scores.length ? (
            <div className="overflow-x-auto">
              <table className="w-full text-left">
                <thead>
                  <tr className="border-b">
                    <th className="p-2">Competitor</th>
                    <th className="p-2 text-right">Points</th>
                    <th className="p-2">Result</th>
                  </tr>
                </thead>
                <tbody>
                  {scores.map((score) => (
                    <tr key={score.competitorId} className="border-b">
                      <td className="p-2">
                        {score.name}
                        {score.competitorId === competitor?.id ? " (you)" : ""}
                      </td>
                      <td className="p-2 text-right font-semibold tabular-nums">
                        {score.points}
                      </td>
                      <td className="p-2">
                        {score.rewarded
                          ? "Winner"
                          : active
                            ? "Competing"
                            : event?.resolvedAt
                              ? "Finished"
                              : "Finalizing"}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <p className="text-muted-foreground">No points scored yet.</p>
          )}
        </section>
        <section className="space-y-2 rounded-lg border p-4">
          <h2 className="font-semibold">Victory spoils</h2>
          <p>
            {TERRITORY_WAR_TOKEN_REWARD.toLocaleString()} tokens for the winning
            village, Syndicate, hideout or stronghold. Factions without a settlement
            receive the same amount in clan points.
          </p>
          <p>
            Members receive +{TERRITORY_WAR_BOOST_PERCENT}% to all training and
            profession experience, with {TERRITORY_WAR_BOOST_PERCENT}% shorter crafting
            and cooking, for {TERRITORY_WAR_BOOST_HOURS} hour. These bonuses stack with
            other boosts.
          </p>
          <p className="text-muted-foreground text-sm">
            Events last up to {TERRITORY_WAR_DURATION_MINUTES} minutes and end as soon
            as a competitor reaches {TERRITORY_WAR_TARGET_POINTS} points. At the
            deadline, the highest positive score wins. Tied winners share rewards; no
            points means no rewards. The next event starts{" "}
            {TERRITORY_WAR_INTERVAL_HOURS} hours after the previous one ends.
            Unaffiliated outlaws represent Syndicate.
          </p>
        </section>
      </div>
    </ContentBox>
  );
}

/** Whether the event still admits lobbies and scores, on the account's server clock. */
const isEventRunning = (
  event: { resolvedAt: Date | null; endsAt: Date } | null | undefined,
  timeDiff: number,
) => !!event && !event.resolvedAt && event.endsAt.getTime() > Date.now() - timeDiff;
