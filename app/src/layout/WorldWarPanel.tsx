"use client";
import { Globe, Search, ShieldAlert, Skull, Swords, Trophy } from "lucide-react";
import { useMemo, useState } from "react";
import { api } from "@/app/_trpc/client";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Progress } from "@/components/ui/progress";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import {
  VILLAGE_SYNDICATE_ID,
  WAR_CAMP_SCORE_PER_WIN,
  WAR_ESPIONAGE_TARGET,
} from "@/drizzle/constants";
import { useCombatEntry } from "@/hooks/combatEntry";
import { useNavigationRouter as useRouter } from "@/hooks/navigation";
import { useRefreshAt } from "@/hooks/useRefreshAt";
import Countdown from "@/layout/Countdown";
import { FeedbackAlert, type MutationFeedback } from "@/layout/FeedbackAlert";
import Link from "@/layout/Link";
import Loader from "@/layout/Loader";
import Table from "@/layout/Table";
import { showActionReadinessToast } from "@/libs/actionFeedback";
import {
  areWarObjectivesRevealed,
  getLivingWorldWarParticipants,
  getWarEspionage,
  getWarObjectives,
  getWarSide,
  isObjectiveWarActive,
} from "@/libs/objectiveWar";
import { pushToCombat } from "@/utils/routing";
import { formatSecondsToTimeDisplay, secondsFromDate } from "@/utils/time";
import { useRequiredUserDataSelector } from "@/utils/UserContext";
import type { UserDeltaResponse } from "@/validators/userCache";
import { resolveWorldWarRules } from "@/validators/war";

