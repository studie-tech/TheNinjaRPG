"use client";

import { noCase } from "change-case";
import { useAtomValue, useSetAtom } from "jotai";
import {
  ArrowDown,
  ArrowRight,
  ArrowUp,
  ArrowUpDown,
  BookOpen,
  Briefcase,
  ChevronDown,
  Coins,
  Compass,
  Dumbbell,
  Eye,
  EyeOff,
  Gift,
  Hammer,
  LockKeyhole,
  type LucideIcon,
  MapPin,
  RotateCcw,
  ShieldCheck,
  Swords,
  Target,
  Timer,
} from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { api } from "@/app/_trpc/client";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Progress } from "@/components/ui/progress";
import { Skeleton } from "@/components/ui/skeleton";
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import {
  COST_STREAK_CATCHUP_DAY,
  MASTERY_QUEUE_KIND_LABELS,
  MasteryQueueKinds,
} from "@/drizzle/constants";
import { useActivityStreaks } from "@/hooks/useActivityStreaks";
import { useClaimBankInterest, usePendingBankInterest } from "@/hooks/useBankInterest";
import { useClaimStreakDay } from "@/hooks/useClaimStreakDay";
import { useHuntingSession } from "@/hooks/useHuntingSession";
import { useRefreshAt } from "@/hooks/useRefreshAt";
import { useSectorVillage } from "@/hooks/useSectorVillage";
import Confirm from "@/layout/Confirm";
import Countdown from "@/layout/Countdown";
import Image from "@/layout/Image";
import LevelUpBtn from "@/layout/LevelUpBtn";
import Link from "@/layout/Link";
import Loader from "@/layout/Loader";
import { LogbookActive } from "@/layout/Logbook";
import { QueryError } from "@/layout/QueryError";
import { PendingRewardChoices } from "@/layout/RewardChoice";
import { academyQuestIdsAtom } from "@/libs/academyLessons";
import { actionStatusMessage } from "@/libs/actionReadiness";
import { bankAccessBlockMessage } from "@/libs/bank";
import { CS_DAILY_SECONDS } from "@/libs/chakraStorm/content";
import { confirmedTravelHrefAtom } from "@/libs/confirmedTravel";
import { getRewardPreview } from "@/libs/objectives";
import {
  buildDashboardCatalogue,
  type DashboardCatalogueEntry,
  dashboardContentActionLabel,
  dashboardContentBadgeLabel,
  dashboardContentHref,
  dashboardLevelPercent,
  dashboardLevelProgress,
  dashboardRaidAction,
  dashboardTrainingAction,
  describeOccupationLine,
  type OccupationAction,
  orderDashboardContent,
  selectDashboardHighlights,
} from "@/libs/profileDashboard";
import { cn } from "@/libs/shadui";
import { sbElusiveBounty } from "@/libs/silentBlade/content";
import { sbElusiveTaken } from "@/libs/silentBlade/progress";
import { getStoryDockItem, isSystemUnlocked } from "@/libs/storyGuidance";
import { tdDailyDutyDone, tdDailyReward } from "@/libs/towerDefense/balance";
import { getMasteryTrainingState, masteryTrainingEndsAt } from "@/libs/train";
import { isTutorialActive } from "@/libs/tutorialStatus";
import { moveItem } from "@/utils/array";
import { calculatePercent } from "@/utils/math";
import { safeLocalStorageGetItem, safeLocalStorageSetItem } from "@/utils/storage";
import { capitalizeFirstLetter, stripHtmlPreview } from "@/utils/string";
import { nextUtcDayAt } from "@/utils/time";
import { useRequiredUserData } from "@/utils/UserContext";

const dashboardSections = ["now", "catalogue", "progress"] as const;
type DashboardSectionId = (typeof dashboardSections)[number];

