"use client";

import { useSetAtom } from "jotai";
import {
  Check,
  CircleHelp,
  CircleX,
  Gift,
  Hourglass,
  Loader2,
  MapPin,
  RotateCcw,
  Sprout,
} from "lucide-react";
import type React from "react";
import { createContext, useContext, useState } from "react";
import { Button } from "@/components/ui/button";
import {
  CHAKRA_STORM_STAGE_NAMES,
  KESSEN_NPC_NAMES,
  SILENT_BLADE_REGION_NAMES,
} from "@/drizzle/constants";
import type { Quest } from "@/drizzle/schema";
import { useRetryQuestBattle } from "@/hooks/quest";
import Countdown from "@/layout/Countdown";
import Image from "@/layout/Image";
import Link from "@/layout/Link";
import Modal from "@/layout/Modal";
import { PvpWinLocations } from "@/layout/PvpWinLocations";
import { QuestChallengeAction } from "@/layout/QuestChallengeAction";
import StatusBar from "@/layout/StatusBar";
import { canAttemptAwakeAction } from "@/libs/actionReadiness";
import { curriculum, lessonRecaps } from "@/libs/combat/curriculum";
import { confirmedTravelHrefAtom } from "@/libs/confirmedTravel";
import { masteryRewardLabels } from "@/libs/masteryRewards";
import { hasLiveMinigameProtection } from "@/libs/minigame";
import {
  canRetryQuestBattle,
  fieldDestination,
  fieldJourneySector,
  getObjectiveActionGuide,
  getObjectiveImage,
  getRewardArray,
  getRewardClaimLabel,
  isObjectiveComplete,
} from "@/libs/objectives";
import {
  encounterJourney,
  getVillageEncounter,
  isPostedLesson,
} from "@/libs/quest/encounter";
import { selectMissionAtom } from "@/libs/quest/missionEncounter";
import { getIsolatedPyramid, isBetweenPyramidBattles } from "@/libs/questRun";
import { buildRewardChoiceCards, formatRewardChoicePreview } from "@/libs/rewardChoice";
import { collapseRewards } from "@/libs/rewards";
import { isValidSectorId } from "@/libs/sector-map/sector-ids";
import { cn } from "@/libs/shadui";
import { isTutorialActive } from "@/libs/tutorialStatus";
import { isTutorialTeachingTravel } from "@/libs/tutorialSteps";
import { useActiveLayout } from "@/utils/LayoutContext";
import { parseHtml } from "@/utils/parse";
import { getContentRole } from "@/utils/permissions";
import { getCollectDeadline, hasEndDatePassed } from "@/utils/time";
import { useRequiredUserDataSelector } from "@/utils/UserContext";
import { isParallelRecord } from "@/validators/encounter";
import type { AllObjectivesType, QuestTrackerType } from "@/validators/objectives";
import { getObjectiveSchema } from "@/validators/objectives";
import type { QuestRewardType } from "@/validators/rewardPackages";
import { rewardPayloads } from "@/validators/rewardPackages";
import { hasReward } from "@/validators/rewards";
import { getTravelHref, sectorMapCoordinateSchema } from "@/validators/travel";

/**
 * Release a covering quest dialog or mobile dock when following an objective link.
 */
export const ObjectiveTravelContext = createContext<(() => void) | undefined>(
  undefined,
);