/** Present N-sided World War standings, temporary shrines, missions, FFA events, and contributions. */
export const WorldWarPanel = ({
  warId,
  isFieldView = false,
  onNavigate,
}: {
  warId: string;
  isFieldView?: boolean;
  onNavigate?: () => void;
}) => {
  const [feedback, setFeedback] = useState<MutationFeedback | null>(null);
  const [shrineQuery, setShrineQuery] = useState("");
  const [shrineFilter, setShrineFilter] = useState<"all" | "enemy" | "own" | "intact">(
    "enemy",
  );
  const {
    data: user,
    pusher,
    updateUser,
    prepareUserUpdate,
    timeDiff,
  } = useRequiredUserDataSelector((u) => ({
    userId: u.userId,
    sector: u.sector,
    villageId: u.villageId,
  }));
  const router = useRouter();
  const { prepareCombatEntry, loadBattle } = useCombatEntry();
  const utils = api.useUtils();
  const { data, error, isPending, refetch } = api.war.getObjectiveWarInfo.useQuery(
    { warId },
    {
      refetchInterval: (query) =>
        query.state.data?.war.status === "ACTIVE" && !query.state.data.war.endedAt
          ? 10000
          : false,
    },
  );

  const refresh = async (
    result: UserDeltaResponse,
    _variables: unknown,
    revision: number | undefined,
  ) => {
    if (result.success || result.userPatch || result.userRecovery) {
      await updateUser(result, { revision });
    }
    setFeedback(result);
    void utils.war.getObjectiveWarInfo.invalidate({ warId });
    void utils.war.getActiveWars.invalidate();
  };

  const onBattleSuccess = async (
    result: UserDeltaResponse & { battleId?: string },
    _variables: unknown,
    revision: number | undefined,
  ) => {
    if (result.success && result.battleId) loadBattle(result.battleId);
    setFeedback(result);
    showActionReadinessToast(result);
    if (result.userRecovery || (result.success && result.battleId)) {
      await updateUser(result, { revision, refetch: false });
    }
    if (result.success && result.battleId) {
      pushToCombat(router, result.battleId);
    }
  };

  const onError = (err: { message: string }) =>
    setFeedback({ success: false, message: err.message });
  const onMutate = () => {
    setFeedback(null);
    return prepareUserUpdate();
  };
  const onBattleMutate = () => {
    prepareCombatEntry();
    return onMutate();
  };

  const startMission = api.war.startWarMission.useMutation({
    onSuccess: refresh,
    onError,
    onMutate,
  });
  const finishMission = api.war.completeWarMission.useMutation({
    onSuccess: refresh,
    onError,
    onMutate,
  });
  const cancelMission = api.war.cancelWarMission.useMutation({
    onSuccess: refresh,
    onError,
    onMutate,
  });
  const attackShrine = api.combat.startShrineBattle.useMutation({
    onSuccess: onBattleSuccess,
    onError,
    onMutate: onBattleMutate,
  });
  const attackCamp = api.war.attackWarCamp.useMutation({
    onSuccess: onBattleSuccess,
    onError,
    onMutate: onBattleMutate,
  });
  const decryptCypher = api.war.decryptCypherHunt.useMutation({
    onSuccess: (result) => {
      setFeedback(result);
      void utils.war.getObjectiveWarInfo.invalidate({ warId });
      void utils.war.getWarCypherNotices.invalidate();
    },
    onError,
    onMutate: () => setFeedback(null),
  });
  const joinCypher = api.war.joinCypherQueue.useMutation({
    onSuccess: refresh,
    onError,
    onMutate,
  });
  const leaveCypher = api.war.leaveCypherQueue.useMutation({
    onSuccess: refresh,
    onError,
    onMutate,
  });
  const startCypher = api.war.startCypherBattle.useMutation({
    onSuccess: onBattleSuccess,
    onError,
    onMutate: onBattleMutate,
  });

  const rules = useMemo(() => resolveWorldWarRules(data?.war.rules), [data?.war.rules]);

  useRefreshAt(
    [
      data?.nextResetAt,
      data?.attempt?.endsAt,
      ...(data?.camps.flatMap((c) => [c.startsAt, c.endsAt]) ?? []),
      ...(data?.cypherHunts.flatMap((h) => [h.startsAt, h.endsAt]) ?? []),
      ...(data?.cypherTeams?.map((t) =>
        secondsFromDate(rules.cypherHuntLobbySeconds, t.createdAt),
      ) ?? []),
    ],
    () => {
      void refetch();
    },
    timeDiff,
    data?.war.status === "ACTIVE" && !data.war.endedAt,
  );

  const w = data?.war;
  const participants = useMemo(() => w?.participants ?? [], [w?.participants]);
  const villageNames = useMemo(
    () => new Map(participants.map((p) => [p.villageId, p.village.name])),
    [participants],
  );
  const dailyKills = useMemo(() => data?.dailyKills ?? {}, [data?.dailyKills]);

  const sortedParticipants = useMemo(
    () =>
      [...participants].sort((a, b) => {
        // A simultaneous wipe can leave a zero-HP winner or shared placements.
        const winnerDiff =
          Number(b.villageId === w?.winnerVillageId) -
          Number(a.villageId === w?.winnerVillageId);
        if (winnerDiff) return winnerDiff;
        if (a.placement != null || b.placement != null) {
          return (
            (a.placement ?? 0) - (b.placement ?? 0) ||
            a.village.name.localeCompare(b.village.name)
          );
        }
        if (b.warHealth !== a.warHealth) return b.warHealth - a.warHealth;
        const killsDiff =
          (dailyKills[b.villageId] ?? 0) - (dailyKills[a.villageId] ?? 0);
        if (killsDiff !== 0) return killsDiff;
        return a.village.name.localeCompare(b.village.name);
      }),
    [participants, dailyKills, w?.winnerVillageId],
  );

  const side = w && user ? getWarSide(w, user.villageId, user.userId) : null;
  const objectives = useMemo(() => (w ? getWarObjectives(w) : []), [w]);
  const livingIds = useMemo(
    () => new Set((w ? getLivingWorldWarParticipants(w) : []).map((p) => p.villageId)),
    [w],
  );
  const filteredObjectives = useMemo(() => {
    const q = shrineQuery.trim().toLowerCase();
    return objectives.filter((obj) => {
      if (shrineFilter === "enemy" && (obj.villageId === side || obj.destroyed))
        return false;
      if (shrineFilter === "own" && obj.villageId !== side) return false;
      if (shrineFilter === "intact" && obj.destroyed) return false;
      if (!q) return true;
      const ownerName = (villageNames.get(obj.villageId) ?? "").toLowerCase();
      return ownerName.includes(q) || String(obj.sector).includes(q);
    });
  }, [objectives, shrineFilter, shrineQuery, side, villageNames]);

  if (isPending) return <Loader explanation="Loading World War details..." />;
  if (!data || !user || !w) {
    return error ? (
      <Alert variant="destructive">
        <AlertDescription className="flex flex-wrap items-center justify-between gap-2">
          <span>Unable to load World War details. {error.message}</span>
          <Button variant="outline" size="sm" onClick={() => void refetch()}>
            Try again
          </Button>
        </AlertDescription>
      </Alert>
    ) : null;
  }

  const isViewerEliminated =
    !!data.viewerParticipant?.eliminatedAt &&
    w.winnerVillageId !== data.viewerParticipant.villageId;
  const livingParticipants = getLivingWorldWarParticipants(w);
  const viewerRank =
    data.viewerParticipant?.placement ??
    sortedParticipants.findIndex((p) => p.villageId === user.villageId) + 1;
  const now = Date.now() - timeDiff;
  const isActive = isObjectiveWarActive(w, new Date(now));
  const openCamps = data.camps.filter(
    (camp) =>
      isActive &&
      !camp.resolvedAt &&
      camp.startsAt.getTime() <= now &&
      now < camp.endsAt.getTime(),
  );
  const currentHunts = data.cypherHunts.filter(
    (hunt) => isActive && hunt.startsAt.getTime() <= now && now < hunt.endsAt.getTime(),
  );
  const activeEventCount =
    openCamps.length + currentHunts.filter((hunt) => !hunt.resolvedAt).length;
  const espionage = side ? getWarEspionage(w, side) : 0;
  const revealed = side ? areWarObjectivesRevealed(w, side) : false;
  const hasVisibleObjectives = objectives.length > 0;
  const livingEnemyParticipants = livingParticipants.filter(
    (p) => p.villageId !== side,
  );
  const atMissionSector = revealed
    ? objectives.some(
        (o) => o.villageId !== side && !o.destroyed && o.sector === user.sector,
      )
    : livingEnemyParticipants.some((p) => p.village.sector === user.sector);
  const ownKillsToday = side ? (dailyKills[side] ?? 0) : 0;
  const activeAttempt = data.attempt?.warId === w.id ? data.attempt : null;
  const attemptReady = activeAttempt
    ? new Date(activeAttempt.endsAt).getTime() <= now
    : false;
  const anyPending =
    startMission.isPending ||
    finishMission.isPending ||
    cancelMission.isPending ||
    attackShrine.isPending ||
    attackCamp.isPending ||
    decryptCypher.isPending ||
    joinCypher.isPending ||
    leaveCypher.isPending ||
    startCypher.isPending;

  return (
    <div className="space-y-4">
      {isViewerEliminated && (
        <Alert variant="destructive">
          <ShieldAlert className="h-4 w-4" aria-hidden />
          <AlertDescription>
            Your settlement has been eliminated from this World War. Structures are
            treated as Level {rules.defeatPenaltyLevelCap} for {rules.defeatPenaltyDays}{" "}
            days. You are viewing standings read-only.
          </AlertDescription>
        </Alert>
      )}

      {w.status === "COMPLETED" && w.winnerVillage && (
        <Alert>
          <Trophy className="h-4 w-4" aria-hidden />
          <AlertDescription>
            <p>
              <strong>{w.winnerVillage.name}</strong> won the World War and claimed{" "}
              {rules.rewardMultiplier}× victory rewards!
            </p>
          </AlertDescription>
        </Alert>
      )}
      {w.status === "DRAW" && (
        <Alert>
          <AlertDescription>The World War ended in a draw.</AlertDescription>
        </Alert>
      )}

      {/* Top status strip */}
      <div
        className={`bg-popover grid gap-2 rounded-lg border p-3 text-xs ${isActive ? "sm:grid-cols-3" : ""}`}
      >
        {isActive && (
          <>
            <div>
              <p className="text-muted-foreground">Surviving Settlements</p>
              <p className="text-sm font-semibold">
                {livingParticipants.length} / {participants.length} alive
              </p>
            </div>
            <div>
              <p className="text-muted-foreground">Next UTC Daily Reset</p>
              <p className="text-sm font-semibold">
                <Countdown
                  targetDate={data.nextResetAt}
                  timeDiff={timeDiff}
                  onEndShow="Resetting..."
                />
              </p>
              <p className="text-muted-foreground text-[11px]">
                {data.isPartialFirstDay
                  ? `Grace day: -${rules.dailyDecay.toLocaleString()} HP to all`
                  : `-${rules.dailyDecay.toLocaleString()} HP (≥${rules.dailyKillQuota} kills) · -${rules.dailyInactivityDecay.toLocaleString()} HP (<${rules.dailyKillQuota} kills)`}
              </p>
            </div>
          </>
        )}
        <div>
          <p className="text-muted-foreground">Your Status</p>
          {data.viewerParticipant && viewerRank > 0 && (
            <p className="text-sm font-semibold">
              #{viewerRank} · {data.viewerParticipant.warHealth.toLocaleString()} /{" "}
              {data.viewerParticipant.warHealthMax.toLocaleString()} HP
            </p>
          )}
          {isActive && side && (
            <>
              <p className="font-semibold text-sm">
                Kills today: {ownKillsToday} / {rules.dailyKillQuota}
              </p>
              <div className="mt-1 space-y-0.5">
                <div className="flex justify-between text-[11px] text-muted-foreground">
                  <span>Espionage</span>
                  <span>
                    {Math.min(espionage, WAR_ESPIONAGE_TARGET)} / {WAR_ESPIONAGE_TARGET}
                  </span>
                </div>
                <Progress
                  aria-label="Settlement espionage"
                  value={Math.min(100, (espionage / WAR_ESPIONAGE_TARGET) * 100)}
                  className="h-1.5"
                />
              </div>
            </>
          )}
          {isViewerEliminated && (
            <p className="font-semibold text-destructive text-sm">Eliminated</p>
          )}
        </div>
      </div>

      {feedback && <FeedbackAlert feedback={feedback} />}

      <Tabs
        key={isActive ? "active" : "ended"}
        defaultValue={isActive && isFieldView && side ? "shrines" : "standings"}
        className="space-y-3"
      >
        <TabsList className="flex w-full flex-wrap">
          <TabsTrigger value="standings" className="flex-1">
            Standings ({isActive ? livingParticipants.length : participants.length})
          </TabsTrigger>
          {isActive && (
            <>
              <TabsTrigger value="shrines" className="flex-1">
                Shrines ({objectives.filter((o) => !o.destroyed).length})
              </TabsTrigger>
              <TabsTrigger value="missions" className="flex-1">
                Missions
              </TabsTrigger>
              <TabsTrigger value="events" className="flex-1">
                Events ({activeEventCount})
              </TabsTrigger>
            </>
          )}
          {!isFieldView && (
            <TabsTrigger value="contributions" className="flex-1">
              Contributions
            </TabsTrigger>
          )}
        </TabsList>

        {/* STANDINGS TAB */}
        <TabsContent value="standings" className="space-y-2">
          <div className="max-h-96 space-y-2 overflow-y-auto">
            {sortedParticipants.map((p, idx) => {
              const isWinner = p.villageId === w.winnerVillageId;
              const isEliminated = !isWinner && !!p.eliminatedAt;
              const killsToday = dailyKills[p.villageId] ?? 0;
              const quotaMet = killsToday >= rules.dailyKillQuota;
              const hpPct = Math.round(
                (p.warHealth / Math.max(1, p.warHealthMax)) * 100,
              );
              const isViewer = p.villageId === user.villageId;
              return (
                <div
                  key={p.id}
                  className={`rounded-lg border p-3 ${
                    isViewer ? "border-primary bg-primary/5" : "bg-popover"
                  } ${isEliminated ? "opacity-60" : ""}`}
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-mono text-muted-foreground text-xs">
                        #{p.placement ?? idx + 1}
                      </span>
                      <span className="font-semibold text-sm">{p.village.name}</span>
                      <Badge variant="outline" className="text-[10px]">
                        {p.villageId === VILLAGE_SYNDICATE_ID
                          ? "SYNDICATE"
                          : p.village.type}
                      </Badge>
                      {isViewer && <Badge className="text-[10px]">You</Badge>}
                      {isWinner && (
                        <Badge className="bg-amber-500 text-[10px] text-black">
                          Winner
                        </Badge>
                      )}
                    </div>
                    <div className="flex flex-wrap items-center gap-2 text-xs">
                      {isActive && livingIds.has(p.villageId) && (
                        <>
                          <span>
                            Kills: <strong>{killsToday}</strong> /{" "}
                            {rules.dailyKillQuota}
                          </span>
                          {data.isPartialFirstDay ? (
                            <Badge variant="secondary" className="text-[10px]">
                              Grace (-{rules.dailyDecay})
                            </Badge>
                          ) : quotaMet ? (
                            <Badge
                              variant="secondary"
                              className="bg-emerald-600/20 text-[10px] text-emerald-700 dark:text-emerald-300"
                            >
                              Quota Met (-{rules.dailyDecay})
                            </Badge>
                          ) : (
                            <Badge variant="destructive" className="text-[10px]">
                              Low Kills (-{rules.dailyInactivityDecay.toLocaleString()})
                            </Badge>
                          )}
                        </>
                      )}
                      {isEliminated && (
                        <Badge variant="destructive" className="text-[10px]">
                          <Skull className="mr-1 h-3 w-3" aria-hidden />
                          Eliminated
                        </Badge>
                      )}
                    </div>
                  </div>
                  <div className="mt-2 space-y-1">
                    <div className="flex justify-between text-muted-foreground text-xs">
                      <span>
                        Townhall HP: {p.warHealth.toLocaleString()} /{" "}
                        {p.warHealthMax.toLocaleString()}
                      </span>
                      <span>{hpPct}%</span>
                    </div>
                    <Progress
                      aria-label={`${p.village.name} townhall HP`}
                      value={hpPct}
                      className="h-2"
                    />
                  </div>
                </div>
              );
            })}
          </div>
        </TabsContent>

        {/* SHRINES TAB */}
        <TabsContent value="shrines" className="space-y-3">
          {!hasVisibleObjectives ? (
            <div className="rounded-lg border bg-popover p-4 text-center text-sm">
              <Globe
                className="mx-auto mb-2 h-6 w-6 text-muted-foreground"
                aria-hidden
              />
              <p className="font-medium">Objective shrines are hidden</p>
              <p className="mt-1 text-muted-foreground text-xs">
                Reach {WAR_ESPIONAGE_TARGET} espionage ({espionage}/
                {WAR_ESPIONAGE_TARGET}) via PvP kills or espionage missions in any
                living enemy home sector to reveal all World War shrines.
              </p>
            </div>
          ) : (
            <>
              {side && !revealed && (
                <p className="text-muted-foreground text-xs">
                  Your settlement needs {WAR_ESPIONAGE_TARGET} espionage to attack enemy
                  shrines.
                </p>
              )}
              <div className="flex flex-wrap items-center gap-2">
                <div className="relative min-w-[180px] flex-1">
                  <Search
                    className="pointer-events-none absolute top-2.5 left-2.5 h-4 w-4 text-muted-foreground"
                    aria-hidden
                  />
                  <Input
                    value={shrineQuery}
                    onChange={(e) => setShrineQuery(e.target.value)}
                    placeholder="Filter by settlement or sector..."
                    className="pl-8"
                  />
                </div>
                <div className="flex flex-wrap gap-1">
                  {(
                    [
                      ["enemy", "Enemy"],
                      ["own", "Own"],
                      ["intact", "Intact"],
                      ["all", "All"],
                    ] as const
                  ).map(([key, label]) => (
                    <Button
                      key={key}
                      size="sm"
                      variant={shrineFilter === key ? "default" : "outline"}
                      onClick={() => setShrineFilter(key)}
                    >
                      {label}
                    </Button>
                  ))}
                </div>
              </div>

              {filteredObjectives.length === 0 ? (
                <p className="py-4 text-center text-muted-foreground text-sm">
                  No shrines match the current filter.
                </p>
              ) : (
                <div className="grid max-h-96 grid-cols-1 gap-2 overflow-y-auto sm:grid-cols-2">
                  {filteredObjectives.map((obj) => {
                    const ownerName = villageNames.get(obj.villageId) ?? "Unknown";
                    const isEnemy = !!side && obj.villageId !== side;
                    const atSector = user.sector === obj.sector;
                    const hpPct = Math.round((obj.hp / Math.max(1, obj.maxHp)) * 100);
                    return (
                      <div
                        key={`${obj.villageId}-${obj.sector}`}
                        className={`rounded-lg border bg-popover p-3 text-xs ${
                          obj.destroyed ? "opacity-60" : ""
                        }`}
                      >
                        <div className="flex flex-wrap items-center justify-between gap-1">
                          <span className="font-semibold text-sm">
                            Sector {obj.sector}
                          </span>
                          <div className="flex gap-1">
                            <Badge variant="outline" className="text-[10px]">
                              {obj.isTemporary ? "Temporary" : "Owned"}
                            </Badge>
                            {obj.destroyed ? (
                              <Badge variant="destructive" className="text-[10px]">
                                Destroyed
                              </Badge>
                            ) : null}
                          </div>
                        </div>
                        <p className="mt-0.5 text-muted-foreground">{ownerName}</p>
                        <div className="mt-2 space-y-1">
                          <div className="flex justify-between text-[11px]">
                            <span>
                              HP: {obj.hp.toLocaleString()} /{" "}
                              {obj.maxHp.toLocaleString()}
                            </span>
                            <span>{hpPct}%</span>
                          </div>
                          <Progress
                            aria-label={`Sector ${obj.sector} shrine HP`}
                            value={hpPct}
                            className="h-1.5"
                          />
                        </div>
                        {!obj.destroyed && (
                          <div className="mt-2 flex flex-wrap gap-1.5">
                            {isEnemy && revealed && isActive && atSector ? (
                              <Button
                                size="sm"
                                className="h-7 text-xs"
                                disabled={anyPending}
                                onClick={() =>
                                  attackShrine.mutate({
                                    sector: obj.sector,
                                    originSocketId: pusher?.connection.socket_id,
                                  })
                                }
                              >
                                <Swords className="mr-1 h-3.5 w-3.5" aria-hidden />
                                Attack Shrine
                              </Button>
                            ) : atSector ? (
                              <span className="text-muted-foreground">
                                Current sector
                              </span>
                            ) : (
                              <Button
                                asChild
                                size="sm"
                                variant="outline"
                                className="h-7 text-xs"
                              >
                                <Link
                                  href={`/travel?sector=${obj.sector}`}
                                  onNavigate={onNavigate}
                                >
                                  Travel to Sector {obj.sector}
                                </Link>
                              </Button>
                            )}
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </>
          )}
        </TabsContent>

        {/* MISSIONS TAB */}
        <TabsContent value="missions" className="space-y-3">
          {activeAttempt && (
            <div className="rounded-lg border border-primary bg-primary/5 p-3 text-sm">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <p className="font-semibold capitalize">
                    Active {activeAttempt.task} mission (Sector {activeAttempt.sector})
                  </p>
                  <p className="text-muted-foreground text-xs">
                    {attemptReady ? (
                      "Ready to complete!"
                    ) : (
                      <>
                        Completes in{" "}
                        <Countdown
                          targetDate={new Date(activeAttempt.endsAt)}
                          timeDiff={timeDiff}
                          onEndShow="Ready"
                        />
                      </>
                    )}
                  </p>
                </div>
                <div className="flex gap-2">
                  <Button
                    size="sm"
                    disabled={!attemptReady || anyPending}
                    onClick={() =>
                      finishMission.mutate({ attemptId: activeAttempt.id })
                    }
                  >
                    Complete
                  </Button>
                  <Button
                    size="sm"
                    variant="outline"
                    disabled={anyPending}
                    onClick={() =>
                      cancelMission.mutate({ attemptId: activeAttempt.id })
                    }
                  >
                    Cancel
                  </Button>
                </div>
              </div>
            </div>
          )}

          {!side ? (
            <p className="text-muted-foreground text-sm">
              Eliminated settlements cannot undertake war missions.
            </p>
          ) : (
            <>
              {revealed && !atMissionSector && data.missions.length > 0 && (
                <p className="text-muted-foreground text-xs">
                  Travel to an intact enemy shrine in the Shrines tab to start sabotage.
                </p>
              )}
              {!revealed && livingEnemyParticipants.length > 0 && (
                <div className="space-y-1.5 rounded-lg border bg-popover p-3">
                  <p className="font-medium text-xs">
                    Start espionage in a living enemy’s home sector.
                  </p>
                  <div className="flex max-h-32 flex-wrap gap-1.5 overflow-y-auto">
                    {livingEnemyParticipants.map((p) => (
                      <Button
                        key={p.villageId}
                        asChild
                        size="sm"
                        variant={
                          user.sector === p.village.sector ? "default" : "outline"
                        }
                        className="h-7 text-xs"
                      >
                        <Link
                          href={`/travel?sector=${p.village.sector}`}
                          onNavigate={onNavigate}
                        >
                          {p.village.name} (S{p.village.sector})
                        </Link>
                      </Button>
                    ))}
                  </div>
                </div>
              )}

              {data.missions.length === 0 ? (
                <p className="text-muted-foreground text-sm">
                  No war missions available right now.
                </p>
              ) : (
                <div className="space-y-2">
                  {data.missions.map(({ questId, name, objective }) => (
                    <div
                      key={`${questId}-${objective.id}`}
                      className="flex flex-wrap items-center justify-between gap-2 rounded-lg border bg-popover p-3 text-sm"
                    >
                      <div>
                        <p className="font-semibold">{name}</p>
                        <p className="text-muted-foreground text-xs">
                          {objective.task === "espionage"
                            ? `+${"value" in objective ? objective.value : 0} espionage`
                            : `${"value" in objective ? objective.value : 0} shrine sabotage damage`}
                          {" · "}
                          {"durationSeconds" in objective
                            ? formatSecondsToTimeDisplay(objective.durationSeconds)
                            : ""}
                        </p>
                      </div>
                      <Button
                        size="sm"
                        disabled={
                          !!data.attempt || anyPending || !isActive || !atMissionSector
                        }
                        onClick={() =>
                          startMission.mutate({
                            warId: w.id,
                            questId,
                            objectiveId: objective.id,
                          })
                        }
                      >
                        Start
                      </Button>
                    </div>
                  ))}
                </div>
              )}
            </>
          )}
        </TabsContent>

        {/* EVENTS TAB (FFA WAR CAMPS + CYPHER HUNTS) */}
        <TabsContent value="events" className="space-y-4">
          {/* War Camps */}
          <div className="space-y-2">
            <h4 className="font-semibold text-sm">Active War Camps</h4>
            {openCamps.length === 0 ? (
              <p className="text-muted-foreground text-xs">
                No War Camp is currently active. Camps alternate with Cypher Hunts, with
                the next event opening {rules.campIntervalHours}h after the previous one
                closes.
              </p>
            ) : (
              openCamps.map((c) => {
                const sortedScores = [...(c.scores ?? [])]
                  .filter((s) => livingIds.has(s.villageId))
                  .sort((a, b) => b.score - a.score);
                const topScore = sortedScores[0]?.score ?? 0;
                const isTied =
                  sortedScores.length > 1 && sortedScores[1]?.score === topScore;
                const atSector = user.sector === c.sector;
                return (
                  <div
                    key={c.id}
                    className="space-y-2 rounded-lg border bg-popover p-3 text-xs"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <p className="font-semibold text-sm">
                          War Camp · Sector {c.sector}
                        </p>
                        <p className="text-muted-foreground">
                          Unique highest scorer deals{" "}
                          {rules.campDamage.toLocaleString()} HP to all other living
                          settlements (+{WAR_CAMP_SCORE_PER_WIN} pts/win). Closes in{" "}
                          <Countdown
                            targetDate={c.endsAt}
                            timeDiff={timeDiff}
                            onEndShow="Settling..."
                          />
                        </p>
                      </div>
                      {side && (
                        <div className="flex gap-1.5">
                          {atSector ? (
                            <Button
                              size="sm"
                              disabled={anyPending}
                              onClick={() =>
                                attackCamp.mutate({
                                  campId: c.id,
                                  originSocketId: pusher?.connection.socket_id,
                                })
                              }
                            >
                              <Swords className="mr-1 h-3.5 w-3.5" aria-hidden />
                              Fight Guardian
                            </Button>
                          ) : (
                            <Button asChild size="sm" variant="outline">
                              <Link
                                href={`/travel?sector=${c.sector}`}
                                onNavigate={onNavigate}
                              >
                                Travel to Sector {c.sector}
                              </Link>
                            </Button>
                          )}
                        </div>
                      )}
                    </div>
                    {sortedScores.length > 0 ? (
                      <div className="space-y-1 rounded border bg-muted/30 p-2">
                        <div className="flex items-center justify-between text-[11px] font-medium">
                          <span>Camp Leaderboard</span>
                          {isTied && (
                            <Badge variant="secondary" className="text-[10px]">
                              Tied (0 damage)
                            </Badge>
                          )}
                        </div>
                        {sortedScores.slice(0, 6).map((row, idx) => (
                          <div
                            key={row.villageId}
                            className="flex items-center justify-between text-xs"
                          >
                            <span>
                              {idx + 1}. {villageNames.get(row.villageId) ?? "Unknown"}
                              {row.villageId === side ? " (You)" : ""}
                            </span>
                            <strong>{row.score} pts</strong>
                          </div>
                        ))}
                      </div>
                    ) : (
                      <p className="text-muted-foreground">
                        No camp wins recorded yet.
                      </p>
                    )}
                  </div>
                );
              })
            )}
          </div>

          {/* Cypher Hunts */}
          <div className="space-y-2">
            <h4 className="text-sm font-semibold">Cypher Hunts</h4>
            {currentHunts.length === 0 ? (
              <p className="text-muted-foreground text-xs">
                No Cypher Hunt is currently active.
              </p>
            ) : (
              currentHunts.map((hunt) => {
                const progressPct = Math.min(
                  100,
                  Math.floor((hunt.ownProgress / Math.max(1, hunt.target)) * 100),
                );
                const bossHpPct = Math.round(
                  (hunt.ownBossCurrentHealth / Math.max(1, hunt.ownBossMaxHealth)) *
                    100,
                );
                const teams = data.cypherTeams.filter(
                  (t) => t.attackerEntityId === hunt.id,
                );
                const ownTeam = teams.find((team) => team.id === data.userCypherTeamId);
                const readyAt =
                  ownTeam &&
                  secondsFromDate(rules.cypherHuntLobbySeconds, ownTeam.createdAt);
                const waiting =
                  ownTeam &&
                  readyAt &&
                  ownTeam.queue.length < ownTeam.raidMaxPlayers &&
                  readyAt.getTime() > now;
                const isSyndicateSide = side === VILLAGE_SYNDICATE_ID;
                return (
                  <div
                    key={hunt.id}
                    className="space-y-3 rounded-lg border bg-popover p-3 text-xs"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <p className="font-semibold text-sm">
                          Cypher Hunt{" "}
                          {hunt.resolvedAt
                            ? hunt.winnerVillageId
                              ? `· Won by ${villageNames.get(hunt.winnerVillageId) ?? "Winner"}`
                              : "· Expired"
                            : "· Live"}
                        </p>
                        <p className="text-muted-foreground">
                          First boss kill heals{" "}
                          {rules.cypherHuntHealing.toLocaleString()} HP and deals{" "}
                          {rules.cypherHuntDamage.toLocaleString()} HP to all rivals.
                          {!hunt.resolvedAt && (
                            <>
                              {" "}
                              Ends in{" "}
                              <Countdown
                                targetDate={hunt.endsAt}
                                timeDiff={timeDiff}
                                onEndShow="Ended"
                              />
                            </>
                          )}
                        </p>
                      </div>
                      {side && hunt.sector !== null && !hunt.resolvedAt && (
                        <Button asChild size="sm" variant="outline">
                          <Link
                            href={`/travel?sector=${hunt.sector}`}
                            onNavigate={onNavigate}
                          >
                            Boss Sector {hunt.sector}
                          </Link>
                        </Button>
                      )}
                    </div>

                    {side && !hunt.resolvedAt && (
                      <div className="space-y-1.5 rounded border bg-muted/30 p-2.5">
                        <div className="flex items-center justify-between">
                          <span className="font-medium">
                            Your Encryption: {hunt.ownProgress} / {hunt.target} (
                            {progressPct}%)
                          </span>
                          {hunt.decryptedAt ? (
                            <Badge className="text-[10px]">
                              Decrypted · Sector {hunt.sector}
                            </Badge>
                          ) : isSyndicateSide ? (
                            <Badge variant="secondary" className="text-[10px]">
                              Auto-decrypts at 100%
                            </Badge>
                          ) : null}
                        </div>
                        <Progress
                          aria-label="Your Cypher Hunt encryption"
                          value={progressPct}
                          className="h-2"
                        />

                        {!hunt.decryptedAt && hunt.ownProgress < hunt.target && (
                          <p className="text-muted-foreground">
                            Defeat rivals in PvP to advance encryption.
                          </p>
                        )}
                        {!hunt.decryptedAt &&
                          hunt.ownProgress >= hunt.target &&
                          !isSyndicateSide &&
                          (data.canDecrypt ? (
                            <Button
                              size="sm"
                              disabled={anyPending}
                              onClick={() => decryptCypher.mutate({ huntId: hunt.id })}
                            >
                              Decrypt Boss Location
                            </Button>
                          ) : (
                            <p className="text-muted-foreground">
                              Waiting for a settlement leader or Elder to decrypt the
                              boss location.
                            </p>
                          ))}

                        {hunt.decryptedAt && (
                          <div className="mt-2 space-y-2 border-t pt-2">
                            <div className="flex justify-between">
                              <span>
                                Boss HP: {hunt.ownBossCurrentHealth.toLocaleString()} /{" "}
                                {hunt.ownBossMaxHealth.toLocaleString()}
                              </span>
                              <span>{bossHpPct}%</span>
                            </div>
                            <Progress
                              aria-label="Your Cypher Boss health"
                              value={bossHpPct}
                              className="h-2"
                            />
                            <div className="flex flex-wrap gap-2">
                              {ownTeam ? (
                                <>
                                  <Button
                                    size="sm"
                                    disabled={anyPending || waiting}
                                    onClick={() =>
                                      startCypher.mutate({
                                        teamId: ownTeam.id,
                                        originSocketId: pusher?.connection.socket_id,
                                      })
                                    }
                                  >
                                    Start Boss Battle
                                  </Button>
                                  <Button
                                    size="sm"
                                    variant="outline"
                                    disabled={anyPending}
                                    onClick={() => leaveCypher.mutate()}
                                  >
                                    Leave Group
                                  </Button>
                                  {waiting && readyAt && (
                                    <span className="self-center text-muted-foreground">
                                      Ready in{" "}
                                      <Countdown
                                        targetDate={readyAt}
                                        timeDiff={timeDiff}
                                        onEndShow="now"
                                      />{" "}
                                      or when full
                                    </span>
                                  )}
                                </>
                              ) : (
                                <Button
                                  size="sm"
                                  disabled={
                                    anyPending ||
                                    !!data.userCypherTeamId ||
                                    user.sector !== hunt.sector ||
                                    teams.length >= rules.cypherHuntMaxConcurrentTeams
                                  }
                                  onClick={() => joinCypher.mutate({ huntId: hunt.id })}
                                >
                                  Create Boss Group
                                </Button>
                              )}
                            </div>
                            {teams.length > 0 && (
                              <div className="space-y-1">
                                <p>
                                  Active boss groups ({teams.length} /{" "}
                                  {rules.cypherHuntMaxConcurrentTeams})
                                </p>
                                {teams.map((team) => (
                                  <div
                                    key={team.id}
                                    className="flex items-center justify-between rounded border bg-popover px-2 py-1"
                                  >
                                    <span>
                                      Group ({team.queue.length}/{team.raidMaxPlayers}):{" "}
                                      {team.queue
                                        .map((m) => m.user?.username ?? "Ninja")
                                        .join(", ")}
                                    </span>
                                    {!data.userCypherTeamId &&
                                      team.queue.length < team.raidMaxPlayers &&
                                      user.sector === hunt.sector && (
                                        <Button
                                          size="sm"
                                          variant="outline"
                                          className="h-6 text-xs"
                                          disabled={anyPending}
                                          onClick={() =>
                                            joinCypher.mutate({
                                              huntId: hunt.id,
                                              teamId: team.id,
                                            })
                                          }
                                        >
                                          Join
                                        </Button>
                                      )}
                                  </div>
                                ))}
                              </div>
                            )}
                          </div>
                        )}
                      </div>
                    )}

                    {/* Sanitized rival progress table (never exposes rival sectors) */}
                    {hunt.rivals && hunt.rivals.length > 0 && (
                      <div className="space-y-1 rounded border bg-muted/20 p-2">
                        <p className="font-medium text-[11px]">
                          Rival Progress (sectors hidden)
                        </p>
                        <div className="grid max-h-40 grid-cols-1 gap-1 overflow-y-auto sm:grid-cols-2">
                          {hunt.rivals.map((r) => (
                            <div
                              key={r.villageId}
                              className="flex items-center justify-between rounded bg-popover px-2 py-1"
                            >
                              <span className="truncate">{r.villageName}</span>
                              {r.decrypted ? (
                                <Badge variant="destructive" className="text-[10px]">
                                  Boss {r.bossHpPercent}% HP
                                </Badge>
                              ) : (
                                <span className="text-muted-foreground">
                                  {Math.min(
                                    100,
                                    Math.floor(
                                      (r.progress / Math.max(1, hunt.target)) * 100,
                                    ),
                                  )}
                                  %
                                </span>
                              )}
                            </div>
                          ))}
                        </div>
                      </div>
                    )}
                  </div>
                );
              })
            )}
          </div>
        </TabsContent>

        {/* CONTRIBUTIONS TAB */}
        {!isFieldView && (
          <TabsContent value="contributions" className="space-y-4">
            <div className="space-y-2">
              <h4 className="font-semibold text-sm">Strategic Contributions</h4>
              {data.contributions.length === 0 ? (
                <p className="text-muted-foreground text-xs">
                  No strategic contributions recorded yet.
                </p>
              ) : (
                <Table
                  data={data.contributions}
                  columns={[
                    { key: "username", header: "Ninja", type: "string" },
                    { key: "damage", header: "War Points", type: "number" },
                    { key: "recovery", header: "Recovery", type: "number" },
                  ]}
                  linkColumn="userId"
                  linkPrefix="/userid/"
                  linkDisabled={(row) => !row.userId}
                />
              )}
            </div>
            <div className="space-y-2">
              <h4 className="font-semibold text-sm">Combat Record</h4>
              {data.combatContributions.length === 0 ? (
                <p className="text-muted-foreground text-xs">
                  No PvP kills recorded yet.
                </p>
              ) : (
                <Table
                  data={data.combatContributions}
                  columns={[
                    { key: "username", header: "Ninja", type: "string" },
                    { key: "kills", header: "Kills", type: "number" },
                    { key: "losses", header: "Losses", type: "number" },
                  ]}
                  linkColumn="userId"
                  linkPrefix="/userid/"
                  linkDisabled={(row) => !row.userId}
                />
              )}
            </div>
          </TabsContent>
        )}
      </Tabs>
    </div>
  );
};