/** Summarize actionable progress, rewards and the current occupation in reorderable sections. */
export default function ProfileDashboard({ settings }: { settings?: React.ReactNode }) {
  const { data: userData, timeDiff } = useRequiredUserData();
  const setConfirmedTravelHref = useSetAtom(confirmedTravelHrefAtom);
  const academyQuestIds = useAtomValue(academyQuestIdsAtom);
  const utils = api.useUtils();
  const { sectorVillage, isLoading: isLoadingSector } = useSectorVillage(userData);
  const [showAllContent, setShowAllContent] = useState(false);
  const [isEditingLayout, setIsEditingLayout] = useState(false);
  const [sectionOrder, setSectionOrder] = useState<DashboardSectionId[]>([
    ...dashboardSections,
  ]);
  useEffect(() => {
    const stored = readStoredSectionOrder();
    if (stored) setSectionOrder(stored);
  }, []);
  const moveSection = (id: DashboardSectionId, direction: -1 | 1) => {
    const next = moveItem(sectionOrder, sectionOrder.indexOf(id), direction);
    if (next === sectionOrder) return;
    setSectionOrder(next);
    safeLocalStorageSetItem("profileDashboardOrder", JSON.stringify(next));
  };

  const dashboard = api.profile.getDashboard.useQuery(undefined, {
    staleTime: 60_000,
  });
  const streaks = useActivityStreaks(true, timeDiff);
  const interest = usePendingBankInterest(true, timeDiff);
  const sidebarTimers = api.profile.getSidebarTimers.useQuery();
  const hunting = useHuntingSession(userData?.occupation === "HUNTER");

  const claimInterest = useClaimBankInterest();
  const claimStreak = useClaimStreakDay();

  const claimableStreak = streaks.data?.streaks.find((streak) => streak.canClaimToday);
  const catchUpStreak = streaks.data?.streaks.find((streak) => streak.needsCatchUp);
  const recurringStreak = streaks.data?.activeRecurringConfig;
  const canClaimInterest =
    (interest.data?.totalPending ?? 0) > 0 &&
    !!userData &&
    !bankAccessBlockMessage(userData);
  const claimableRaidRewards =
    dashboard.data?.raidRewards.reduce((sum, raid) => sum + raid.claimableCount, 0) ??
    0;

  const training = sidebarTimers.data?.jutsuTraining
    ? {
        title: `${sidebarTimers.data.jutsuTraining.name} to level ${sidebarTimers.data.jutsuTraining.level}`,
        startedAt: sidebarTimers.data.jutsuTraining.trainingStartedAt,
        endsAt: sidebarTimers.data.jutsuTraining.finishTraining,
      }
    : null;
  // Jutsu levels waiting behind the active training
  const jutsuQueue = sidebarTimers.data?.jutsuQueue;
  const jutsuQueueNote =
    jutsuQueue?.next && jutsuQueue.count > 0
      ? `Next: ${jutsuQueue.next.name} to level ${jutsuQueue.next.level}${jutsuQueue.count > 1 ? ` (+${jutsuQueue.count - 1} more queued)` : ""}`
      : null;
  const masteryTraining = userData
    ? MasteryQueueKinds.flatMap((kind) => {
        const session = getMasteryTrainingState(userData, kind);
        return session.stat
          ? [
              {
                kind,
                label: MASTERY_QUEUE_KIND_LABELS[kind],
                title: capitalizeFirstLetter(noCase(session.stat)),
                startedAt: session.startedAt,
                endsAt: masteryTrainingEndsAt(userData, kind),
              },
            ]
          : [];
      })
    : [];
  const craftingTimers = [
    ...(sidebarTimers.data?.crafting
      ? [
          {
            kind: "crafting" as const,
            label: "Crafting",
            title: sidebarTimers.data.crafting.itemName,
            href: "/occupation",
            startedAt: sidebarTimers.data.crafting.craftingStartedAt,
            endsAt: sidebarTimers.data.crafting.craftingFinishedAt,
          },
        ]
      : []),
    ...(sidebarTimers.data?.imbuement
      ? [
          {
            kind: "imbuement" as const,
            label:
              sidebarTimers.data.imbuement.service === "DISIMBUE"
                ? "Removing crystal"
                : "Imbuing",
            title: sidebarTimers.data.imbuement.targetName,
            href: "/occupation",
            startedAt: sidebarTimers.data.imbuement.craftingStartedAt,
            endsAt: sidebarTimers.data.imbuement.craftingFinishedAt,
          },
        ]
      : []),
  ];

  const catalogue = useMemo(
    () =>
      userData
        ? buildDashboardCatalogue(
            dashboard.data?.candidates ?? [],
            userData,
            sectorVillage,
          )
        : [],
    [dashboard.data?.candidates, userData, sectorVillage],
  );

  const previewContent = useMemo(() => {
    if (showAllContent)
      return orderDashboardContent(catalogue, userData?.dashboardContentPriority);
    return selectDashboardHighlights(catalogue, 4, userData?.dashboardContentPriority);
  }, [catalogue, showAllContent, userData?.dashboardContentPriority]);

  const now = new Date(Date.now() - timeDiff);
  useRefreshAt(
    [
      nextUtcDayAt(now),
      ...(dashboard.data?.candidates ?? []).flatMap((entry) => [
        entry.startsAt,
        entry.endsAt,
      ]),
      ...(userData?.activeRaids ?? []).map((raid) => raid.raidEndsAt),
    ],
    () => {
      void Promise.allSettled([
        dashboard.refetch({ cancelRefetch: false }),
        utils.profile.getUser.invalidate(),
      ]);
    },
    timeDiff,
  );

  if (!userData) return <Loader explanation="Loading your logbook..." />;

  // The chapter card only offers a chapter the Academy can hand out.
  const storyItem = isTutorialActive(userData)
    ? null
    : getStoryDockItem(userData, academyQuestIds);
  const storyContinuation =
    storyItem?.kind === "chapterReady" &&
    (storyItem.navigation === "G2" || storyItem.navigation === "G3")
      ? storyItem
      : null;
  // A chapter can leave the logbook empty between quests. Wait for the
  // Academy listing before replacing the usual activity recommendation.
  const followUpTitle =
    userData.guidanceLevel !== "OFF" &&
    academyQuestIds &&
    storyItem?.kind === "chapterReady"
      ? storyItem.followUpTitle
      : undefined;

  const hasActiveQuests = userData.userQuests.some(
    (entry) => !["tier", "achievement"].includes(entry.quest.questType),
  );
  const activeRaids = (userData.activeRaids ?? []).flatMap((raid) => {
    const progress = dashboard.data?.raidProgress.find(
      (entry) => entry.raidId === raid.id,
    );
    return progress
      ? [
          {
            ...raid,
            damageDealt: progress.damageDealt,
            action: dashboardRaidAction(raid.sector, userData),
          },
        ]
      : [];
  });
  const recommended =
    catalogue.find((entry) => entry.availability === "available") ?? catalogue[0];
  const occupationLine = describeOccupationLine({
    occupation: userData.occupation,
    canReturnToSite: !isTutorialActive(userData),
    craftingUser: userData,
    now,
    quests: userData.userQuests,
    trackers: userData.questData,
    hunting: hunting.data,
    craftingItemName:
      userData.occupation === "CRAFTING" &&
      sidebarTimers.isLoading &&
      !sidebarTimers.data
        ? undefined
        : (sidebarTimers.data?.crafting?.itemName ?? null),
  });
  const visibleCraftTimers = craftingTimers.filter(
    (timer) => !(timer.kind === "crafting" && occupationLine.craftTimer),
  );
  const isMilestoneProgression = userData.rank === "ELITE JONIN";
  const levelProgress = dashboardLevelPercent(userData);
  const claimsLoading = streaks.isLoading || interest.isLoading || dashboard.isLoading;
  const claimsFailed = streaks.isError || interest.isError || dashboard.isError;
  const streakNeedsAttention = Boolean(
    claimableStreak || catchUpStreak || recurringStreak,
  );
  const bankWaiting = (interest.data?.totalPending ?? 0) > 0;
  const hasCollectible =
    streakNeedsAttention || bankWaiting || claimableRaidRewards > 0;
  const recurringReward = getRewardPreview(
    recurringStreak?.rewards.find((reward) => reward.dayNumber === 1)?.rewards ?? null,
  );
  const craftTimer = craftingTimers.find((timer) => timer.kind === "crafting");
  const trainingAction = dashboardTrainingAction(userData, !!training, sectorVillage);
  const trainingRestrictionLabel =
    trainingAction.href === "/travel"
      ? trainingAction.disabled
        ? "Must be awake"
        : "Return to village"
      : undefined;
  const bankBlockMessage = bankAccessBlockMessage(userData);
  const levelStatus = dashboardLevelProgress(userData);
  const raidTitle =
    dashboard.data?.raidRewards.length === 1
      ? (dashboard.data.raidRewards[0]?.raidName ?? "Raid rewards")
      : "Raid rewards";
  const pendingInterestDays = interest.data?.records.length ?? 0;
  const dailyDuty = tdDailyReward(userData.level);
  const elusiveBounty = sbElusiveBounty(userData.level);
  // Daily minigame rows appear once the story (or the player’s level) opens them, until
  // that day's duty is done.
  const showGuardHall =
    isSystemUnlocked(userData, "towerDefense") &&
    !tdDailyDutyDone(userData.towerDefenseDutyAt, now);
  const showScoutPost =
    isSystemUnlocked(userData, "chakraStorm") &&
    !tdDailyDutyDone(userData.chakraStormDutyAt, now);
  const hasEnergyQueue = (userData.queue ?? []).some(
    (entry) => entry.kind === "ENERGY",
  );

  const sections = {
    now: {
      action: null,
      heading: (
        <SectionHeader eyebrow="Right now" title="In progress" id="now-heading" />
      ),
      content: (
        <>
          <div
            id="tutorial-dashboard-now"
            data-spotlight-panel=""
            className="rounded-md border bg-card px-4"
          >
            {streaks.isError && (
              <div className="border-t py-3 first:border-t-0">
                <QueryError
                  layout="panel"
                  retryLabel="Retry"
                  message="The activity streak could not be loaded."
                  onRetry={() => void streaks.refetch()}
                />
              </div>
            )}
            {interest.isError && (
              <div className="border-t py-3 first:border-t-0">
                <QueryError
                  layout="panel"
                  retryLabel="Retry"
                  message="Bank interest could not be loaded."
                  onRetry={() => void interest.refetch()}
                />
              </div>
            )}
            {dashboard.isError && (
              <div className="border-t py-3 first:border-t-0">
                <QueryError
                  layout="panel"
                  retryLabel="Retry"
                  message="Raid rewards could not be loaded."
                  onRetry={() => void dashboard.refetch()}
                />
              </div>
            )}
            {catchUpStreak && (
              <StatusRow
                label="Streak"
                title={`${catchUpStreak.daysToGo ?? 1} ${(catchUpStreak.daysToGo ?? 1) === 1 ? "day" : "days"} behind`}
                detail={`Day ${catchUpStreak.nextDayNumber}: ${getRewardPreview(catchUpStreak.nextRewards) || "Daily reward"}. ${COST_STREAK_CATCHUP_DAY} rep per day to catch up.`}
                note={
                  <>
                    {claimStreak.error && (
                      <p className="text-destructive">{claimStreak.error.message}</p>
                    )}
                  </>
                }
                action={
                  <>
                    <Confirm
                      title="Reset Streak"
                      button={
                        <Button
                          size="sm"
                          variant="outline"
                          disabled={claimStreak.isPending}
                          className="w-full gap-1.5"
                        >
                          <RotateCcw className="h-4 w-4" />
                          Reset
                        </Button>
                      }
                      onAccept={(event) => {
                        event.preventDefault();
                        claimStreak.mutate({
                          configId: catchUpStreak.configId,
                          reset: true,
                        });
                      }}
                    >
                      <p>
                        Your streak will reset to day 1. Current progress (day{" "}
                        {catchUpStreak.currentDay}) will be lost.
                      </p>
                    </Confirm>
                    <RowAction
                      icon={Timer}
                      variant="default"
                      disabled={claimStreak.isPending}
                      onClick={() =>
                        claimStreak.mutate({
                          configId: catchUpStreak.configId,
                          payCatchUp: true,
                        })
                      }
                    >
                      {claimStreak.isPending ? "Claiming..." : "Catch up"}
                    </RowAction>
                  </>
                }
              />
            )}
            {!catchUpStreak && claimableStreak && (
              <StatusRow
                id="tutorial-dashboard-streak"
                label="Streak"
                title={`Day ${claimableStreak.nextDayNumber}`}
                detail={
                  getRewardPreview(claimableStreak.nextRewards) ||
                  "Claim today’s activity reward."
                }
                note={
                  <>
                    {claimStreak.error && (
                      <p className="text-destructive">{claimStreak.error.message}</p>
                    )}
                  </>
                }
                action={
                  <RowAction
                    icon={Gift}
                    variant="default"
                    disabled={claimStreak.isPending}
                    onClick={() =>
                      claimStreak.mutate({ configId: claimableStreak.configId })
                    }
                  >
                    {claimStreak.isPending ? "Claiming..." : "Claim"}
                  </RowAction>
                }
              />
            )}
            {!catchUpStreak && !claimableStreak && recurringStreak && (
              <StatusRow
                id="tutorial-dashboard-streak"
                label="Streak"
                title="Day 1"
                detail={recurringReward || "Claim today’s activity reward."}
                note={
                  <>
                    {claimStreak.error && (
                      <p className="text-destructive">{claimStreak.error.message}</p>
                    )}
                  </>
                }
                action={
                  <RowAction
                    icon={Gift}
                    variant="default"
                    disabled={claimStreak.isPending}
                    onClick={() => claimStreak.mutate({ configId: recurringStreak.id })}
                  >
                    {claimStreak.isPending ? "Claiming..." : "Claim"}
                  </RowAction>
                }
              />
            )}
            {bankWaiting && (
              <StatusRow
                label="Bank"
                title={`${(interest.data?.totalPending ?? 0).toLocaleString()} ryo`}
                detail={
                  pendingInterestDays > 0
                    ? `${pendingInterestDays} unclaimed ${pendingInterestDays === 1 ? "day" : "days"}`
                    : "Ready to collect"
                }
                note={
                  claimInterest.error && (
                    <p className="text-destructive">{claimInterest.error.message}</p>
                  )
                }
                action={
                  <RowAction
                    restriction={bankBlockMessage}
                    icon={Coins}
                    variant="default"
                    disabled={!canClaimInterest || claimInterest.isPending}
                    onClick={() => claimInterest.mutate()}
                  >
                    {claimInterest.isPending ? "Collecting..." : "Collect"}
                  </RowAction>
                }
              />
            )}
            {claimableRaidRewards > 0 && (
              <StatusRow
                label="Raids"
                title={raidTitle}
                detail={`${claimableRaidRewards} ready`}
                action={
                  <RowAction href="/globalanbuhq" icon={Swords}>
                    Open
                  </RowAction>
                }
              />
            )}
            {showGuardHall && (
              <StatusRow
                label="Guard Hall"
                title="Daily village defense"
                detail={`${dailyDuty.ryo.toLocaleString()} ryo, ${dailyDuty.prestige} prestige${userData.villageId ? `, ${dailyDuty.villageTokens} village tokens` : ""}`}
                action={
                  <RowAction href="/towerDefense" icon={ShieldCheck}>
                    Defend
                  </RowAction>
                }
              />
            )}
            {showScoutPost && (
              <StatusRow
                label="Scout Post"
                title="Daily scouting report"
                detail={`Scout ${CS_DAILY_SECONDS / 60} minutes: ${dailyDuty.ryo.toLocaleString()} ryo, ${dailyDuty.prestige} prestige${userData.villageId ? `, ${dailyDuty.villageTokens} village tokens` : ""}`}
                action={
                  <RowAction href="/chakraStorm" icon={Compass}>
                    Scout
                  </RowAction>
                }
              />
            )}
            {storyContinuation &&
              (!tdDailyDutyDone(userData.silentBladeDutyAt, now) ||
                !sbElusiveTaken(userData.silentBladeElusiveAt, now)) && (
                <StatusRow
                  label="Optional"
                  title="Shadow Den"
                  detail="Daily infiltration and weekly elusive targets"
                  action={
                    <RowAction href="/silentBlade" icon={EyeOff}>
                      View contracts
                    </RowAction>
                  }
                />
              )}
            {!storyContinuation &&
              !tdDailyDutyDone(userData.silentBladeDutyAt, now) && (
                <StatusRow
                  label="Shadow Den"
                  title="Daily infiltration contract"
                  detail={`${dailyDuty.ryo.toLocaleString()} ryo, ${dailyDuty.prestige} prestige${userData.villageId ? `, ${dailyDuty.villageTokens} village tokens` : ""}`}
                  action={
                    <RowAction href="/silentBlade" icon={EyeOff}>
                      Infiltrate
                    </RowAction>
                  }
                />
              )}
            {!storyContinuation &&
              !sbElusiveTaken(userData.silentBladeElusiveAt, now) && (
                <StatusRow
                  label="Shadow Den"
                  title="Elusive target this week"
                  detail={`One attempt: ${elusiveBounty.ryo.toLocaleString()} ryo, ${elusiveBounty.prestige} prestige${userData.villageId ? `, ${elusiveBounty.villageTokens} village tokens` : ""}`}
                  action={
                    <RowAction href="/silentBlade" icon={Target}>
                      Hunt
                    </RowAction>
                  }
                />
              )}
            {training ? (
              <StatusRow
                label="Training"
                title={training.title}
                detail={
                  training.endsAt ? (
                    <Countdown
                      targetDate={training.endsAt}
                      timeDiff={timeDiff}
                      onEndShow="Ready"
                    />
                  ) : null
                }
                meter={
                  training.startedAt && training.endsAt ? (
                    <ElapsedMeter
                      startedAt={training.startedAt}
                      endsAt={training.endsAt}
                      timeDiff={timeDiff}
                      onFinish={() => void sidebarTimers.refetch()}
                    />
                  ) : null
                }
                note={jutsuQueueNote}
                action={
                  <RowAction
                    restriction={isLoadingSector ? null : trainingAction.reason}
                    restrictionLabel={trainingRestrictionLabel}
                    href={trainingAction.href}
                    icon={trainingAction.href === "/travel" ? MapPin : Eye}
                    disabled={isLoadingSector || trainingAction.disabled}
                  >
                    {isLoadingSector ? "Checking location..." : trainingAction.action}
                  </RowAction>
                }
              />
            ) : (
              <StatusRow
                label="Training"
                title="Training grounds"
                detail={
                  !hasEnergyQueue && !isMilestoneProgression
                    ? "Queue energy training and it keeps running while you are away."
                    : null
                }
                action={
                  <RowAction
                    restriction={isLoadingSector ? null : trainingAction.reason}
                    restrictionLabel={trainingRestrictionLabel}
                    href={trainingAction.href}
                    icon={trainingAction.href === "/travel" ? MapPin : Dumbbell}
                    disabled={
                      isLoadingSector ||
                      sidebarTimers.isLoading ||
                      trainingAction.disabled
                    }
                  >
                    {isLoadingSector || sidebarTimers.isLoading
                      ? "Checking training..."
                      : trainingAction.action}
                  </RowAction>
                }
              />
            )}
            {masteryTraining.map((session) => (
              <StatusRow
                key={session.kind}
                label={session.label}
                title={session.title}
                detail={
                  session.endsAt ? (
                    <Countdown
                      targetDate={session.endsAt}
                      timeDiff={timeDiff}
                      onEndShow="Ready"
                    />
                  ) : null
                }
                meter={
                  session.startedAt && session.endsAt ? (
                    <ElapsedMeter
                      startedAt={session.startedAt}
                      endsAt={session.endsAt}
                      timeDiff={timeDiff}
                    />
                  ) : null
                }
                action={
                  <RowAction href="/traininggrounds" icon={Eye}>
                    View
                  </RowAction>
                }
              />
            ))}
            <StatusRow
              label={occupationLine.label}
              title={occupationLine.title}
              detail={
                occupationLine.craftTimer && craftTimer ? (
                  <Countdown
                    targetDate={craftTimer.endsAt}
                    timeDiff={timeDiff}
                    onEndShow="Ready"
                  />
                ) : userData.occupation === "CRAFTING" ? null : hunting.error &&
                  userData.occupation === "HUNTER" ? (
                  "Unable to load your hunting contract. Open the board to retry."
                ) : (
                  occupationLine.detail
                )
              }
              progress={occupationLine.craftTimer ? null : occupationLine.progress}
              meter={
                occupationLine.craftTimer && craftTimer ? (
                  <ElapsedMeter
                    startedAt={craftTimer.startedAt}
                    endsAt={craftTimer.endsAt}
                    timeDiff={timeDiff}
                    onFinish={() => void sidebarTimers.refetch()}
                  />
                ) : null
              }
              action={
                <RowAction
                  restriction={
                    userData.occupation === "CRAFTING" ? occupationLine.detail : null
                  }
                  href={occupationLine.travelHref ?? "/occupation"}
                  onNavigate={() => {
                    if (occupationLine.travelHref)
                      setConfirmedTravelHref(occupationLine.travelHref);
                  }}
                  icon={rowActionIcons[occupationLine.action]}
                >
                  {occupationLine.action}
                </RowAction>
              }
            />
            {visibleCraftTimers.map((timer) => (
              <StatusRow
                key={`${timer.kind}-${timer.title}`}
                label={timer.label}
                title={timer.title}
                detail={
                  <Countdown
                    targetDate={timer.endsAt}
                    timeDiff={timeDiff}
                    onEndShow="Ready"
                  />
                }
                meter={
                  <ElapsedMeter
                    startedAt={timer.startedAt}
                    endsAt={timer.endsAt}
                    timeDiff={timeDiff}
                    onFinish={() => void sidebarTimers.refetch()}
                  />
                }
                action={
                  <RowAction href={timer.href} icon={Eye}>
                    View
                  </RowAction>
                }
              />
            ))}
            {sidebarTimers.isError && (
              <div className="border-t py-3">
                <QueryError
                  layout="panel"
                  retryLabel="Retry"
                  message="Training and crafting timers could not be loaded."
                  onRetry={() => void sidebarTimers.refetch()}
                />
              </div>
            )}
            <div className="border-t py-3">
              <div className="flex items-center gap-3">
                <div className="flex h-10 min-w-12 shrink-0 flex-col items-center justify-center rounded-md border border-amber-600/50 bg-gradient-to-b from-amber-100 to-amber-200/60 px-2 shadow-sm dark:from-amber-950 dark:to-amber-900/50">
                  <span className="font-semibold text-[8px] text-amber-900 uppercase leading-none tracking-wide dark:text-amber-200">
                    Level
                  </span>
                  <span className="mt-0.5 font-bold font-mono text-amber-950 text-base leading-none dark:text-amber-100">
                    {userData.level}
                  </span>
                </div>
                <div className="min-w-0 flex-1">
                  <div className="mb-1.5 flex items-baseline justify-between gap-2 text-xs">
                    <span className="font-semibold text-amber-900 uppercase tracking-wide dark:text-amber-200">
                      {isMilestoneProgression ? "Milestones" : "XP"}
                    </span>
                    {levelStatus.reason ? (
                      <RestrictionBadge
                        message={levelStatus.reason}
                        label={levelStatus.label}
                        compact
                      />
                    ) : (
                      <span className="text-muted-foreground">{levelStatus.label}</span>
                    )}
                  </div>
                  <div className="relative">
                    <Progress
                      value={levelProgress}
                      aria-label={
                        isMilestoneProgression
                          ? "Elite Jonin milestone progression"
                          : `Experience toward leveling up from level ${userData.level}`
                      }
                      aria-valuenow={levelProgress}
                      aria-valuemin={0}
                      aria-valuemax={100}
                      className="h-3 rounded-sm border border-amber-900/30 bg-amber-950/10 shadow-inner dark:border-amber-300/25 dark:bg-black/30"
                      indicatorClassName="bg-gradient-to-r from-amber-700 via-amber-500 to-amber-300 shadow-[inset_0_1px_0_rgba(255,255,255,0.4)]"
                    />
                    <div
                      aria-hidden="true"
                      className="pointer-events-none absolute inset-0 rounded-sm bg-[repeating-linear-gradient(to_right,transparent_0,transparent_calc(12.5%-1px),rgba(120,53,15,0.25)_calc(12.5%-1px),rgba(120,53,15,0.25)_12.5%)]"
                    />
                  </div>
                </div>
              </div>
              <LevelUpBtn id="tutorial-level-up-dashboard" />
              {isMilestoneProgression && (
                <Link href="/academy" className="mt-2 inline-block text-sm underline">
                  View milestones at the academy
                </Link>
              )}
            </div>
            {/* Loading and the empty result share one slot so the rows above stay put. */}
            {claimsLoading ? (
              <p className="border-t py-3 text-muted-foreground text-sm">
                Checking the streak, the bank, and raids...
              </p>
            ) : (
              !claimsFailed &&
              !hasCollectible && (
                <p className="border-t py-3 text-muted-foreground text-sm">
                  Nothing to collect from the streak, the bank, or raids.
                </p>
              )
            )}
          </div>
        </>
      ),
    },

    catalogue: {
      heading: (
        <SectionHeader
          eyebrow="Opportunities"
          title={storyContinuation ? "Optional activities" : "Available content"}
          id="catalogue-heading"
        />
      ),
      action:
        catalogue.length > previewContent.length ? (
          <Button
            variant="ghost"
            size="sm"
            className="hover:text-foreground"
            onClick={() => setShowAllContent(true)}
          >
            View all content <ArrowRight className="ml-1 h-4 w-4" />
          </Button>
        ) : showAllContent && catalogue.length > 0 ? (
          <Button
            variant="ghost"
            size="sm"
            className="hover:text-foreground"
            onClick={() => setShowAllContent(false)}
          >
            Show highlights
          </Button>
        ) : null,
      content: (
        <>
          {dashboard.isLoading && catalogue.length === 0 ? (
            <div
              className={cn(
                "grid gap-3",
                !storyContinuation && "sm:grid-cols-2 xl:grid-cols-4",
              )}
              role="status"
              aria-label="Loading available content"
            >
              {[0, 1, 2, 3].map((index) => (
                <ContentCardSkeleton key={index} isCompact={!!storyContinuation} />
              ))}
            </div>
          ) : (
            <div
              className={cn(
                "grid gap-3",
                !storyContinuation && "sm:grid-cols-2 xl:grid-cols-4",
              )}
            >
              {previewContent.map((entry) => (
                <ContentCard
                  key={`${entry.category}-${entry.id}`}
                  entry={entry}
                  isCompact={!!storyContinuation}
                  isBanned={userData.isBanned}
                />
              ))}
              {previewContent.length === 0 && (
                <div className="col-span-full rounded-md border border-dashed p-5 text-muted-foreground text-sm">
                  No discoverable content is published for your character right now.
                </div>
              )}
            </div>
          )}
          {dashboard.isError && (
            <QueryError
              layout="panel"
              retryLabel="Retry"
              message="Quest discovery could not be loaded. This is not the same as having no available content."
              onRetry={() => void dashboard.refetch()}
            />
          )}
        </>
      ),
    },

    progress: {
      action: null,
      heading: (
        <SectionHeader
          eyebrow="Your logbook"
          title="Active quests"
          id="progress-heading"
        />
      ),
      content: (
        <>
          <PendingRewardChoices className="mx-0 mt-0 mb-3" />
          <div className="overflow-hidden rounded-md border bg-card">
            {hasActiveQuests ? (
              <LogbookActive />
            ) : dashboard.isLoading ? (
              <Loader explanation="Finding your next activity..." />
            ) : storyContinuation ? (
              <div className="text-muted-foreground p-4 text-sm">
                Your logbook is clear. Continue the story at the Academy.
              </div>
            ) : followUpTitle ? (
              <div className="px-4">
                <StatusRow
                  label="Story"
                  title={followUpTitle}
                  detail="Finish this chapter at the Academy."
                  action={
                    <RowAction href="/academy" icon={BookOpen}>
                      Open Academy
                    </RowAction>
                  }
                />
              </div>
            ) : recommended ? (
              <div className="flex flex-col gap-3 p-4 sm:flex-row sm:items-center sm:justify-between">
                <div>
                  <p className="font-semibold">Your logbook is clear.</p>
                  <p className="text-muted-foreground text-sm">
                    A good next step is {recommended.name} in {recommended.location}.
                  </p>
                </div>
                <RowAction
                  href={dashboardContentHref(recommended)}
                  icon={recommended.availability === "travel" ? MapPin : ArrowRight}
                  restriction={recommended.availabilityReason}
                  restrictionLabel={
                    recommended.availability === "travel" && !userData.isBanned
                      ? "Must be awake"
                      : "Cannot start quests"
                  }
                >
                  {recommended.availability === "travel"
                    ? "Travel"
                    : "View next activity"}
                </RowAction>
              </div>
            ) : (
              <div className="p-4 text-muted-foreground text-sm">
                No active activity or eligible recommendation is available right now.
              </div>
            )}
          </div>
          {activeRaids.length > 0 && (
            <div className="mt-3 grid gap-3 md:grid-cols-2">
              {activeRaids.map((raid) => (
                <Card key={raid.id}>
                  <CardHeader className="pb-2">
                    <CardTitle className="flex items-center gap-2 text-base">
                      <ShieldCheck className="h-4 w-4 text-red-400" />
                      {raid.name}
                    </CardTitle>
                  </CardHeader>
                  <CardContent className="space-y-2 text-sm">
                    <p>{raid.damageDealt.toLocaleString()} damage dealt</p>
                    <p className="text-muted-foreground">
                      {raid.raidEndsAt
                        ? `Ends ${raid.raidEndsAt.toLocaleString()}`
                        : "No published deadline"}
                    </p>
                    <RowAction
                      href={raid.action.href}
                      icon={Swords}
                      restriction={raid.action.reason}
                    >
                      {raid.action.action}
                    </RowAction>
                  </CardContent>
                </Card>
              ))}
            </div>
          )}
        </>
      ),
    },
  };
  return (
    <div className="space-y-8 p-3 sm:p-4">
      {storyContinuation && (
        <section aria-labelledby="story-continuation-heading" data-spotlight-panel="">
          <SectionHeader
            eyebrow="Continue the story"
            title={`Chapter ${storyContinuation.chapter.chapter} · ${storyContinuation.chapter.title}`}
            id="story-continuation-heading"
          />
          <div className="bg-card mt-3 rounded-md border px-4">
            <StatusRow
              label="Academy"
              title={
                storyContinuation.chapter.chapter === 8
                  ? "A letter from Lemu"
                  : "Your next chapter is ready"
              }
              detail="Pick up the next chapter at the Academy. Daily activities and events below are optional."
              action={
                <RowAction href="/academy" icon={BookOpen} variant="default">
                  Continue story
                </RowAction>
              }
            />
          </div>
        </section>
      )}
      {sectionOrder.map((id, index) => (
        <DashboardSection
          key={id}
          id={id}
          heading={sections[id].heading}
          action={sections[id].action}
          settings={
            index === 0 ? (
              <>
                <Button
                  variant={isEditingLayout ? "default" : "ghost"}
                  size={isEditingLayout ? "sm" : "icon"}
                  aria-pressed={isEditingLayout}
                  aria-label={isEditingLayout ? undefined : "Reorder sections"}
                  onClick={() => setIsEditingLayout(!isEditingLayout)}
                >
                  {isEditingLayout ? "Done" : <ArrowUpDown className="h-4 w-4" />}
                </Button>
                {settings}
              </>
            ) : null
          }
          isEditingLayout={isEditingLayout}
          onMove={(direction) => moveSection(id, direction)}
          canMoveUp={index > 0}
          canMoveDown={index < sectionOrder.length - 1}
        >
          {sections[id].content}
        </DashboardSection>
      ))}
    </div>
  );
}