interface ObjectiveProps {
  titlePrefix?: string | number;
  objective: AllObjectivesType;
  placementSector?: number;
  tracker: QuestTrackerType;
  /** Type of the quest the objective belongs to, which decides where PvP wins count. */
  questType?: Quest["questType"];
  acceptsQuickPvp?: boolean;
  checkRewards: () => void;
  tier?: number;
  grayedOut?: boolean;
  /** The parent shows a single claim for the quest and its remaining objectives. */
  claimWithQuest?: boolean;
  hideIfNoRewards?: boolean | null;
  /** The narrow dock: a finished objective with nothing to claim takes one line. */
  compact?: boolean;
}
export const Objective: React.FC<ObjectiveProps> = (props) => {
  const { objective, tier, tracker, titlePrefix, checkRewards } = props;
  const fieldPickup = objective.task === "collect_item" && !!tracker.fieldWork;
  const [modalOpen, setModalOpen] = useState(false);
  const leaveDialog = useContext(ObjectiveTravelContext);
  const focus = useSetAtom(selectMissionAtom);
  const world = useActiveLayout() === "sector";
  const onTravel = () => {
    if (fieldWalk) focus(tracker.id, onFoot ? "fieldWalk" : null, objective.id);
    else if (userData?.liveStop) focus(props.tracker.id, onFoot ? "resume" : null);
    leaveDialog?.();
  };
  const setConfirmedTravelHref = useSetAtom(confirmedTravelHrefAtom);
  const { data: userData, timeDiff } = useRequiredUserDataSelector((u) => ({
    currentSector: !isTutorialActive(u) ? u.sector : undefined,
    role: getContentRole(u),
    atFight:
      objective.task === "defeat_opponents" &&
      u.sector === objective.sector &&
      u.longitude === objective.longitude &&
      u.latitude === objective.latitude &&
      u.status === "AWAKE",
    searchSector:
      objective.task === "move_to_location" &&
      objective.hideLocation &&
      u.status === "AWAKE" &&
      !isTutorialActive(u)
        ? u.sector
        : undefined,
    isOutlaw: u.isOutlaw,
    status: u.status,
    minigameRunId: u.minigameRunId,
    minigameProtectionUntil: u.minigameProtectionUntil,
    autoWakeUp: u.autoWakeUp,
    battleId: u.battleId,
    userQuests: u.userQuests,
    liveStop: u.userQuests?.some(
      (q) =>
        q.questId === props.tracker.id && q.quest && getVillageEncounter(q.quest, u),
    ),
    // Ordinary trips resume in the closing lessons. Field sites need the third-person
    // map, which is unavailable until the entire tutorial ends.
    blocksTrip: fieldPickup ? isTutorialActive(u) : isTutorialTeachingTravel(u),
    needsGathering: fieldPickup && u.occupation !== "GATHERING",
  }));
  const offersTravel = !userData?.blocksTrip && !userData?.needsGathering;
  const { image, title: defaultTitle } = getObjectiveImage(objective);
  const actionGuide =
    userData?.needsGathering && !userData.blocksTrip
      ? {
          href: "/occupation",
          label: "Open Jobs",
          hint: "Switch back to Gathering when your next job change is available.",
        }
      : getObjectiveActionGuide(objective, userData?.isOutlaw);

  // Parse objective - fall back to raw objective if validation fails (allows admin to see invalid data)
  const objectiveSchema = getObjectiveSchema(objective.task as string);
  const parseResult = objectiveSchema.safeParse(objective);
  const parsed: AllObjectivesType = parseResult.success ? parseResult.data : objective;

  // Derived status of the objective
  const { done, value, canCollect, status } = isObjectiveComplete(tracker, parsed);

  const lesson = parsed.task === "start_battle" ? parsed.combatLesson : undefined;
  // Event logs may have several goals of the same kind. Keep the resident’s
  // name for each one beside its progress on the card.
  const assignment = userData?.userQuests?.find((q) => q.questId === tracker.id)?.quest;
  const event = props.questType === "event" ? assignment : undefined;
  const topic =
    event?.content.postDialogue?.briefing && isParallelRecord(event)
      ? event.content.postDialogue.topics.find((t) => t.objectiveId === objective.id)
      : undefined;
  const title = lesson
    ? done
      ? "Lesson complete"
      : "Combat practice"
    : topic && "label" in topic
      ? topic.label
      : defaultTitle;
  // The quest update can open before the goal tracker settles. Keep puzzle solutions
  // hidden until the server confirms the win.
  const plan = lesson && curriculum[lesson];
  const lessonText =
    lesson &&
    plan &&
    (done
      ? lessonRecaps[lesson]
      : (plan.challenge ??
        (plan.choices ? plan.goal : (plan.practiceTip ?? plan.tip))));

  // Where this player finds the objective: the position rolled onto their tracker, else
  // the authored one, as the server resolves it.
  const resultOnly = parsed.task === "defeat_opponents" && parsed.battleResultOnly;
  // Entering the right sector reveals the rolled search tile. Never route to
  // authored placeholders, a moving resident, or a stale tile after departure.
  const localSearch =
    parsed.task === "move_to_location" &&
    parsed.hideLocation &&
    !parsed.overworldPlacementId &&
    !props.grayedOut &&
    !done &&
    status?.sector !== undefined &&
    status.sector === userData?.searchSector &&
    sectorMapCoordinateSchema.safeParse(status.longitude).success &&
    sectorMapCoordinateSchema.safeParse(status.latitude).success;
  const hiddenLocation =
    "hideLocation" in parsed && parsed.hideLocation && !localSearch;
  const fieldWalk =
    world &&
    userData?.currentSector !== undefined &&
    !!parsed.journey &&
    !done &&
    !hiddenLocation &&
    !props.grayedOut &&
    offersTravel;
  const approach = fieldWalk
    ? fieldDestination(parsed, tracker, userData?.currentSector)
    : undefined;
  // A live NPC takes precedence over its pickup. Its tile remains a walking target.
  const boundWalk = fieldWalk && !!parsed.overworldPlacementId;
  const located =
    approach ??
    ("sector" in parsed || boundWalk
      ? {
          sector: boundWalk
            ? (props.placementSector ?? fieldJourneySector(parsed, status))
            : (status?.sector ?? parsed.sector),
          longitude: status?.longitude ?? parsed.longitude,
          latitude: status?.latitude ?? parsed.latitude,
        }
      : null);
  const unknownSector = boundWalk && located?.sector === undefined;
  const journey =
    world && located && !done && userData?.liveStop && assignment
      ? encounterJourney(assignment, tracker)
      : undefined;
  const onFoot =
    (journey?.onFoot && journey.step.objectiveId === objective.id) ||
    (fieldWalk && located?.sector === userData?.currentSector);
  const travelHref =
    located && !onFoot
      ? getTravelHref(fieldWalk ? { sector: located.sector } : located)
      : "/travel";
  const goalTarget = status?.target ?? ("value" in parsed ? parsed.value : undefined);
  // Offer a retry only when the loss leaves the battle objective open.
  const canRetryHere = userData?.atFight && canRetryQuestBattle(status);
  const canRetryBattle =
    (objective.task === "start_battle" ||
      objective.task === "protect_ally" ||
      canRetryHere) &&
    !userData?.liveStop &&
    (canRetryQuestBattle(status) ||
      (!done && status?.sector !== undefined && isPostedLesson(assignment))) &&
    !props.grayedOut;

  const { retryBattle, isRetrying } = useRetryQuestBattle();

  // The encounter owns its countdown and confirms it at the post, never through checkRewards.
  const collectTimeMinutes =
    "collect_time_minutes" in parsed && typeof parsed.collect_time_minutes === "number"
      ? parsed.collect_time_minutes
      : 0;

  // Walking can cancel a timer without a profile refresh. Only the map can confirm
  // whether the player needs to restart work or collect the finished pickup.
  const deadline =
    !fieldPickup &&
    !userData?.liveStop &&
    status &&
    getCollectDeadline(status, collectTimeMinutes);
  const isTimeEventCountdown = deadline ? (
    <Countdown
      timeDiff={timeDiff}
      targetDate={deadline}
      onFinish={async () => {
        if (
          (userData?.status === "AWAKE" &&
            // The shared field timer runs even with this card folded away.
            !(
              parsed.task === "collect_item" &&
              parsed.collectProp &&
              !parsed.overworldPlacementId &&
              status?.collectDeadline
            ) &&
            !hasLiveMinigameProtection(userData, Date.now() - timeDiff)) ||
          (isBetweenPyramidBattles(userData) &&
            getIsolatedPyramid(userData)?.questId === tracker.id)
        )
          checkRewards();
      }}
    />
  ) : null;

  // A failed defense counts as done to advance its branch, but earns no reward.
  const defense = parsed.task === "protect_ally" ? parsed : undefined;
  const defenseDone = defense && done;
  const failedDefense = defenseDone && status?.recentlyDied;
  const hasObjectiveReward =
    done && !failedDefense && rewardPayloads(parsed).some(hasReward);
  const hasRewardWaiting = hasObjectiveReward && canCollect;
  const canClaim =
    hasRewardWaiting &&
    !props.claimWithQuest &&
    !props.grayedOut &&
    (canAttemptAwakeAction(userData) ||
      (isBetweenPyramidBattles(userData) &&
        getIsolatedPyramid(userData)?.questId === tracker.id));

  const isCompact = props.compact && done && !hasRewardWaiting && !canRetryBattle;
  const completionIndicator = failedDefense ? (
    <span className="inline-flex items-center gap-1 text-sm font-semibold text-red-700 dark:text-red-300">
      <CircleX className="size-4 shrink-0" aria-hidden="true" />
      Defense failed
    </span>
  ) : defense && !isCompact ? (
    <span className="inline-flex items-center gap-1 text-sm font-semibold text-green-800 dark:text-green-400">
      <Check className="size-5 shrink-0" aria-label="Done" />
      Defense successful
    </span>
  ) : (
    <Check
      className={cn("stroke-green-500", isCompact ? "h-5 w-5 shrink-0" : "h-10 w-10")}
      aria-label="Done"
    />
  );
  const indicatorIcons = (
    <div className={cn("flex items-center gap-1", !defense && "flex-col")}>
      {!parseResult.success && userData?.role !== "USER" && (
        <div className="rounded-md border-2 border-red-500 p-1 text-center font-bold text-red-500 text-xs">
          Invalid
          <br />
          Objective!
        </div>
      )}
      {done ? (
        <>
          {completionIndicator}
          {hasObjectiveReward && !canClaim && (
            <Gift className="h-7 w-7 fill-slate-500" aria-hidden="true" />
          )}
        </>
      ) : (
        <>
          <div
            role="img"
            aria-label="In progress"
            className="flex items-center gap-1 text-sm text-amber-700 dark:text-amber-400"
          >
            <Hourglass className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span className="whitespace-nowrap font-medium">In progress</span>
          </div>
          {isTimeEventCountdown && <Loader2 className="h-10 w-10 animate-spin" />}
        </>
      )}
    </div>
  );

  // Keep the dock’s one-line recap. A full card needs a claim or a lesson to review.
  if (
    props.hideIfNoRewards &&
    (!canCollect || (!isCompact && !hasRewardWaiting && !lessonText))
  )
    return null;

  if (isCompact) {
    // Recap the visited sector, which can differ from a revised encounter site.
    const clearedFight =
      (props.questType === "story" || props.questType === "event") &&
      !topic &&
      parsed.task === "defeat_opponents" &&
      parsed.completionOutcome === "Win" &&
      parsed.sectorType === "specific" &&
      parsed.locationType === "specific" &&
      !parsed.overworldPlacementId &&
      !resultOnly &&
      !hiddenLocation &&
      status?.sector !== undefined &&
      isValidSectorId(status.sector);
    return (
      <p
        className={cn(
          "flex items-center gap-2 pl-2 font-semibold",
          props.grayedOut && "opacity-30 grayscale",
        )}
      >
        {completionIndicator}
        <span className="min-w-0">
          {titlePrefix}
          {title}
          {clearedFight && ` · Sector ${status.sector}`}
        </span>
      </p>
    );
  }

  // Show the objective
  return (
    // Below @xs (240px) a quarter-width badge would squeeze the title and goal bar, so
    // the badge shrinks to an icon instead.
    <div
      className={cn(
        "@container flex flex-row",
        props.grayedOut && "opacity-30 grayscale",
      )}
    >
      <div className="flex w-10 shrink-0 items-start justify-center @xs:basis-1/4 @xs:items-center">
        <Image
          className="w-full max-w-30 self-start"
          alt={parsed.task}
          src={image}
          width={60}
          height={60}
        />
      </div>
      <div className="min-w-0 grow @xs:basis-3/4">
        <div className="flex flex-row items-center gap-2 pr-3">
          <p className="grow pl-2 font-bold">
            {titlePrefix}
            {fieldPickup ? "Collect on map" : title}
          </p>
          {!resultOnly && objective.description && (
            <>
              <button
                type="button"
                aria-label="Objective details"
                className="shrink-0 rounded-full hover:text-orange-500 focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring"
                onClick={() => setModalOpen(true)}
              >
                <CircleHelp className="h-5 w-5" aria-hidden="true" />
              </button>
              {modalOpen && (
                <Modal
                  title="Objective Details"
                  setIsOpen={() => setModalOpen(false)}
                  isOpen={modalOpen}
                >
                  <div data-reading-text>{parseHtml(objective.description)}</div>
                </Modal>
              )}
            </>
          )}
        </div>
        <hr className="my-0" />
        <div className="pl-2">
          {lessonText && (
            <p className="py-2 pr-3" data-reading-text>
              {lessonText}
            </p>
          )}
          {/* A defense has no numeric goal bar. Keep its conditions beside the result, above any claim. */}
          {defense && (
            <div className="pt-1 pr-3 text-sm">
              {done && indicatorIcons}
              <p>
                Keep every protected ally alive.{" "}
                {defense.opponentAIs?.length > 1
                  ? `Defeat ${defense.opponentAIs.length} waves`
                  : "Defeat all attackers"}
                {defense.victoryCondition === "Survive rounds" &&
                  ` or survive ${defense.survivalRounds} ${defense.survivalRounds === 1 ? "round" : "rounds"}`}
                .
              </p>
            </div>
          )}
          {goalTarget !== undefined && !defenseDone && (
            <div className="flex flex-row items-center gap-2 pr-3">
              <div className="grow">
                {goalTarget > 0 && (
                  <StatusBar
                    key={`${tracker.id}-${objective.id}-${value}-${goalTarget}`}
                    title="Goal"
                    tooltip="Status points"
                    color={getStatusColor(tier, done)}
                    showText={true}
                    current={Math.min(value, goalTarget)}
                    total={goalTarget}
                  />
                )}
              </div>
              {indicatorIcons}
            </div>
          )}
          {located && (
            <div className="flex flex-row items-center gap-2 pr-3">
              <div className="grow">
                {resultOnly && (
                  <div data-reading-text>{parseHtml(parsed.description)}</div>
                )}
                {!resultOnly && !hiddenLocation && (
                  <>
                    {!unknownSector && (
                      <div>
                        <b>Sector: </b>{" "}
                        {offersTravel && !canRetryHere ? (
                          <Link
                            className="text-orange-600 underline dark:text-orange-400"
                            href={travelHref}
                            onNavigate={onTravel}
                            aria-label={
                              onFoot
                                ? "Follow the route on foot"
                                : !fieldWalk &&
                                    located.longitude !== undefined &&
                                    located.latitude !== undefined
                                  ? `Auto travel to sector ${located.sector}, position ${located.longitude}, ${located.latitude}`
                                  : `Auto travel to sector ${located.sector}`
                            }
                          >
                            {located.sector}
                          </Link>
                        ) : (
                          located.sector
                        )}
                      </div>
                    )}
                    {!boundWalk && (
                      <div>
                        <b>Position:</b> [{located.longitude}, {located.latitude}]
                      </div>
                    )}
                    {!done && !props.grayedOut && offersTravel && !canRetryHere && (
                      <Button asChild size="sm" className="my-1">
                        <Link
                          href={travelHref}
                          onNavigate={() => {
                            if (!onFoot && !unknownSector)
                              setConfirmedTravelHref(travelHref);
                            onTravel();
                          }}
                        >
                          <MapPin className="mr-2 h-4 w-4" aria-hidden="true" />
                          {unknownSector
                            ? "Open travel map"
                            : onFoot
                              ? "Show walking route"
                              : fieldWalk
                                ? "Travel to sector"
                                : fieldPickup
                                  ? "Return to site"
                                  : "Take me there"}
                        </Link>
                      </Button>
                    )}
                  </>
                )}
                {!resultOnly && !topic && hiddenLocation && (
                  <div>
                    <b>Location:</b> hidden
                  </div>
                )}
                {!failedDefense && <Reward info={parsed} />}
                {isTimeEventCountdown && (
                  <div>
                    <b>Time left:</b> {isTimeEventCountdown}
                  </div>
                )}
              </div>
              {!fieldPickup && !defenseDone && <div>{indicatorIcons}</div>}
            </div>
          )}
          {props.claimWithQuest &&
            props.questType === "special" &&
            hasRewardWaiting && (
              <p className="text-sm">
                {getRewardArray(parsed, {
                  showRequirements: true,
                  countItemUnits: true,
                }).join(", ")}
              </p>
            )}
          {canClaim && (
            <div className="mt-2 pr-3">
              <Button
                id="tutorial-objective-claim"
                size="sm"
                // A claim names every reward, so a long one wraps in a narrow column.
                className="h-auto min-h-8 w-full py-1.5 text-left text-balance whitespace-normal"
                onClick={checkRewards}
              >
                <Gift className="mr-2 h-4 w-4 shrink-0" aria-hidden="true" />
                {getRewardClaimLabel(collapseRewards(rewardPayloads(parsed)))}
              </Button>
            </div>
          )}
          {props.questType === "pvp" &&
            parsed.task === "pvp_kills" &&
            !done &&
            !props.grayedOut && (
              <div className="@container mt-2 pr-3 text-sm">
                <PvpWinLocations
                  acceptsQuickPvp={props.acceptsQuickPvp}
                  active
                  onNavigate={onTravel}
                />
              </div>
            )}
          {/* Point to the page that progresses the objective, e.g. Home > Farm for seeds */}
          {actionGuide && !done && !props.grayedOut && (
            <div className="@container mt-2 pr-3">
              <div className="flex flex-col gap-2 @md:flex-row @md:items-center">
                {actionGuide.hint && <p className="grow text-sm">{actionGuide.hint}</p>}
                <Button asChild size="sm" className="shrink-0">
                  <Link href={actionGuide.href} onNavigate={leaveDialog}>
                    <Sprout className="mr-2 h-4 w-4" aria-hidden="true" />
                    {actionGuide.label}
                  </Link>
                </Button>
              </div>
            </div>
          )}
          {parsed.task === "win_tower_defense" && !done && !props.grayedOut && (
            <QuestChallengeAction
              questId={tracker.id}
              objective={{ ...parsed, ...located }}
              onNavigate={leaveDialog}
            >
              Hold your ground through {parsed.waves === 1 ? "wave" : "waves"}{" "}
              {parsed.startWave}
              {parsed.waves > 1 ? `–${parsed.startWave + parsed.waves - 1}` : ""}{" "}
              against enemies with {parsed.enemyHealth}% health and {parsed.enemyDamage}
              % damage.
            </QuestChallengeAction>
          )}
          {parsed.task === "win_chakra_storm" && !done && !props.grayedOut && (
            <QuestChallengeAction
              questId={tracker.id}
              objective={{ ...parsed, ...located }}
              onNavigate={leaveDialog}
            >
              Survive {parsed.surviveMinutes}{" "}
              {parsed.surviveMinutes === 1 ? "minute" : "minutes"} of the Chakra Storm
              in {CHAKRA_STORM_STAGE_NAMES[parsed.stage]}.
            </QuestChallengeAction>
          )}
          {parsed.task === "win_silent_blade" && !done && !props.grayedOut && (
            <QuestChallengeAction
              questId={tracker.id}
              objective={{ ...parsed, ...located }}
              onNavigate={leaveDialog}
            >
              Clear contract {parsed.contract} of{" "}
              {SILENT_BLADE_REGION_NAMES[parsed.region]}
              {parsed.ghost ? " without anyone raising the alarm" : ""}.
            </QuestChallengeAction>
          )}
          {parsed.task === "win_kessen_challenge" && !done && !props.grayedOut && (
            <QuestChallengeAction
              questId={tracker.id}
              objective={{ ...parsed, ...located }}
              onNavigate={leaveDialog}
            >
              Win a Kessen match against {KESSEN_NPC_NAMES[parsed.npcKey]}, played at{" "}
              {parsed.tier.charAt(0) + parsed.tier.slice(1).toLowerCase()} difficulty.
            </QuestChallengeAction>
          )}
          {canRetryBattle && (
            <div className="mt-2 flex flex-row items-center justify-end">
              <Button
                size="sm"
                variant="outline"
                onClick={() =>
                  retryBattle({ questId: tracker.id, objectiveId: objective.id })
                }
                disabled={isRetrying}
                className="flex items-center gap-2"
              >
                <RotateCcw className="h-4 w-4" />
                {isRetrying
                  ? "Starting..."
                  : status?.recentlyDied
                    ? "Retry Battle"
                    : "Start lesson"}
              </Button>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};

/**
 * What a minigame challenge asks for, and the way into it once the player stands on
 * its location. A hidden location cannot be checked here, so the server decides.
 * Subscribes to a single boolean so movement re-renders it only when arriving or leaving.
 */
interface RewardProps {
  info?: AllObjectivesType | QuestRewardType | null;
  rewardMultiplier?: number;
  /** Set for "choose" quests: the player picks this many rewards on completion. */
  pickCount?: number;
}

/** Show combined direct/package totals, with pick-count context for reward-choice quests. */
export const Reward: React.FC<RewardProps> = (props) => {
  const { rewardMultiplier, pickCount } = props;
  const info = props.info
    ? {
        ...props.info,
        ...collapseRewards(rewardPayloads(props.info)),
      }
    : props.info;
  let rewards = `${info?.reward_money ? `${info.reward_money} Ryo` : ""}`;
  if (
    pickCount &&
    (props.info?.reward_items?.length || props.info?.reward_jutsus?.length)
  ) {
    // Count direct alternatives only. Bundled rewards stay in their package.
    const cards = buildRewardChoiceCards(props.info);
    const items = cards.filter((c) => c.field === "reward_items").length;
    const jutsus = cards.filter((c) => c.field === "reward_jutsus").length;
    if (items)
      rewards += `${rewards ? ", " : ""}${items} item option${items === 1 ? "" : "s"}`;
    if (jutsus)
      rewards += `${rewards ? ", " : ""}${jutsus} jutsu option${jutsus === 1 ? "" : "s"}`;
  }
  if (info?.reward_tokens) {
    rewards += `${rewards ? ", " : ""} ${info.reward_tokens} Tokens`;
  }
  if (info?.reward_clanpoints) {
    rewards += `${rewards ? ", " : ""} ${info.reward_clanpoints} Clan Points`;
  }
  if (info?.reward_anbupoints) {
    rewards += `${rewards ? ", " : ""} ${info.reward_anbupoints} Anbu Points`;
  }
  if (info?.reward_level)
    rewards += `${rewards ? ", " : ""} Level ${info.reward_level}`;
  if (info?.reward_stats)
    rewards += `${rewards ? ", " : ""} +${info.reward_stats} to each combat stat (up to rank caps)`;
  if (info?.reward_exp) {
    rewards += `${rewards ? ", " : ""} ${info.reward_exp} Exp`;
  }
  if (info?.reward_pet_experience) {
    rewards += `${rewards ? ", " : ""} ${info.reward_pet_experience} Pet Experience`;
  }
  if (info?.reward_prestige) {
    rewards += `${rewards ? ", " : ""} ${info.reward_prestige} Prestige`;
  }
  if (info?.reward_badges?.length) {
    const count = new Set(info.reward_badges).size;
    rewards += `${rewards ? ", " : ""} ${count} ${count === 1 ? "Badge" : "Badges"}`;
  }
  if (info?.reward_titles?.length) {
    const count = new Set(info.reward_titles).size;
    rewards += `${rewards ? ", " : ""} ${count} ${count === 1 ? "Title" : "Titles"}`;
  }
  if (info?.reward_reputation) {
    rewards += `${rewards ? ", " : ""} ${info.reward_reputation} Reputation Points`;
  }
  if (info?.reward_skillpoints) {
    rewards += `${rewards ? ", " : ""} ${info.reward_skillpoints} Skill Points`;
  }
  if (info?.reward_seichi_silver) {
    rewards += `${rewards ? ", " : ""} ${info.reward_seichi_silver} Seichi Silver`;
  }
  if (info?.reward_medical_experience) {
    rewards += `${rewards ? ", " : ""} ${info.reward_medical_experience} Medical Experience`;
  }
  if (info?.reward_hunting_experience) {
    rewards += `${rewards ? ", " : ""} ${info.reward_hunting_experience} Hunting Experience`;
  }
  if (info?.reward_crafting_experience) {
    rewards += `${rewards ? ", " : ""} ${info.reward_crafting_experience} Crafting Experience`;
  }
  if (info?.reward_gathering_experience) {
    rewards += `${rewards ? ", " : ""} ${info.reward_gathering_experience} Gathering Experience`;
  }
  if (info) {
    const mastery = masteryRewardLabels(info).join(", ");
    if (mastery) rewards += `${rewards ? ", " : ""}${mastery}`;
  }
  if (info?.reward_sage_mastery_experience) {
    rewards += `${rewards ? ", " : ""} ${info.reward_sage_mastery_experience} Sage Mode Exp`;
  }
  if (info?.reward_war_damage) {
    rewards += `${rewards ? ", " : ""} ${info.reward_war_damage} War Damage to Enemy`;
  }
  if (info?.reward_war_healing) {
    rewards += `${rewards ? ", " : ""} ${info.reward_war_healing} War Health Restored`;
  }
  return (
    <>
      {pickCount && (
        <p>
          <b>Reward choice</b>: {formatRewardChoicePreview(pickCount, props.info)}
        </p>
      )}
      {rewards && (
        <p>
          <b>{pickCount ? "Choose from" : "Rewards"}</b>: {rewards}
          {rewardMultiplier && rewardMultiplier !== 1.0 && (
            <>
              <br />
              <span className="text-red-500 text-sm">
                Will only give {rewardMultiplier * 100}% Rewards
              </span>
            </>
          )}
        </p>
      )}
    </>
  );
};

interface EventTimerProps {
  quest: Pick<Quest, "startsAt" | "endsAt">;
}

export const EventTimer: React.FC<EventTimerProps> = (props) => {
  const { quest } = props;

  const now = new Date();
  const startDate = quest.startsAt ? new Date(quest.startsAt) : null;
  const endDate = quest.endsAt ? new Date(quest.endsAt) : null;

  // If event hasn't started yet
  if (startDate && now < startDate) {
    return (
      <div>
        <b>Starts in: </b> <Countdown targetDate={startDate} />
      </div>
    );
  }

  // An event with a start date alone stays open indefinitely.
  if (!endDate) return null;
  if (!hasEndDatePassed(quest.endsAt, now)) {
    return (
      <div>
        <b>Time Left: </b> <Countdown targetDate={endDate} />
      </div>
    );
  }

  // If event has ended
  return (
    <div>
      <b>Event Ended</b>
    </div>
  );
};

const getStatusColor = (tier: number | undefined, done: boolean) => {
  if (done) return "bg-green-500";
  switch (tier) {
    case 1:
      return "bg-green-500";
    case 2:
      return "bg-yellow-500";
    case 3:
      return "bg-red-500";
    default:
      return "bg-blue-500";
  }
};
