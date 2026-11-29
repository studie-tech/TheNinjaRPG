"use client";
import { type ReactNode, useState } from "react";
import { api } from "@/app/_trpc/client";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Progress } from "@/components/ui/progress";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { WAR_CAMP_SCORE_PER_WIN, WAR_ESPIONAGE_TARGET } from "@/drizzle/constants";
import { useCombatEntry } from "@/hooks/combatEntry";
import { useNavigationRouter as useRouter } from "@/hooks/navigation";
import { useRefreshAt } from "@/hooks/useRefreshAt";
import Countdown from "@/layout/Countdown";
import { FeedbackAlert, type MutationFeedback } from "@/layout/FeedbackAlert";
import Link from "@/layout/Link";
import Loader from "@/layout/Loader";
import Table from "@/layout/Table";
import { WarMercenaries } from "@/layout/WarMercenaries";
import { showActionReadinessToast } from "@/libs/actionFeedback";
import { actionStatusMessage } from "@/libs/actionReadiness";
import {
  getObjectiveWarDeadline,
  getWarEspionage,
  getWarSide,
  isObjectiveWarOpen,
} from "@/libs/objectiveWar";
import { pushToCombat } from "@/utils/routing";
import { formatSecondsToTimeDisplay, secondsFromDate } from "@/utils/time";
import { useRequiredUserDataSelector } from "@/utils/UserContext";
import type { UserDeltaResponse } from "@/validators/userCache";
import { resolveWarRules, type WarRules } from "@/validators/war";