function DashboardSection({
  id,
  children,
  heading,
  action,
  settings,
  isEditingLayout,
  onMove,
  canMoveUp,
  canMoveDown,
}: {
  id: DashboardSectionId;
  children: React.ReactNode;
  heading: React.ReactNode;
  action: React.ReactNode;
  settings?: React.ReactNode;
  /** Reorder arrows show only while the player is rearranging the layout. */
  isEditingLayout: boolean;
  onMove: (direction: -1 | 1) => void;
  canMoveUp: boolean;
  canMoveDown: boolean;
}) {
  const [collapsed, setCollapsed] = useState(false);
  const labels = {
    now: "Right now",
    catalogue: "Available content",
    progress: "Your logbook",
  };
  return (
    <section aria-labelledby={`${id}-heading`}>
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <div className="min-w-0">{heading}</div>
        <div className="ml-auto flex shrink-0 items-center gap-1">
          {action}
          {isEditingLayout && (
            <>
              <Button
                variant="ghost"
                size="icon"
                disabled={!canMoveUp}
                onClick={() => onMove(-1)}
                aria-label={`Move ${labels[id]} up`}
              >
                <ArrowUp className="h-4 w-4" />
              </Button>
              <Button
                variant="ghost"
                size="icon"
                disabled={!canMoveDown}
                onClick={() => onMove(1)}
                aria-label={`Move ${labels[id]} down`}
              >
                <ArrowDown className="h-4 w-4" />
              </Button>
            </>
          )}
          <Button
            variant="ghost"
            size="icon"
            aria-expanded={!collapsed}
            aria-controls={`${id}-content`}
            aria-label={`${collapsed ? "Expand" : "Collapse"} ${labels[id]}`}
            onClick={() => setCollapsed(!collapsed)}
          >
            <ChevronDown
              className={cn("h-4 w-4 transition-transform", collapsed && "-rotate-90")}
            />
          </Button>
          {settings}
        </div>
      </div>
      <div id={`${id}-content`} hidden={collapsed}>
        {children}
      </div>
    </section>
  );
}

