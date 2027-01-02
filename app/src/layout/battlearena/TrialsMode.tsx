"use client";

import {
  ArrowLeft,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Clock,
  Crown,
  Flame,
  Gift,
  History,
  Lock,
  Swords,
  Trophy,
} from "lucide-react";
import { useEffect, useState } from "react";
import { api } from "@/app/_trpc/client";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { TRIAL_LEADERBOARD_LIMIT, TRIAL_MAX_LEVEL } from "@/drizzle/constants";
import { useNavigationRouter } from "@/hooks/navigation";
import AvatarImage from "@/layout/Avatar";
import Image from "@/layout/Image";
import Loader from "@/layout/Loader";
import { showMutationToast } from "@/libs/toast";
import {
  formatTrialDuration,
  getTrialScalingMultiplier,
  getUnclaimedTrialRewards,
  isTrialEnded,
  isTrialNotStarted,
  isTrialStageUnlocked,
  trialLevelKey,
} from "@/libs/trial";
import { canTestAnyTrialStage, getContentRole } from "@/utils/permissions";
import { useUserDataSelector } from "@/utils/UserContext";
import { hasReward } from "@/validators/rewards";

type TrialsSubView = "active" | "history";

/** Battle Arena Trials mode: active Trial gauntlet, Top-50 final-boss leaderboard, and Trial History. */
export function TrialsMode() {
  const router = useNavigationRouter();
  const utils = api.useUtils();
  const { data: userRoleInfo } = useUserDataSelector((u) => ({
    role: u.role,
    playsAsPlayer: u.playsAsPlayer,
  }));
  const canTestStages = userRoleInfo
    ? canTestAnyTrialStage(getContentRole(userRoleInfo))
    : false;
  const [subView, setSubView] = useState<TrialsSubView>("active");
  const [selectedHistoryTrialId, setSelectedHistoryTrialId] = useState<string | null>(
    null,
  );
  const [selectedBossIndex, setSelectedBossIndex] = useState<number>(0);
  const [selectedLevel, setSelectedLevel] = useState<number>(1);
  const [resumedTrialKey, setResumedTrialKey] = useState<string | null>(null);
  const [leaderboardOpen, setLeaderboardOpen] = useState<boolean>(false);
  const [actionError, setActionError] = useState<string | null>(null);

  const {
    data: activeData,
    isPending: activePending,
    isError: activeError,
  } = api.trial.getActive.useQuery(undefined, { refetchOnMount: "always" });

  const {
    data: historyList,
    isPending: historyPending,
    isError: historyError,
  } = api.trial.getHistory.useQuery(undefined, {
    enabled: subView === "history",
    refetchOnMount: "always",
  });

  const {
    data: selectedHistoryData,
    isPending: selectedHistoryPending,
    isError: selectedHistoryError,
    refetch: refetchSelectedHistory,
  } = api.trial.get.useQuery(
    { id: selectedHistoryTrialId ?? "" },
    {
      enabled: subView === "history" && !!selectedHistoryTrialId,
      refetchOnMount: "always",
    },
  );

  const { mutate: startBattle, isPending: isStarting } =
    api.trial.startBattle.useMutation({
      onSuccess: async (data) => {
        if (data.success) {
          setActionError(null);
          showMutationToast(data);
          await utils.profile.getUser.invalidate();
          router.push("/combat");
        } else {
          setActionError(data.message);
          showMutationToast(data);
        }
      },
      onError: (err) => {
        setActionError(err.message);
      },
    });

  const { mutate: claimRewards, isPending: isClaiming } =
    api.trial.claimRewards.useMutation({
      onSuccess: async (data, variables) => {
        showMutationToast(data);
        if (data.success) {
          setActionError(null);
          await Promise.all([
            utils.trial.getActive.invalidate(),
            utils.trial.getHistory.invalidate(),
            utils.trial.get.invalidate({ id: variables.trialId }),
            utils.profile.getUser.invalidate(),
            utils.jutsu.getUserJutsus.invalidate(),
          ]);
        } else {
          setActionError(data.message);
        }
      },
      onError: (err) => {
        setActionError(err.message);
      },
    });

  const { mutate: claimLeaderboardReward, isPending: isClaimingLeaderboard } =
    api.trial.claimLeaderboardReward.useMutation({
      onSuccess: async (data, variables) => {
        showMutationToast(data);
        if (data.success) {
          setActionError(null);
          await Promise.all([
            utils.trial.getActive.invalidate(),
            utils.trial.getHistory.invalidate(),
            utils.trial.get.invalidate({ id: variables.trialId }),
            utils.profile.getUser.invalidate(),
            utils.jutsu.getUserJutsus.invalidate(),
          ]);
        } else {
          setActionError(data.message);
        }
      },
      onError: (err) => {
        setActionError(err.message);
      },
    });

  const currentData =
    subView === "active"
      ? activeData
      : selectedHistoryTrialId
        ? selectedHistoryData
        : null;

  // Resume at the boss and currently available level when returning to a Trial.
  useEffect(() => {
    if (!currentData) return;
    const key = `${subView}:${currentData.trial.id}:${currentData.progress.unlockedBossIndex}:${currentData.progress.unlockedLevel}`;
    if (resumedTrialKey === key) return;
    setSelectedBossIndex(currentData.progress.unlockedBossIndex);
    setSelectedLevel(currentData.progress.unlockedLevel);
    setResumedTrialKey(key);
  }, [currentData, subView, resumedTrialKey]);

  const handleSelectBoss = (
    bossIndex: number,
    unlockedBoss: number,
    unlockedLvl: number,
    completed: boolean,
  ) => {
    setSelectedBossIndex(bossIndex);
    if (completed || bossIndex < unlockedBoss) {
      setSelectedLevel(TRIAL_MAX_LEVEL);
    } else if (bossIndex === unlockedBoss) {
      setSelectedLevel(unlockedLvl);
    } else {
      setSelectedLevel(1);
    }
    setActionError(null);
  };

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex gap-2">
          <Button
            type="button"
            variant={subView === "active" ? "default" : "outline"}
            onClick={() => {
              setSubView("active");
              setSelectedHistoryTrialId(null);
              setSelectedBossIndex(0);
              setSelectedLevel(1);
              setActionError(null);
            }}
          >
            <Flame className="mr-1.5 h-4 w-4" aria-hidden />
            Active Trial
          </Button>
          <Button
            type="button"
            variant={subView === "history" ? "default" : "outline"}
            onClick={() => {
              setSubView("history");
              setSelectedHistoryTrialId(null);
              setActionError(null);
            }}
          >
            <History className="mr-1.5 h-4 w-4" aria-hidden />
            Trial History
          </Button>
        </div>
        {subView === "history" && selectedHistoryTrialId && (
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={() => {
              setSelectedHistoryTrialId(null);
              setActionError(null);
            }}
          >
            <ArrowLeft className="mr-1 h-4 w-4" aria-hidden />
            Back to Trial History
          </Button>
        )}
      </div>

      {actionError && (
        <div
          role="alert"
          className="border-destructive/50 bg-destructive/10 text-destructive rounded-lg border px-3 py-2 text-sm"
        >
          {actionError}
        </div>
      )}

      {subView === "history" && !selectedHistoryTrialId && (
        <div className="flex flex-col gap-3">
          {historyPending ? (
            <Loader explanation="Loading Trial History" />
          ) : historyError ? (
            <p className="text-muted-foreground text-sm">
              Could not load Trial History. Please try again.
            </p>
          ) : !historyList?.length ? (
            <div className="bg-muted/40 rounded-xl border p-6 text-center text-sm">
              No past Trials are available in Trial History yet.
            </div>
          ) : (
            <div className="grid gap-3 md:grid-cols-2">
              {historyList.map(({ trial: entry, progress }) => {
                const totalStages = entry.bosses.length * TRIAL_MAX_LEVEL;
                const cleared = progress.clearedLevels.length;
                return (
                  <article
                    key={entry.id}
                    className="bg-card flex flex-col gap-3 rounded-xl border p-4"
                  >
                    <div className="flex items-start gap-3">
                      <Image
                        src={entry.image}
                        alt={entry.name}
                        width={72}
                        height={72}
                        className="h-16 w-16 shrink-0 rounded-lg object-cover"
                      />
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-2">
                          <h3 className="truncate text-base font-bold">{entry.name}</h3>
                          {entry.status === "HIDDEN" && (
                            <Badge variant="outline" className="shrink-0">
                              Hidden
                            </Badge>
                          )}
                          {progress.completedAt && (
                            <Badge variant="secondary" className="shrink-0">
                              Completed
                            </Badge>
                          )}
                        </div>
                        <p className="text-muted-foreground mt-1 line-clamp-2 text-xs">
                          {entry.description}
                        </p>
                        <p className="text-muted-foreground mt-1 text-xs">
                          {cleared} / {totalStages} stages cleared
                          {progress.bestFinalBossMs !== null
                            ? ` · Best Final Boss: ${formatTrialDuration(progress.bestFinalBossMs)}`
                            : ""}
                        </p>
                      </div>
                    </div>
                    <Button
                      type="button"
                      variant="outline"
                      onClick={() => {
                        setSelectedHistoryTrialId(entry.id);
                        setSelectedBossIndex(progress.unlockedBossIndex);
                        setSelectedLevel(progress.unlockedLevel);
                        setActionError(null);
                      }}
                    >
                      Play Trial
                    </Button>
                  </article>
                );
              })}
            </div>
          )}
        </div>
      )}

      {(subView === "active" || !!selectedHistoryTrialId) &&
        ((subView === "active" && activePending) ||
        (subView === "history" && selectedHistoryPending) ? (
          <Loader explanation="Loading Trial" />
        ) : subView === "active" && activeError ? (
          <p className="text-muted-foreground text-sm">
            Could not load the active Trial. Please try again.
          </p>
        ) : subView === "history" && selectedHistoryError ? (
          <div className="bg-muted/40 flex flex-col items-center gap-3 rounded-xl border p-6 text-center">
            <p className="text-sm font-medium">
              Could not load this Trial from Trial History.
            </p>
            <Button
              type="button"
              variant="outline"
              onClick={() => void refetchSelectedHistory()}
            >
              Retry
            </Button>
          </div>
        ) : !currentData ? (
          <div className="bg-muted/40 flex flex-col items-center gap-3 rounded-xl border p-6 text-center">
            <p className="text-sm font-medium">There is no active Trial right now.</p>
            <p className="text-muted-foreground text-xs">
              Check Trial History to challenge past Trials you may have missed.
            </p>
            <Button
              type="button"
              variant="outline"
              onClick={() => setSubView("history")}
            >
              <History className="mr-1.5 h-4 w-4" aria-hidden />
              Open Trial History
            </Button>
          </div>
        ) : (
          (() => {
            const { trial: entry, progress, leaderboard, playerRank } = currentData;
            const safeBossIndex = Math.min(
              selectedBossIndex,
              Math.max(0, entry.bossDetails.length - 1),
            );
            const activeBoss = entry.bossDetails[safeBossIndex];
            const clearedSet = new Set(progress.clearedLevels);
            const unclaimed = getUnclaimedTrialRewards(
              progress,
              entry.levelReward,
              entry.completionReward,
            );
            const hasUnclaimed =
              unclaimed.unclaimedLevelKeys.length > 0 ||
              unclaimed.includeCompletionReward;
            const stageUnlocked =
              canTestStages ||
              isTrialStageUnlocked(
                progress,
                safeBossIndex,
                selectedLevel,
                entry.bossDetails.length,
              );
            const statMult = getTrialScalingMultiplier(
              selectedLevel,
              entry.statScalingPercent,
            );
            const tagMult = getTrialScalingMultiplier(
              selectedLevel,
              entry.tagScalingPercent,
            );
            const levelReward = entry.levelReward;
            const notStarted = isTrialNotStarted(entry);
            const ended = isTrialEnded(entry);
            const activeLockedBySchedule =
              !canTestStages && (notStarted || (entry.status === "ACTIVE" && ended));
            const rankReward =
              playerRank !== null &&
              playerRank >= 1 &&
              playerRank <= TRIAL_LEADERBOARD_LIMIT
                ? entry.leaderboardRewards?.[playerRank - 1]
                : undefined;
            const canClaimLeaderboard =
              ended &&
              playerRank !== null &&
              playerRank >= 1 &&
              playerRank <= TRIAL_LEADERBOARD_LIMIT &&
              !progress.leaderboardRewardClaimed &&
              !!rankReward &&
              hasReward(rankReward);

            return (
              <div className="flex flex-col gap-4">
                {/* Trial Header */}
                <div className="bg-card flex flex-col gap-3 rounded-xl border p-4 sm:flex-row sm:items-center">
                  <Image
                    src={entry.image}
                    alt={entry.name}
                    width={96}
                    height={96}
                    className="h-20 w-20 shrink-0 rounded-xl object-cover"
                  />
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <h2 className="text-lg font-bold">{entry.name}</h2>
                      <Badge
                        variant={
                          entry.status === "HIDDEN"
                            ? "outline"
                            : ended
                              ? "secondary"
                              : entry.status === "ACTIVE"
                                ? "default"
                                : "secondary"
                        }
                      >
                        {entry.status === "HIDDEN"
                          ? "Hidden (Staff Test)"
                          : ended
                            ? "Trial Ended"
                            : entry.status === "ACTIVE"
                              ? "Active Trial"
                              : "Trial History"}
                      </Badge>
                      {progress.completedAt && (
                        <Badge
                          variant="outline"
                          className="border-emerald-500 text-emerald-600"
                        >
                          Completed
                        </Badge>
                      )}
                      {progress.leaderboardRewardClaimed && (
                        <Badge variant="outline">Leaderboard Reward Claimed</Badge>
                      )}
                    </div>
                    <p className="text-muted-foreground mt-1 text-sm">
                      {entry.description}
                    </p>
                    <div className="text-muted-foreground mt-2 flex flex-wrap gap-3 text-xs">
                      <span>
                        Stat &amp; Pool Increase: +{entry.statScalingPercent}% per level
                      </span>
                      <span>Tag Increase: +{entry.tagScalingPercent}% per level</span>
                      <span>
                        Progress: {progress.clearedLevels.length} /{" "}
                        {entry.bossDetails.length * TRIAL_MAX_LEVEL} stages
                      </span>
                      {entry.startsAt && (
                        <span>Starts: {new Date(entry.startsAt).toLocaleString()}</span>
                      )}
                      {entry.endsAt && (
                        <span>Ends: {new Date(entry.endsAt).toLocaleString()}</span>
                      )}
                      <span>Manual combat only · Free retries</span>
                    </div>
                  </div>
                  <div className="flex shrink-0 flex-col gap-2">
                    {hasUnclaimed && (
                      <Button
                        type="button"
                        disabled={isClaiming}
                        onClick={() => claimRewards({ trialId: entry.id })}
                      >
                        <Gift className="mr-1.5 h-4 w-4" aria-hidden />
                        {isClaiming
                          ? "Claiming..."
                          : `Claim Rewards (${unclaimed.unclaimedLevelKeys.length + (unclaimed.includeCompletionReward ? 1 : 0)})`}
                      </Button>
                    )}
                    {canClaimLeaderboard && playerRank !== null && (
                      <Button
                        type="button"
                        variant="secondary"
                        disabled={isClaimingLeaderboard}
                        onClick={() => claimLeaderboardReward({ trialId: entry.id })}
                      >
                        <Trophy className="mr-1.5 h-4 w-4 text-amber-500" aria-hidden />
                        {isClaimingLeaderboard
                          ? "Claiming..."
                          : `Claim Rank #${playerRank} Reward`}
                      </Button>
                    )}
                  </div>
                </div>

                {/* Boss Selector */}
                <div className="grid gap-2 sm:grid-cols-3 lg:grid-cols-5">
                  {entry.bossDetails.map((boss, idx) => {
                    const bossUnlocked =
                      canTestStages ||
                      !!progress.completedAt ||
                      idx <= progress.unlockedBossIndex;
                    const bossClearedCount = Array.from(
                      { length: TRIAL_MAX_LEVEL },
                      (_, i) => trialLevelKey(idx, i + 1),
                    ).filter((key) => clearedSet.has(key)).length;
                    const isSelected = idx === safeBossIndex;
                    return (
                      <button
                        key={`${boss.aiId}-${idx}`}
                        type="button"
                        onClick={() =>
                          handleSelectBoss(
                            idx,
                            progress.unlockedBossIndex,
                            progress.unlockedLevel,
                            !!progress.completedAt,
                          )
                        }
                        className={`flex flex-col items-center gap-1.5 rounded-xl border p-3 text-center transition ${
                          isSelected
                            ? "border-primary bg-primary/5 ring-primary/30 ring-2"
                            : "bg-card hover:bg-muted/40"
                        } ${!bossUnlocked ? "opacity-60" : ""}`}
                      >
                        <div className="relative">
                          <AvatarImage
                            href={boss.aiAvatar}
                            alt={boss.aiName}
                            size={56}
                            hover_effect={false}
                          />
                          {!bossUnlocked && (
                            <span className="bg-background/85 absolute inset-0 flex items-center justify-center rounded-full">
                              <Lock className="h-4 w-4" aria-hidden />
                            </span>
                          )}
                        </div>
                        <div className="flex items-center gap-1 text-xs font-bold">
                          {boss.isFinalBoss && (
                            <Crown className="h-3.5 w-3.5 text-amber-500" aria-hidden />
                          )}
                          <span className="line-clamp-1">{boss.aiName}</span>
                        </div>
                        <span className="text-muted-foreground text-[11px]">
                          {boss.isFinalBoss ? "Final Boss" : `Sub-Boss ${idx + 1}`} ·{" "}
                          {bossClearedCount}/{TRIAL_MAX_LEVEL}
                        </span>
                      </button>
                    );
                  })}
                </div>

                {/* Level Grid & Challenge Panel */}
                {activeBoss && (
                  <div className="bg-card flex flex-col gap-3 rounded-xl border p-4">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <h3 className="flex items-center gap-1.5 text-base font-bold">
                          {activeBoss.isFinalBoss && (
                            <Crown className="h-4 w-4 text-amber-500" aria-hidden />
                          )}
                          {activeBoss.aiName}
                        </h3>
                        <p className="text-muted-foreground text-xs">
                          Level {selectedLevel}: {Math.round(statMult * 100)}% base
                          stats &amp; pools · {Math.round(tagMult * 100)}% AI tag power
                          {activeBoss.isFinalBoss && selectedLevel === TRIAL_MAX_LEVEL
                            ? " · Ranked on Trial Leaderboard"
                            : ""}
                        </p>
                      </div>
                      <Button
                        type="button"
                        disabled={
                          !stageUnlocked || activeLockedBySchedule || isStarting
                        }
                        onClick={() =>
                          startBattle({
                            trialId: entry.id,
                            bossIndex: safeBossIndex,
                            level: selectedLevel,
                          })
                        }
                      >
                        <Swords className="mr-1.5 h-4 w-4" aria-hidden />
                        {isStarting
                          ? "Entering..."
                          : !canTestStages && notStarted
                            ? "Not Started Yet"
                            : !canTestStages && entry.status === "ACTIVE" && ended
                              ? "Trial Ended"
                              : `Challenge Level ${selectedLevel}`}
                      </Button>
                    </div>

                    <div className="grid grid-cols-5 gap-2 sm:grid-cols-10">
                      {Array.from({ length: TRIAL_MAX_LEVEL }, (_, i) => {
                        const lvl = i + 1;
                        const unlocked =
                          canTestStages ||
                          isTrialStageUnlocked(
                            progress,
                            safeBossIndex,
                            lvl,
                            entry.bossDetails.length,
                          );
                        const cleared = clearedSet.has(
                          trialLevelKey(safeBossIndex, lvl),
                        );
                        const isSelected = lvl === selectedLevel;
                        return (
                          <button
                            key={lvl}
                            type="button"
                            onClick={() => {
                              setSelectedLevel(lvl);
                              setActionError(null);
                            }}
                            className={`flex h-11 flex-col items-center justify-center rounded-lg border text-xs font-semibold transition ${
                              isSelected
                                ? "border-primary bg-primary text-primary-foreground"
                                : cleared
                                  ? "border-emerald-500/40 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300"
                                  : unlocked
                                    ? "bg-background hover:bg-muted"
                                    : "bg-muted/40 text-muted-foreground opacity-60"
                            }`}
                          >
                            <span>Lv {lvl}</span>
                            {cleared ? (
                              <CheckCircle2 className="h-3 w-3" aria-hidden />
                            ) : !unlocked ? (
                              <Lock className="h-3 w-3" aria-hidden />
                            ) : null}
                          </button>
                        );
                      })}
                    </div>

                    <div className="text-muted-foreground flex flex-wrap gap-4 border-t pt-2 text-xs">
                      <span>
                        Level {selectedLevel} Reward:{" "}
                        {levelReward && hasReward(levelReward)
                          ? "Configured (granted once on clear)"
                          : "None"}
                      </span>
                      <span>
                        Trial Completion Reward:{" "}
                        {hasReward(entry.completionReward)
                          ? progress.completionRewardClaimed
                            ? "Claimed"
                            : "Granted once on Final Boss Lv 10 clear"
                          : "None"}
                      </span>
                    </div>
                  </div>
                )}

                {/* Collapsible Top 10 Final Boss Leaderboard (closed by default) */}
                <div className="bg-card flex flex-col rounded-xl border">
                  <button
                    type="button"
                    aria-expanded={leaderboardOpen}
                    onClick={() => setLeaderboardOpen((open) => !open)}
                    className="flex w-full flex-wrap items-center justify-between gap-2 p-4 text-left"
                  >
                    <span className="flex items-center gap-1.5 text-base font-bold">
                      <Trophy className="h-4 w-4 text-amber-500" aria-hidden />
                      Final Boss Leaderboard (Top 10)
                    </span>
                    <span className="text-muted-foreground flex items-center gap-2 text-xs">
                      {playerRank !== null && progress.bestFinalBossMs !== null ? (
                        <span className="flex items-center gap-1 font-medium">
                          <Clock className="h-3.5 w-3.5" aria-hidden />
                          Your Rank: #{playerRank} ·{" "}
                          {formatTrialDuration(progress.bestFinalBossMs)}
                        </span>
                      ) : (
                        <span>Your Rank: Unranked</span>
                      )}
                      {leaderboardOpen ? (
                        <ChevronUp className="h-4 w-4" aria-hidden />
                      ) : (
                        <ChevronDown className="h-4 w-4" aria-hidden />
                      )}
                    </span>
                  </button>
                  {leaderboardOpen && (
                    <div className="flex flex-col gap-3 border-t p-4 pt-3">
                      {!leaderboard.length ? (
                        <p className="text-muted-foreground text-sm">
                          No players have defeated the Final Boss (Level 10) yet. Be the
                          first!
                        </p>
                      ) : (
                        <div className="overflow-x-auto">
                          <table className="w-full text-left text-sm">
                            <thead>
                              <tr className="text-muted-foreground border-b text-xs">
                                <th className="py-2 pr-3">#</th>
                                <th className="py-2 pr-3">Ninja</th>
                                <th className="py-2 pr-3">Fastest Time</th>
                                <th className="py-2">Completed</th>
                              </tr>
                            </thead>
                            <tbody>
                              {leaderboard.map((row, idx) => (
                                <tr
                                  key={row.userId}
                                  className="border-b last:border-b-0"
                                >
                                  <td className="py-2 pr-3 font-semibold">{idx + 1}</td>
                                  <td className="py-2 pr-3">
                                    <div className="flex items-center gap-2">
                                      <AvatarImage
                                        href={row.avatar}
                                        alt={row.username}
                                        size={28}
                                        hover_effect={false}
                                      />
                                      <span className="font-medium">
                                        {row.username}
                                      </span>
                                      <span className="text-muted-foreground text-xs">
                                        Lv {row.level}
                                      </span>
                                    </div>
                                  </td>
                                  <td className="py-2 pr-3 font-mono font-semibold">
                                    {row.bestFinalBossMs !== null
                                      ? formatTrialDuration(row.bestFinalBossMs)
                                      : "-"}
                                  </td>
                                  <td className="text-muted-foreground py-2 text-xs">
                                    {row.bestFinalBossAt
                                      ? new Date(
                                          row.bestFinalBossAt,
                                        ).toLocaleDateString()
                                      : "-"}
                                  </td>
                                </tr>
                              ))}
                            </tbody>
                          </table>
                        </div>
                      )}
                      {playerRank !== null &&
                        playerRank > leaderboard.length &&
                        progress.bestFinalBossMs !== null && (
                          <p className="text-muted-foreground border-t pt-2 text-xs">
                            Your current rank: <b>#{playerRank}</b> (
                            {formatTrialDuration(progress.bestFinalBossMs)})
                          </p>
                        )}
                    </div>
                  )}
                </div>
              </div>
            );
          })()
        ))}
    </div>
  );
}
