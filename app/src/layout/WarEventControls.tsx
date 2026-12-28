"use client";
import type { ReactNode } from "react";
import type { RouterOutputs } from "@/app/_trpc/client";
import { Button } from "@/components/ui/button";
import { useRefreshAt } from "@/hooks/useRefreshAt";
import type { useWarPanelActions } from "@/hooks/useWarPanelActions";
import Countdown from "@/layout/Countdown";
import Link from "@/layout/Link";
import { isWorldWar } from "@/libs/objectiveWar";
import { secondsFromDate } from "@/utils/time";
import type { WarRules } from "@/validators/war";

/** Claimed groups count toward capacity even when their seats are no longer public. */
export const CypherBossLobby = ({
  data,
  hunt,
  rules: {
    cypherHuntLobbySeconds: lobbySeconds,
    cypherHuntMaxConcurrentTeams: maxTeams,
  },
  actions: {
    user,
    timeDiff,
    pusher,
    anyPending: busy,
    joinCypher,
    leaveCypher,
    startCypher,
  },
  isClosed = false,
  onNavigate,
}: {
  data: Pick<ObjectiveInfo, "war" | "cypherTeams" | "userCypherTeamId">;
  hunt: ObjectiveInfo["cypherHunts"][number];
  rules: Pick<WarRules, "cypherHuntLobbySeconds" | "cypherHuntMaxConcurrentTeams">;
  actions: ReturnType<typeof useWarPanelActions>;
  isClosed?: boolean;
  onNavigate?: () => void;
}) => {
  const isWorld = isWorldWar(data.war);
  const teams = data.cypherTeams
    .filter((team) => team.attackerEntityId === hunt.id)
    .map((team) => {
      const isMember = team.id === data.userCypherTeamId;
      const isFull = team.queue.length >= team.raidMaxPlayers;
      const readyAt =
        !isFull && (!isWorld || isMember)
          ? secondsFromDate(lobbySeconds, team.createdAt)
          : null;
      return { team, isMember, isFull, readyAt };
    });
  // Only visible countdowns need a local render when the lobby wait expires.
  useRefreshAt(
    teams.map(({ readyAt }) => readyAt),
    () => undefined,
    timeDiff,
    !!user && hunt.sector !== null,
  );
  if (!user || hunt.sector === null) return null;
  const now = Date.now() - timeDiff;
  const isEligible = !data.userCypherTeamId && user.sector === hunt.sector;
  const isDisabled = isClosed || busy;
  const joining = joinCypher.isPending ? joinCypher.variables : undefined;
  const create = !data.userCypherTeamId && (
    <Button
      size="sm"
      disabled={isDisabled || !isEligible || hunt.activeTeamCount >= maxTeams}
      onClick={() => joinCypher.mutate({ huntId: hunt.id })}
    >
      {joining?.huntId === hunt.id && !joining.teamId
        ? "Creating group..."
        : "Create boss group"}
    </Button>
  );

  return (
    <>
      {isWorld ? (
        create
      ) : (
        <SectorTravelControl
          sector={hunt.sector}
          userSector={user.sector}
          onNavigate={onNavigate}
        >
          {create}
        </SectorTravelControl>
      )}
      {hunt.activeTeamCount > 0 && (
        <div className="space-y-2">
          <h4 className="text-sm font-medium">
            Active boss groups ({hunt.activeTeamCount} / {maxTeams})
          </h4>
          {teams.map(({ team, isMember, isFull, readyAt }) => {
            const isWaiting = readyAt !== null && readyAt.getTime() > now;
            const canJoin = isEligible && !isFull;
            return (
              <div
                key={team.id}
                className="bg-popover flex flex-wrap items-center justify-between gap-2 rounded-md border p-2 text-sm"
              >
                <div className="min-w-0 space-y-0.5">
                  <p className="font-medium wrap-anywhere">
                    Group ({team.queue.length}/{team.raidMaxPlayers}):{" "}
                    {team.queue.map((m) => m.user?.username ?? "Ninja").join(", ")}
                  </p>
                  {isWaiting && (
                    <p className="text-muted-foreground text-xs">
                      Ready in{" "}
                      <Countdown
                        targetDate={readyAt}
                        timeDiff={timeDiff}
                        onEndShow="now"
                      />{" "}
                      or when full
                    </p>
                  )}
                </div>
                {isMember ? (
                  <div className="flex flex-wrap gap-2">
                    <Button
                      size="sm"
                      disabled={isDisabled || isWaiting}
                      onClick={() =>
                        startCypher.mutate({
                          teamId: team.id,
                          originSocketId: pusher?.connection.socket_id,
                        })
                      }
                    >
                      {startCypher.isPending ? "Starting battle..." : "Start battle"}
                    </Button>
                    <Button
                      size="sm"
                      variant="outline"
                      disabled={busy}
                      onClick={() => leaveCypher.mutate()}
                    >
                      {leaveCypher.isPending ? "Leaving..." : "Leave group"}
                    </Button>
                  </div>
                ) : (
                  (!isWorld || canJoin) && (
                    <Button
                      size="sm"
                      variant="outline"
                      disabled={isDisabled || !canJoin}
                      onClick={() =>
                        joinCypher.mutate({ huntId: hunt.id, teamId: team.id })
                      }
                    >
                      {joining?.teamId === team.id ? "Joining..." : "Join group"}
                    </Button>
                  )
                )}
              </div>
            );
          })}
        </div>
      )}
    </>
  );
};

/** Travel link while away from a sector, its actions, and a marker once there. */
export const SectorTravelControl = ({
  sector,
  userSector,
  onNavigate,
  children,
}: {
  sector: number;
  userSector: number;
  onNavigate?: () => void;
  children: ReactNode;
}) => (
  <div className="flex flex-wrap items-center gap-2">
    {userSector !== sector && (
      <Button asChild variant="outline" size="sm">
        <Link href={`/travel?sector=${sector}`} onNavigate={onNavigate}>
          Travel to sector {sector}
        </Link>
      </Button>
    )}
    {children}
    {userSector === sector && (
      <span className="text-muted-foreground text-sm">You are here</span>
    )}
  </div>
);

type ObjectiveInfo = NonNullable<RouterOutputs["war"]["getObjectiveWarInfo"]>;