function SectionHeader({
  eyebrow,
  title,
  id,
}: {
  eyebrow: string;
  title: string;
  id: string;
}) {
  return (
    <div>
      <p className="font-mono text-primary text-xs uppercase tracking-[0.18em] dark:text-muted-foreground">
        {eyebrow}
      </p>
      <h2 id={id} className="font-bold text-2xl">
        {title}
      </h2>
    </div>
  );
}

const rowActionIcons: Record<OccupationAction, LucideIcon> = {
  "Start a job": Briefcase,
  "Open Jobs": Briefcase,
  "Return to site": MapPin,
  "Open quest": BookOpen,
  View: Eye,
  "Start crafting": Hammer,
  Open: ArrowRight,
  "View contract": ArrowRight,
};

function RowAction({
  href,
  onNavigate,
  icon: Icon,
  children,
  variant = "outline",
  disabled,
  onClick,
  restriction,
  restrictionLabel,
}: {
  restriction?: string | null;
  restrictionLabel?: string;
  href?: string;
  onNavigate?: () => void;
  icon: React.ComponentType<{ className?: string }>;
  children: React.ReactNode;
  variant?: "default" | "outline";
  disabled?: boolean;
  onClick?: () => void;
}) {
  if (restriction)
    return <RestrictionBadge message={restriction} label={restrictionLabel} />;
  const className = "w-full gap-1.5";
  const content = (
    <>
      <Icon className="h-4 w-4 shrink-0" />
      {children}
    </>
  );
  if (href && !disabled) {
    return (
      <Button asChild size="sm" variant={variant} className={className}>
        <Link href={href} onNavigate={onNavigate}>
          {content}
        </Link>
      </Button>
    );
  }
  return (
    <Button
      size="sm"
      variant={variant}
      className={className}
      disabled={disabled}
      onClick={onClick}
    >
      {content}
    </Button>
  );
}