/** Present masked objectives and war actions using the shared game surfaces and controls. */
export const ObjectiveWarPanel = ({
  warId,
  isFieldView = false,
  onNavigate,
}: {
  warId: string;
  /** Travel exposes field actions; the townhall retains the strategic overview. */
  isFieldView?: boolean;
  /** Close the field dialog only when a link performs client-side navigation. */
  onNavigate?: () => void;
}) => {
  const [feedback, setFeedback] = useState<MutationFeedback | null>(null);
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
  /** Refresh eligibility after accepted and rejected responses, retaining feedback by the controls. */
  const refresh = async (
    result: UserDeltaResponse,
    _variables: unknown,
    revision: number | undefined,
  ) => {
    if (result.success || result.userPatch || result.userRecovery)
      await updateUser(result, { revision });
    setFeedback(result);
    void utils.war.getObjectiveWarInfo.invalidate({ warId });
    void utils.war.getActiveWars.invalidate();
  };
  /** Publish the claimed battle locally before navigation so route guards see BATTLE. */
  const onBattleSuccess = async (
    result: UserDeltaResponse & { battleId?: string },
    _variables: unknown,
    revision: number | undefined,
  ) => {
    if (result.success && result.battleId) loadBattle(result.battleId);
    setFeedback(result);
    showActionReadinessToast(result);
    if (result.userRecovery || (result.success && result.battleId))
      await updateUser(result, { revision, refetch: false });
    if (result.success && result.battleId) {
      pushToCombat(router, result.battleId);
    }
  };
  /** Transport failures leave actions available for retry and remain visible in the panel. */
  const onError = (error: { message: string }) =>
    setFeedback({ success: false, message: error.message });
  const onMutate = () => {
    setFeedback(null);
    return prepareUserUpdate();
  };
  const start = api.war.startWarMission.useMutation({
    onSuccess: refresh,
    onError,
    onMutate,
  });
  const finish = api.war.completeWarMission.useMutation({
    onSuccess: refresh,
    onError,
    onMutate,
  });
  const cancel = api.war.cancelWarMission.useMutation({
    onSuccess: refresh,
    onError,
    onMutate,
  });
  const onBattleMutate = () => {
    prepareCombatEntry();
    return onMutate();
  };
  const attack = api.combat.startShrineBattle.useMutation({
    onSuccess: onBattleSuccess,
    onError: (error) => {
      onError(error);
    },
    onMutate: onBattleMutate,
  });
  const camp = api.war.attackWarCamp.useMutation({
    onSuccess: onBattleSuccess,
    onError: (error) => {
      onError(error);
    },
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
  const resolvedRules = data?.war.rules ? resolveWarRules(data.war.rules) : undefined;
  const endsAt =
    data?.war.combatStartedAt && resolvedRules
      ? new Date(getObjectiveWarDeadline(data.war.combatStartedAt, resolvedRules))
      : undefined;
  // Boundary refreshes unlock actions on server time, without waiting for the next poll.
  useRefreshAt(
    [
      data?.war.combatStartedAt,
      endsAt,
      data?.attempt?.endsAt,
      ...(data?.camps.map((camp) => camp.endsAt) ?? []),
      ...(data?.cypherHunts?.map((hunt) => hunt.endsAt) ?? []),
      ...(resolvedRules && data?.cypherTeams
        ? data.cypherTeams.map((team) =>
            secondsFromDate(resolvedRules.cypherHuntLobbySeconds, team.createdAt),
          )
        : []),
    ],
    () => {
      void refetch();
    },
    timeDiff,
    data?.war.status === "ACTIVE" && !data.war.endedAt,
  );
  if (isPending) return <Loader explanation="Loading war objectives..." />;
  if (!data || !user)
    return error ? (
      <Alert variant="destructive">
        <AlertDescription>
          <p>Unable to load war objectives. {error.message}</p>
          <Button variant="outline" onClick={() => void refetch()}>
            Try again
          </Button>
        </AlertDescription>
      </Alert>
    ) : null;
  const w = data.war;
  const side = getWarSide(w, user.villageId, user.userId);
  const rules = resolvedRules;
  if (!side || !rules || !w.combatStartedAt || !endsAt) return null;
  const now = Date.now() - timeDiff;
  const isNotice = w.combatStartedAt.getTime() > now;
  const isRevealed = getWarEspionage(w, side) >= WAR_ESPIONAGE_TARGET;
  const enemyVillage =
    side === w.attackerVillageId ? w.defenderVillage : w.attackerVillage;
  const hasEnded = !isObjectiveWarOpen(w, new Date(now));
  const busy =
    start.isPending ||
    finish.isPending ||
    cancel.isPending ||
    attack.isPending ||
    camp.isPending ||
    decryptCypher.isPending ||
    joinCypher.isPending ||
    leaveCypher.isPending ||
    startCypher.isPending;
  const attempt = data.attempt?.warId === warId ? data.attempt : null;
  const isReady = !!attempt && new Date(attempt.endsAt).getTime() <= now;
  const openCamps = data.camps.filter(
    (camp) => camp.startsAt.getTime() <= now && camp.endsAt.getTime() > now,
  );
  const currentCypherHunts = (data.cypherHunts ?? []).filter(
    (hunt) => hunt.startsAt.getTime() <= now && hunt.endsAt.getTime() > now,
  );
  const openCypherHunts = currentCypherHunts.filter((hunt) => !hunt.resolvedAt);
  const activeEventCount = openCamps.length + openCypherHunts.length;
  const cypherTeams = data.cypherTeams ?? [];
  const userCypherTeamId = data.userCypherTeamId ?? null;
  return (
    <section
      className="space-y-4 bg-card py-4 text-card-foreground"
      aria-label="War objectives"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <Badge variant="secondary">
          {hasEnded
            ? w.status === "ACTIVE"
              ? "Settling war"
              : "War ended"
            : isNotice
              ? "Notice period"
              : "Combat active"}
        </Badge>
        {!hasEnded && (
          <p className="text-muted-foreground text-sm">
            {isNotice ? "Combat begins in " : "War ends in "}
            <Countdown
              targetDate={isNotice ? w.combatStartedAt : endsAt}
              timeDiff={timeDiff}
              onEndShow="now"
            />
          </p>
        )}
      </div>
      <p className="text-muted-foreground text-sm">
        {hasEnded
          ? isFieldView
            ? "Combat and missions are closed. Review your village’s contributions in the townhall."
            : "Combat and missions are closed. Review your village’s contributions below."
          : isNotice
            ? "Prepare with your allies and gather intelligence before combat begins."
            : "Destroy enemy shrines and win camp battles to damage the enemy townhall. Destroyed objective shrines are lost for good."}{" "}
        The village with the most townhall health wins.
      </p>
      {error && (
        <Alert variant="destructive">
          <AlertDescription>
            Unable to refresh war objectives.{" "}
            <Button variant="link" onClick={() => void refetch()}>
              Try again
            </Button>
          </AlertDescription>
        </Alert>
      )}
      {feedback && (
        <FeedbackAlert feedback={feedback} foreground>
          {!feedback.success &&
            feedback.message === actionStatusMessage("HOSPITALIZED") && (
              <>
                {" "}
                <Link
                  href="/hospital"
                  onNavigate={onNavigate}
                  className="font-medium underline underline-offset-4"
                >
                  Go to hospital
                </Link>
              </>
            )}
        </FeedbackAlert>
      )}
      {attempt && (
        <div className="space-y-3 rounded-lg border bg-popover p-3">
          <div>
            <h3 className="font-semibold">
              {attempt.task === "espionage" ? "Espionage" : "Sabotage"} in progress
            </h3>
            <p className="text-muted-foreground text-sm">
              Sector {attempt.sector} ·{" "}
              {isReady ? (
                "Ready to complete"
              ) : (
                <>
                  Ready in{" "}
                  <Countdown
                    targetDate={new Date(attempt.endsAt)}
                    timeDiff={timeDiff}
                    onEndShow="a moment"
                  />
                </>
              )}
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            <Button
              disabled={hasEnded || isNotice || busy || !isReady}
              onClick={() => finish.mutate({ attemptId: attempt.id })}
            >
              {finish.isPending ? "Completing..." : "Complete mission"}
            </Button>
            <Button
              variant="outline"
              disabled={busy}
              onClick={() => cancel.mutate({ attemptId: attempt.id })}
            >
              {cancel.isPending ? "Cancelling..." : "Cancel mission"}
            </Button>
          </div>
        </div>
      )}
      {!hasEnded && !isFieldView && <WarMercenaries warId={warId} />}
      <Tabs defaultValue="objectives">
        <TabsList
          className={`grid ${isFieldView ? "grid-cols-3" : "grid-cols-2 sm:grid-cols-4"}`}
          aria-label="War activities"
        >
          <TabsTrigger value="objectives">Objectives</TabsTrigger>
          <TabsTrigger value="missions">Missions</TabsTrigger>
          <TabsTrigger value="camps">
            Events{activeEventCount > 0 ? ` (${activeEventCount})` : ""}
          </TabsTrigger>
          {!isFieldView && (
            <TabsTrigger value="contributions">Contributions</TabsTrigger>
          )}
        </TabsList>
        <TabsContent value="objectives" className="space-y-4 pt-2">
          {!isFieldView && (
            <div className="grid gap-3 sm:grid-cols-2">
              {[
                {
                  id: w.attackerVillageId,
                  name: w.attackerVillage.name,
                  health: w.attackerWarHealth,
                  maxHealth: w.attackerWarHealthMax,
                },
                {
                  id: w.defenderVillageId,
                  name: w.defenderVillage.name,
                  health: w.defenderWarHealth,
                  maxHealth: w.defenderWarHealthMax,
                },
              ].map((village) => (
                <div
                  key={village.id}
                  className="space-y-3 rounded-lg border bg-popover p-3"
                >
                  <div className="flex flex-wrap items-center justify-between gap-1">
                    <h3 className="font-semibold">{village.name}</h3>
                    <Badge variant="outline">
                      {village.id === side ? "Your side" : "Enemy side"}
                    </Badge>
                  </div>
                  <div className="space-y-1">
                    <p className="flex justify-between gap-2 text-sm">
                      <span>Townhall health</span>
                      <span>
                        {village.health.toLocaleString()} /{" "}
                        {village.maxHealth.toLocaleString()}
                      </span>
                    </p>
                    <Progress
                      aria-label={`${village.name} townhall health`}
                      value={(village.health / Math.max(1, village.maxHealth)) * 100}
                      indicatorClassName={
                        village.id === side ? "bg-green-600" : "bg-red-600"
                      }
                    />
                  </div>
                  <div className="space-y-1">
                    <p className="flex justify-between gap-2 text-sm">
                      <span>Espionage</span>
                      <span>
                        {getWarEspionage(w, village.id)} / {WAR_ESPIONAGE_TARGET}
                      </span>
                    </p>
                    <Progress
                      aria-label={`${village.name} espionage`}
                      value={
                        (getWarEspionage(w, village.id) / WAR_ESPIONAGE_TARGET) * 100
                      }
                    />
                  </div>
                </div>
              ))}
            </div>
          )}
          {!isRevealed && (
            <p className="text-muted-foreground text-sm">
              Complete espionage missions to reveal the shrines to defend and attack.
              Leaders can see locations in advance.
            </p>
          )}
          {isRevealed && !hasEnded && (
            <p className="text-muted-foreground text-sm">
              Each guardian win removes {rules.guardianDamage.toLocaleString()} shrine
              health. War points for a shrine go only to the ninja who destroys it: up
              to {rules.objectiveDamage.toLocaleString()}.
            </p>
          )}
          <div className="grid gap-3 sm:grid-cols-2">
            {w.objectiveState?.objectives.map((objective) => (
              <div
                className="space-y-3 rounded-lg border bg-popover p-3"
                key={`${objective.villageId}:${objective.sector}`}
              >
                <div className="flex flex-wrap items-center justify-between gap-1">
                  <h3 className="font-semibold">
                    {objective.villageId === side ? "Defend" : "Attack"} sector{" "}
                    {objective.sector}
                  </h3>
                  <Badge variant="outline">
                    {objective.destroyed
                      ? "Destroyed"
                      : objective.isReserve
                        ? "Reserve shrine"
                        : "Shrine"}
                  </Badge>
                </div>
                <div className="space-y-1">
                  <p className="text-muted-foreground text-sm">
                    Health: {objective.hp.toLocaleString()} /{" "}
                    {objective.maxHp.toLocaleString()}
                  </p>
                  <Progress
                    aria-label={`Sector ${objective.sector} shrine health`}
                    value={(objective.hp / Math.max(1, objective.maxHp)) * 100}
                  />
                </div>
                {!objective.destroyed && !hasEnded && (
                  <SectorTravelControl
                    sector={objective.sector}
                    userSector={user.sector}
                    onNavigate={onNavigate}
                  >
                    {objective.villageId !== side && isRevealed && !isNotice && (
                      <Button
                        size="sm"
                        disabled={user.sector !== objective.sector || busy}
                        onClick={() =>
                          attack.mutate({
                            sector: objective.sector,
                            originSocketId: pusher?.connection.socket_id,
                          })
                        }
                      >
                        {attack.isPending &&
                        attack.variables?.sector === objective.sector
                          ? "Starting battle..."
                          : "Attack guardian"}
                      </Button>
                    )}
                  </SectorTravelControl>
                )}
              </div>
            ))}
          </div>
        </TabsContent>
        <TabsContent value="missions" className="space-y-3 pt-2">
          {isNotice && (
            <p role="status" className="text-sm">
              Espionage and sabotage missions unlock when combat begins.
            </p>
          )}
          <p className="text-muted-foreground text-sm">
            War missions run alongside your regular quests.{" "}
            {isRevealed ? (
              "Travel to a revealed enemy shrine to sabotage it."
            ) : (
              <>
                Gather intelligence in{" "}
                <Link
                  className="font-medium underline underline-offset-4"
                  href={`/travel?sector=${enemyVillage.sector}`}
                  onNavigate={onNavigate}
                >
                  {enemyVillage.name} (sector {enemyVillage.sector})
                </Link>{" "}
                to reveal the war’s shrine locations.
              </>
            )}
          </p>
          {data.attempt && !attempt && (
            <p role="status" className="text-sm">
              Finish or cancel your mission in the other war before starting another.
            </p>
          )}
          {!data.missions.length && (
            <EmptyNote>No war missions are currently available to you.</EmptyNote>
          )}
          {data.missions.map((mission) => (
            <div
              key={`${mission.questId}:${mission.objective.id}`}
              className="flex flex-wrap items-center justify-between gap-3 rounded-lg border bg-popover p-3"
            >
              <div>
                <h3 className="font-semibold">{mission.name}</h3>
                <p className="text-muted-foreground text-sm">
                  {formatSecondsToTimeDisplay(
                    "durationSeconds" in mission.objective
                      ? mission.objective.durationSeconds
                      : 0,
                  )}{" "}
                  ·{" "}
                  {"value" in mission.objective
                    ? mission.objective.value.toLocaleString()
                    : 0}{" "}
                  {mission.objective.task === "espionage"
                    ? "espionage points"
                    : "shrine damage"}
                </p>
              </div>
              <Button
                disabled={hasEnded || isNotice || busy || !!data.attempt}
                onClick={() =>
                  start.mutate({
                    warId,
                    questId: mission.questId,
                    objectiveId: mission.objective.id,
                  })
                }
              >
                {start.isPending &&
                start.variables?.objectiveId === mission.objective.id
                  ? "Starting..."
                  : `Start ${mission.objective.task}`}
              </Button>
            </div>
          ))}
        </TabsContent>
        <TabsContent value="camps" className="space-y-3 pt-2">
          <p className="text-muted-foreground text-sm">
            War events alternate between a {rules.campDurationHours}-hour War Camp and a{" "}
            {rules.cypherHuntDurationHours}-hour Cypher Hunt, with the next event
            opening {rules.campIntervalHours} hours after the previous one closes. Each
            camp win scores {WAR_CAMP_SCORE_PER_WIN} camp points for your side with no
            personal war points (winning side deals {rules.campDamage.toLocaleString()}{" "}
            townhall damage; ties deal no damage). During Cypher Hunt, defeating enemy
            war participants adds {rules.cypherHuntPointsRegular}/
            {rules.cypherHuntPointsAnbu}/{rules.cypherHuntPointsLeader} encryption
            points (Regular / ANBU &amp; Assassin / Elder, Co-Leader &amp; Kage) toward{" "}
            {rules.cypherHuntTarget} and heals the enemy&apos;s unveiled boss by{" "}
            {rules.cypherHuntHealPercRegular}%/{rules.cypherHuntHealPercAnbu}%/
            {rules.cypherHuntHealPercLeader}%. First side to decrypt and defeat its
            persistent boss claims {rules.cypherHuntDamage.toLocaleString()} townhall
            damage and {rules.cypherHuntHealing.toLocaleString()} healing.
          </p>
          {!openCamps.length && !currentCypherHunts.length && (
            <EmptyNote>
              {hasEnded
                ? "War events are closed."
                : isNotice
                  ? "War events open after combat begins."
                  : "No war events are open. Check back for the next camp or Cypher Hunt."}
            </EmptyNote>
          )}
          {currentCypherHunts.map((hunt) => {
            const pct = Math.min(
              100,
              Math.floor((hunt.ownProgress / Math.max(1, hunt.target)) * 100),
            );
            const enemyPct = Math.min(
              100,
              Math.floor((hunt.enemyProgress / Math.max(1, hunt.target)) * 100),
            );
            const huntTeams = cypherTeams.filter(
              (team) => team.attackerEntityId === hunt.id,
            );
            const ownBossPct = Math.round(
              (hunt.ownBossCurrentHealth / Math.max(1, hunt.ownBossMaxHealth)) * 100,
            );
            const enemyBossPct = Math.round(
              (hunt.enemyBossCurrentHealth / Math.max(1, hunt.enemyBossMaxHealth)) *
                100,
            );
            const winnerName =
              hunt.winnerVillageId === w.attackerVillageId
                ? w.attackerVillage.name
                : hunt.winnerVillageId === w.defenderVillageId
                  ? w.defenderVillage.name
                  : null;
            const statusLabel = hunt.resolvedAt
              ? winnerName
                ? `Claimed by ${winnerName}`
                : "Ended"
              : hunt.decryptedAt && hunt.sector !== null
                ? `Boss unveiled · Sector ${hunt.sector}`
                : hunt.ownProgress >= hunt.target
                  ? "Ready to decrypt"
                  : "Encrypting";
            return (
              <div key={hunt.id} className="space-y-3 rounded-lg border bg-popover p-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <h3 className="font-semibold">
                      Cypher Hunt
                      {hunt.sector !== null ? ` · Sector ${hunt.sector}` : ""}
                    </h3>
                    <Badge variant="outline">{statusLabel}</Badge>
                  </div>
                  {!hunt.resolvedAt && (
                    <p className="text-muted-foreground text-sm">
                      Closes in{" "}
                      <Countdown
                        targetDate={hunt.endsAt}
                        timeDiff={timeDiff}
                        onEndShow="a moment"
                      />
                    </p>
                  )}
                </div>
                <div className="grid gap-3 sm:grid-cols-2">
                  <div className="space-y-1">
                    <p className="flex justify-between gap-2 text-sm">
                      <span>Your encryption</span>
                      <span>
                        {hunt.ownProgress} / {hunt.target} ({pct}%)
                      </span>
                    </p>
                    <Progress
                      aria-label="Your Cypher Hunt encryption"
                      value={pct}
                      indicatorClassName="bg-green-600"
                    />
                  </div>
                  <div className="space-y-1">
                    <p className="flex justify-between gap-2 text-sm">
                      <span>
                        {hunt.enemyDecrypted ? "Enemy boss" : "Enemy encryption"}
                      </span>
                      <span>
                        {hunt.enemyDecrypted
                          ? `${enemyBossPct}% HP`
                          : `${hunt.enemyProgress} / ${hunt.target} (${enemyPct}%)`}
                      </span>
                    </p>
                    <Progress
                      aria-label={
                        hunt.enemyDecrypted
                          ? "Enemy Cypher Boss health"
                          : "Enemy Cypher Hunt encryption"
                      }
                      value={hunt.enemyDecrypted ? enemyBossPct : enemyPct}
                      indicatorClassName="bg-red-600"
                    />
                  </div>
                </div>
                {hunt.resolvedAt ? (
                  <p className="text-muted-foreground text-sm">
                    {winnerName
                      ? `${winnerName} defeated their Cypher Boss first, claiming ${rules.cypherHuntDamage.toLocaleString()} townhall damage and ${rules.cypherHuntHealing.toLocaleString()} healing.`
                      : "This Cypher Hunt ended without a boss kill."}
                  </p>
                ) : !hunt.decryptedAt ? (
                  hunt.ownProgress >= hunt.target ? (
                    data.canDecrypt ? (
                      <Button
                        size="sm"
                        disabled={hasEnded || isNotice || busy}
                        onClick={() => decryptCypher.mutate({ huntId: hunt.id })}
                      >
                        {decryptCypher.isPending ? "Decrypting..." : "Decrypt"}
                      </Button>
                    ) : (
                      <p className="text-muted-foreground text-sm">
                        Encryption reached 100%. Waiting for your Kage or an Elder to
                        decrypt the boss location.
                      </p>
                    )
                  ) : (
                    <p className="text-muted-foreground text-sm">
                      Defeat enemy war participants in PvP to advance encryption.
                    </p>
                  )
                ) : (
                  hunt.sector !== null && (
                    <div className="space-y-3">
                      <div className="space-y-1">
                        <p className="flex justify-between gap-2 text-sm">
                          <span>Your Cypher Boss health</span>
                          <span>
                            {hunt.ownBossCurrentHealth.toLocaleString()} /{" "}
                            {hunt.ownBossMaxHealth.toLocaleString()} ({ownBossPct}%)
                          </span>
                        </p>
                        <Progress
                          aria-label="Your Cypher Boss health"
                          value={ownBossPct}
                        />
                      </div>
                      <SectorTravelControl
                        sector={hunt.sector}
                        userSector={user.sector}
                        onNavigate={onNavigate}
                      >
                        {!userCypherTeamId && (
                          <Button
                            size="sm"
                            disabled={
                              hasEnded ||
                              isNotice ||
                              busy ||
                              user.sector !== hunt.sector ||
                              huntTeams.length >= rules.cypherHuntMaxConcurrentTeams
                            }
                            onClick={() => joinCypher.mutate({ huntId: hunt.id })}
                          >
                            {joinCypher.isPending
                              ? "Creating group..."
                              : "Create boss group"}
                          </Button>
                        )}
                      </SectorTravelControl>
                      {huntTeams.length > 0 && (
                        <div className="space-y-2">
                          <h4 className="font-medium text-sm">
                            Active boss groups ({huntTeams.length} /{" "}
                            {rules.cypherHuntMaxConcurrentTeams})
                          </h4>
                          {huntTeams.map((team) => {
                            const isMember = team.id === userCypherTeamId;
                            const isFull = team.queue.length >= team.raidMaxPlayers;
                            const readyAt = secondsFromDate(
                              rules.cypherHuntLobbySeconds,
                              team.createdAt,
                            );
                            const canStart = isFull || readyAt.getTime() <= now;
                            return (
                              <div
                                key={team.id}
                                className="flex flex-wrap items-center justify-between gap-2 rounded-md border p-2 text-sm"
                              >
                                <div className="space-y-0.5">
                                  <p className="font-medium">
                                    Group ({team.queue.length}/{team.raidMaxPlayers}):{" "}
                                    {team.queue
                                      .map((m) => m.user?.username ?? "Ninja")
                                      .join(", ")}
                                  </p>
                                  {!canStart && (
                                    <p className="text-muted-foreground text-xs">
                                      Starts in{" "}
                                      <Countdown
                                        targetDate={readyAt}
                                        timeDiff={timeDiff}
                                        onEndShow="now"
                                      />{" "}
                                      or when full
                                    </p>
                                  )}
                                </div>
                                <div className="flex flex-wrap gap-2">
                                  {isMember ? (
                                    <>
                                      <Button
                                        size="sm"
                                        disabled={
                                          hasEnded || isNotice || busy || !canStart
                                        }
                                        onClick={() =>
                                          startCypher.mutate({
                                            teamId: team.id,
                                            originSocketId:
                                              pusher?.connection.socket_id,
                                          })
                                        }
                                      >
                                        {startCypher.isPending
                                          ? "Starting battle..."
                                          : "Start battle"}
                                      </Button>
                                      <Button
                                        size="sm"
                                        variant="outline"
                                        disabled={busy}
                                        onClick={() => leaveCypher.mutate()}
                                      >
                                        {leaveCypher.isPending
                                          ? "Leaving..."
                                          : "Leave group"}
                                      </Button>
                                    </>
                                  ) : (
                                    <Button
                                      size="sm"
                                      variant="outline"
                                      disabled={
                                        hasEnded ||
                                        isNotice ||
                                        busy ||
                                        isFull ||
                                        !!userCypherTeamId ||
                                        user.sector !== hunt.sector
                                      }
                                      onClick={() =>
                                        joinCypher.mutate({
                                          huntId: hunt.id,
                                          teamId: team.id,
                                        })
                                      }
                                    >
                                      Join group
                                    </Button>
                                  )}
                                </div>
                              </div>
                            );
                          })}
                        </div>
                      )}
                    </div>
                  )
                )}
              </div>
            );
          })}
          {openCamps.map((c) => (
            <div key={c.id} className="space-y-3 rounded-lg border bg-popover p-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="font-semibold">War camp · Sector {c.sector}</h3>
                <p className="text-muted-foreground text-sm">
                  Closes in{" "}
                  <Countdown
                    targetDate={c.endsAt}
                    timeDiff={timeDiff}
                    onEndShow="a moment"
                  />
                </p>
              </div>
              <div className="grid gap-3 sm:grid-cols-2">
                {[
                  { name: w.attackerVillage.name, score: c.attackerScore },
                  { name: w.defenderVillage.name, score: c.defenderScore },
                ].map((village) => (
                  <div key={village.name} className="space-y-1">
                    <p className="flex justify-between gap-2 text-sm">
                      <span>{village.name}</span>
                      <span>{village.score.toLocaleString()} points</span>
                    </p>
                    <Progress
                      aria-label={`${village.name} camp score`}
                      value={
                        (village.score /
                          Math.max(1, c.attackerScore + c.defenderScore)) *
                        100
                      }
                    />
                  </div>
                ))}
              </div>
              <SectorTravelControl
                sector={c.sector}
                userSector={user.sector}
                onNavigate={onNavigate}
              >
                <Button
                  size="sm"
                  disabled={hasEnded || isNotice || busy || user.sector !== c.sector}
                  onClick={() =>
                    camp.mutate({
                      campId: c.id,
                      originSocketId: pusher?.connection.socket_id,
                    })
                  }
                >
                  {camp.isPending && camp.variables?.campId === c.id
                    ? "Starting battle..."
                    : "Attack war camp"}
                </Button>
              </SectorTravelControl>
            </div>
          ))}
        </TabsContent>
        {!isFieldView && (
          <TabsContent value="contributions" className="space-y-3 pt-2">
            <p className="text-muted-foreground text-sm">
              War points equal actual damage dealt to the enemy townhall. Health
              recovered is tracked separately.
            </p>
            <ul className="list-disc space-y-1 pl-5 text-muted-foreground text-sm">
              <li>
                Defeating an opposing war participant: up to {getRolePointRange(rules)}{" "}
                points, depending on your role.
              </li>
              <li>
                Destroying an objective shrine: up to{" "}
                {rules.objectiveDamage.toLocaleString()} points, for the ninja who lands
                the final blow.
              </li>
              <li>
                Landing the killing blow on a Cypher Hunt boss: up to{" "}
                {rules.cypherHuntDamage.toLocaleString()} points (and{" "}
                {rules.cypherHuntHealing.toLocaleString()} healing) shared by the
                winning boss group.
              </li>
              <li>
                Guardian wins and sabotage that leave a shrine standing, espionage and
                war camps help your side but earn no points.
              </li>
            </ul>
            {data.contributions.length ? (
              <Table
                data={[...data.contributions].sort((a, b) => b.damage - a.damage)}
                columns={[
                  { key: "username", header: "Ninja", type: "string" },
                  { key: "damage", header: "Damage / war points", type: "number" },
                  { key: "recovery", header: "Health recovered", type: "number" },
                ]}
                linkColumn="userId"
                linkPrefix="/userid/"
                linkDisabled={(row) => row.isMasked}
                compact
              />
            ) : (
              <EmptyNote>No townhall contributions have been recorded yet.</EmptyNote>
            )}
            <h3 className="font-bold">Kills/Losses</h3>
            <p className="text-muted-foreground text-sm">
              Only PvP wins and losses against opposing war participants count.
            </p>
            {data.combatContributions.length ? (
              <Table
                data={data.combatContributions}
                columns={[
                  { key: "username", header: "Ninja", type: "string" },
                  { key: "kills", header: "Kills", type: "number" },
                  { key: "losses", header: "Losses", type: "number" },
                ]}
                linkColumn="userId"
                linkPrefix="/userid/"
                linkDisabled={(row) => row.isMasked}
                compact
              />
            ) : (
              <EmptyNote>No kills or losses have been recorded yet.</EmptyNote>
            )}
          </TabsContent>
        )}
      </Tabs>
    </section>
  );
};

/** Travel link while away from a sector, its actions, and a marker once there. */
const SectorTravelControl = ({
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

/** Placeholder for a war list with nothing to show. */
const EmptyNote = ({ children }: { children: ReactNode }) => (
  <p className="rounded-lg border bg-popover p-3 text-muted-foreground text-sm">
    {children}
  </p>
);

/** Townhall damage a PvP win deals across all roles, as a range under the war's own rules. */
const getRolePointRange = (rules: WarRules) => {
  const points = [
    rules.regularDamage,
    rules.anbuDamage,
    rules.assassinDamage,
    rules.elderDamage,
    rules.coleaderDamage,
    rules.leaderDamage,
  ];
  const min = Math.min(...points).toLocaleString();
  const max = Math.max(...points).toLocaleString();
  return min === max ? min : `${min}–${max}`;
};