/** A focusable, non-interactive action replacement keeps the full reason accessible. */
function RestrictionBadge({
  message,
  label,
  compact = false,
}: {
  message: string;
  label?: string;
  compact?: boolean;
}) {
  return (
    <TooltipProvider>
      <Tooltip>
        <TooltipTrigger asChild>
          <Badge
            variant="outline"
            aria-label={message}
            tabIndex={0}
            className={cn(
              "min-w-0 gap-1.5 border-amber-500/40 bg-amber-500/10 text-amber-800 dark:text-amber-200",
              compact ? "text-[10px]" : "h-8 w-full justify-center px-2 text-xs",
            )}
          >
            <LockKeyhole className="h-3.5 w-3.5 shrink-0" />
            <span className="truncate">
              {label ?? compactRestrictionLabel(message)}
            </span>
          </Badge>
        </TooltipTrigger>
        <TooltipContent className="max-w-xs">{message}</TooltipContent>
      </Tooltip>
    </TooltipProvider>
  );
}

const compactRestrictionLabel = (message: string) => {
  if (message.startsWith("Training more than")) return "Daily training limit";
  if (message.startsWith("All stats are at")) return "Stats at rank cap";
  if (message === "Cannot craft items on Wake Island") return "Leave Wake Island";
  if (message === actionStatusMessage("ASLEEP")) return "Asleep";
  if (message === actionStatusMessage("HOSPITALIZED")) return "In hospital";
  if (message === actionStatusMessage("TRAVEL")) return "Traveling";
  if (message === actionStatusMessage("BATTLE")) return "In battle";
  if (message === actionStatusMessage("QUEUED")) return "Queued for battle";
  if (message === "Cannot access bank while in combat") return "Combat in progress";
  return message;
};

function StatusRow({
  id,
  label,
  title,
  detail,
  progress,
  meter,
  note,
  action,
}: {
  /** Lets a tutorial step point at this row. */
  id?: string;
  label: string;
  title: string;
  detail?: React.ReactNode;
  progress?: number | null;
  meter?: React.ReactNode;
  note?: React.ReactNode;
  action?: React.ReactNode;
}) {
  return (
    <div
      id={id}
      className="grid gap-2 border-t py-3 first:border-t-0 sm:grid-cols-[7.5rem_minmax(0,1fr)_10rem] sm:items-center sm:gap-3"
    >
      <div className="text-muted-foreground text-sm">{label}</div>
      <div className="min-w-0">
        <p className="font-semibold">{title}</p>
        {detail ? <div className="text-muted-foreground text-sm">{detail}</div> : null}
        {typeof progress === "number" ? (
          <Progress value={progress} className="mt-1.5 h-1.5" />
        ) : null}
        {meter}
        {note ? <div className="mt-1 text-muted-foreground text-xs">{note}</div> : null}
      </div>
      {action ? (
        <div className="flex w-full flex-col gap-2 [&>*]:w-full">{action}</div>
      ) : null}
    </div>
  );
}

function ElapsedMeter({
  startedAt,
  endsAt,
  timeDiff,
  onFinish,
}: {
  startedAt: Date;
  endsAt: Date;
  timeDiff: number;
  onFinish?: () => void;
}) {
  const [now, setNow] = useState(() => Date.now());
  const hasFinishedRef = useRef(false);
  const onFinishRef = useRef(onFinish);
  useEffect(() => {
    onFinishRef.current = onFinish;
  });

  const adjustedStart = startedAt.getTime() + timeDiff;
  const adjustedEnd = endsAt.getTime() + timeDiff;
  const duration = Math.max(adjustedEnd - adjustedStart, 1);
  const progress = calculatePercent(now - adjustedStart, duration);

  useEffect(() => {
    hasFinishedRef.current = false;
    setNow(Date.now());
    const interval = window.setInterval(() => setNow(Date.now()), 1_000);
    return () => window.clearInterval(interval);
  }, [adjustedStart, adjustedEnd]);

  useEffect(() => {
    if (progress < 100 || hasFinishedRef.current) return;
    hasFinishedRef.current = true;
    onFinishRef.current?.();
  }, [progress]);

  return <Progress value={progress} className="mt-1.5 h-1.5" />;
}

/**
 * Present board or travel actions with ban precedence in the restriction label. Phones get a
 * compact row (square thumbnail, title, action) so the catalogue does not push the logbook far
 * down; wider screens show a 4:3 image above the text. The action is pinned to the card bottom,
 * so actions line up across a row of cards.
 */
function ContentCard({
  entry,
  isBanned,
  isCompact = false,
}: {
  entry: DashboardCatalogueEntry;
  isCompact?: boolean;
  isBanned: boolean;
}) {
  const destination = dashboardContentHref(entry);
  const actionLabel = dashboardContentActionLabel(entry);
  const badgeLabel = dashboardContentBadgeLabel(entry);
  return (
    <Card
      className={cn("group flex flex-row overflow-hidden", !isCompact && "sm:flex-col")}
    >
      <div
        className={cn(
          "bg-muted relative m-3 mr-0 aspect-square w-24 shrink-0 self-start overflow-hidden rounded-md",
          !isCompact && "sm:m-0 sm:aspect-[4/3] sm:w-full sm:rounded-none",
        )}
      >
        {entry.image ? (
          <Image
            src={entry.image}
            alt=""
            width={640}
            height={480}
            className="absolute inset-0 h-full w-full object-cover object-center"
          />
        ) : (
          <div className="flex h-full items-center justify-center">
            <BookOpen className="h-6 w-6 text-muted-foreground sm:h-10 sm:w-10" />
          </div>
        )}
      </div>
      <div className="flex min-w-0 flex-1 flex-col">
        <CardHeader className={cn("p-3 pb-1", !isCompact && "sm:p-6 sm:pb-2")}>
          <div className="flex h-6 items-center gap-2 overflow-hidden">
            {badgeLabel && (
              <Badge variant="outline" className="shrink-0">
                {badgeLabel}
              </Badge>
            )}
            {entry.availability !== "travel" && (
              <Badge
                variant="outline"
                className={cn(
                  "shrink-0",
                  entry.availability === "available" &&
                    "border-green-700 text-green-700 dark:border-green-400 dark:text-green-400",
                )}
              >
                {entry.availability === "available" ? "Available here" : "View only"}
              </Badge>
            )}
          </div>
          <CardTitle className="text-base">{entry.name}</CardTitle>
        </CardHeader>
        <CardContent
          className={cn(
            "flex flex-1 flex-col gap-2 p-3 pt-0 text-sm",
            !isCompact && "sm:p-6 sm:pt-0",
          )}
        >
          <p
            className={cn(
              "text-muted-foreground hidden",
              !isCompact && "sm:line-clamp-3",
            )}
          >
            {stripHtmlPreview(entry.description) ||
              "No description has been published."}
          </p>
          <p className="flex items-center gap-1 text-xs">
            <MapPin className="h-3.5 w-3.5" /> {entry.location}
          </p>
          {entry.endsAt && (
            <p className="text-muted-foreground text-xs">
              Available until {new Date(entry.endsAt).toLocaleString()}
            </p>
          )}
          <div className="mt-auto pt-1">
            <RowAction
              href={destination}
              icon={entry.availability === "travel" ? MapPin : ArrowRight}
              restriction={entry.availabilityReason}
              restrictionLabel={
                entry.availability === "travel" && !isBanned
                  ? "Must be awake"
                  : "Cannot start quests"
              }
            >
              {actionLabel}
            </RowAction>
          </div>
        </CardContent>
      </div>
    </Card>
  );
}

/** Placeholder with the card's layout at each breakpoint, so loading does not shift the page. */
function ContentCardSkeleton({ isCompact = false }: { isCompact?: boolean }) {
  return (
    <Card
      className={cn("flex flex-row overflow-hidden", !isCompact && "sm:flex-col")}
      aria-hidden="true"
    >
      <Skeleton
        className={cn(
          "m-3 mr-0 aspect-square w-24 shrink-0 self-start rounded-md",
          !isCompact && "sm:m-0 sm:aspect-[4/3] sm:w-full sm:rounded-none",
        )}
      />
      <div
        className={cn("flex min-w-0 flex-1 flex-col gap-2 p-3", !isCompact && "sm:p-6")}
      >
        <Skeleton className="h-6 w-24" />
        <Skeleton className="h-5 w-3/4" />
        <div className={cn("hidden space-y-1.5", !isCompact && "sm:block")}>
          <Skeleton className="h-4 w-full" />
          <Skeleton className="h-4 w-full" />
          <Skeleton className="h-4 w-2/3" />
        </div>
        <Skeleton className="h-4 w-28" />
        <Skeleton className="mt-auto h-8 w-full" />
      </div>
    </Card>
  );
}

/** A saved order applies only when it is a permutation of the published sections. */
function readStoredSectionOrder(): DashboardSectionId[] | null {
  let stored: unknown;
  try {
    stored = JSON.parse(safeLocalStorageGetItem("profileDashboardOrder") ?? "null");
  } catch {
    // A malformed saved preference falls back to the published layout.
    return null;
  }
  return Array.isArray(stored) &&
    stored.length === dashboardSections.length &&
    new Set(stored).size === dashboardSections.length &&
    stored.every((id) => dashboardSections.includes(id))
    ? (stored as DashboardSectionId[])
    : null;
}
