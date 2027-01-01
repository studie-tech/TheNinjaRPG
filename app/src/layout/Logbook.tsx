import { useSetAtom } from "jotai";
import { Gift, Loader2, Lock, MessagesSquare, X } from "lucide-react";
import type React from "react";
import { useContext, useEffect, useId, useMemo, useRef, useState } from "react";
import { api } from "@/app/_trpc/client";
import { Button } from "@/components/ui/button";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import {
  ADDITIONAL_MISSION_REWARD_MULTIPLIER,
  IMG_URL_ASSISTANT,
  LEMU_SCENE_CHARACTER_IDS,
  MAX_PLAYER_LEVEL,
  QUEST_LIMIT_UNLIMITED,
  QuestTypesWithMaxAttempts,
  TUTORIAL_GENIN_EXAM_QUEST_ID,
  TUTORIAL_STARTER_QUEST_ID,
} from "@/drizzle/constants";
import type { UserQuest } from "@/drizzle/schema";
import { useCombatPreload } from "@/hooks/combatEntry";
import { useTutorialStep } from "@/hooks/tutorial";
import { resetFieldSites } from "@/hooks/useFieldSiteCache";
import { useQuestPlacements } from "@/hooks/useQuestPlacements";
import { useQuestRewardCacheUpdate } from "@/hooks/useQuestRewardCacheUpdate";
import { useQuestSceneAssets } from "@/hooks/useQuestSceneAssets";
import { useRefreshAt } from "@/hooks/useRefreshAt";
import { useSingleFlight } from "@/hooks/useSingleFlight";
import { storyDockPulseAtom } from "@/hooks/useStoryGuidance";
import Accordion from "@/layout/Accordion";
import { BattleHistoryTable } from "@/layout/BattleHistoryTable";
import ContentBox from "@/layout/ContentBox";
import { DialogueVoice } from "@/layout/DialogueVoice";
import Image from "@/layout/Image";
import Link from "@/layout/Link";
import Loader from "@/layout/Loader";
import Modal from "@/layout/Modal";
import NavTabs from "@/layout/NavTabs";
import {
  EventTimer,
  Objective,
  ObjectiveTravelContext,
  Reward,
} from "@/layout/Objective";
import Post from "@/layout/Post";
import { QuestTeams } from "@/layout/QuestTeams";
import { PendingRewardChoices, useOpenRewardChoice } from "@/layout/RewardChoice";
import Table, { type ColumnDefinitionType } from "@/layout/Table";
import { ExamVillageButton } from "@/layout/VillageChooser";
import { useVillageMeeting } from "@/layout/VillageMeeting";
import { showActionReadinessToast } from "@/libs/actionFeedback";
import { canAttemptAwakeAction } from "@/libs/actionReadiness";
import { openActivityJournalsAtom } from "@/libs/activityDock";
import { confirmedTravelHrefAtom } from "@/libs/confirmedTravel";
import { trackConversion } from "@/libs/conversionTracking";
import { isWorldFrame } from "@/libs/gameLayouts";
import { oddQHexDistance } from "@/libs/hexgrid";
import { hasLiveMinigameProtection } from "@/libs/minigame";
import {
  dialogChoiceContentId,
  fieldDestination,
  fieldJourneySector,
  getActiveObjective,
  getPyramidClimb,
  getRewardArray,
  getRewardClaimLabel,
  getSeenQuestDialogue,
  getTerminalVictory,
  hasUnclaimedPredecessorReward,
  isObjectiveComplete,
  isQuestComplete,
  isQuestObjectiveAvailable,
  type QuestDialogueEntry,
  selectedObjectivePath,
} from "@/libs/objectives";
import { useInfinitePagination } from "@/libs/pagination";
import { acceptsQuickPvp, hasPendingQuestTimer, timedPickup } from "@/libs/quest";
import {
  getQuestMaxLevel,
  getUnscaledLevel,
  hasQuestAttemptsLeft,
} from "@/libs/quest/availability";
import { encounterJourney, getVillageEncounter } from "@/libs/quest/encounter";
import { fieldLetter } from "@/libs/quest/fieldVisit";
import { selectMissionAtom } from "@/libs/quest/missionEncounter";
import {
  questAbandonBlockedMessage,
  questDailyQuota,
  questProgressBlockedMessage,
} from "@/libs/quest/missionHall";
import {
  hasBriefingNotes,
  hasFieldNotes,
  residentStory,
  residentVillage,
} from "@/libs/quest/residentStory";
import { isReducedMissionReward } from "@/libs/quest/rewards";
import { getQuestRouteChange } from "@/libs/quest/routeChoice";
import {
  getIsolatedPyramid,
  getPyramidRunTracker,
  hasQuestContentChanged,
  isBetweenPyramidBattles,
  isManagedQuestRun,
  isQuestAttemptPaused,
} from "@/libs/questRun";
import { sceneCharactersAtom } from "@/libs/questScene";
import { showRetryableErrorToast } from "@/libs/retryableToast";
import { getRewardPickCount, isRewardChoiceQuest } from "@/libs/rewardChoice";
import { collapseRewards } from "@/libs/rewards";
import { cn } from "@/libs/shadui";
import { getChapterForQuest, isLeadQuest } from "@/libs/storyGuidance";
import { showMutationToast, showRewardToast } from "@/libs/toast";
import {
  GENIN_QUEST_OBJECTIVES,
  getPupHandover,
  isDialogAheadOfLesson,
} from "@/libs/tutorial";
import { isTutorialActive } from "@/libs/tutorialStatus";
import { TUTORIAL_STEPS } from "@/libs/tutorialSteps";
import type { UserWithRelations } from "@/routers/profile";
import { useActiveLayout } from "@/utils/LayoutContext";
import { parseHtml } from "@/utils/parse";
import { getContentRole } from "@/utils/permissions";
import { capitalizeFirstLetter } from "@/utils/string";
import { DAY_S, hasEndDatePassed, secondsFromDate } from "@/utils/time";
import type { ArrayElement } from "@/utils/typeutils";
import {
  useRequiredUserDataSelector,
  useUserDataSelector,
  useUserInfo,
} from "@/utils/UserContext";
import {
  dialogueMeeting,
  isFarmLesson,
  supportsResidentBriefing,
} from "@/validators/encounter";
import type { QuestTrackerType } from "@/validators/objectives";
import { rewardPayloads } from "@/validators/rewardPackages";
import { hasAnyRewardValue, hasReward } from "@/validators/rewards";
import { getTravelHref } from "@/validators/travel";

const tabs = ["Active", "History", "Battles", "Achievements"] as const;
type tabType = (typeof tabs)[number];

/** Matches the interval `profile.getUser` refreshes its own achievement progress on. */
const CATALOGUE_REFRESH_MS = 5 * 60 * 1000;

/**
 * Session-scoped exact-attempt tombstones survive a cache-driven unmount/remount. Replication
 * lag can briefly return a just-abandoned history row again; its startedAt-bound identity keeps
 * that stale row non-actionable without hiding a later intentional restart of the same quest.
 */
const abandonedQuestAttemptTombstones = new Set<string>();

const Logbook: React.FC = () => {
  // State
  const [tab, setTab] = useState<tabType | null>(null);

  return (
    <ContentBox
      id="tutorial-logbook"
      title="Logbook"
      subtitle="Character Activities"
      padding={false}
      topRightContent={
        <NavTabs
          id="logbook-toggle"
          current={tab}
          options={tabs}
          setValue={setTab}
          // The open tab is not the next thing to press, so tutorial rings skip it.
          itemId={(option) => (option === tab ? undefined : `tutorial-${option}`)}
        />
      }
    >
      <PendingRewardChoices />
      <QuestTeams compact />
      {tab === "Active" && <LogbookActive />}
      {tab === "History" && <LogbookHistory />}
      {tab === "Battles" && <LogbookBattles />}
      {tab === "Achievements" && <LogbookAchievements />}
    </ContentBox>
  );
};

/**
 * Renders the achievements logbook component.
 * Shows quests marked as tier and achievement types.
 *
 * @component
 * @example
 * ```tsx
 * <LogbookAchievements />
 * ```
 */
export const LogbookAchievements: React.FC = () => {
  const {
    data: userData,
    achievementProgress,
    canReadAccount,
  } = useRequiredUserDataSelector(selectQuestProgress);
  const [activeElement, setActiveElement] = useState<string>("");

  // Achievement definitions are the same for every player and change only when staff edit
  // content, so profile.getUser sends progress alone and they are fetched here instead.
  //
  // The refresh knobs together cover the three ways the cache can fall behind. An achievement
  // published or hidden since the last fetch shows up as a progress row with no definition, which
  // the effect below reacts to at once. An edit to an existing one changes no ids and so is
  // invisible to that check, which is what refetchInterval is for; staleTime covers the same case
  // on remount and refocus, since an interval only runs while this is mounted and focused.
  //
  // The poll runs only while the Achievements tab is open, on the cadence profile.getUser polls at
  // (UserContext). isLoading rather than isPending: a disabled query never stops being pending, which would
  // leave the tab on its spinner forever.
  const {
    data: catalogue,
    isFetched,
    isFetching,
    isLoading,
    refetch,
  } = api.quests.getAchievementCatalogue.useQuery(undefined, {
    enabled: canReadAccount,
    staleTime: CATALOGUE_REFRESH_MS,
    refetchInterval: CATALOGUE_REFRESH_MS,
  });

  const definitions = useMemo(
    () => new Map(catalogue?.map((q) => [q.id, q])),
    [catalogue],
  );

  // Progress rows the cached catalogue cannot resolve, which the join below would otherwise drop
  // in silence. Checked per row rather than as "did the catalogue arrive at all": one fetched
  // before staff published an achievement is present but short, and a failed refresh keeps
  // serving the older rows. Keyed on the data for the same reason `isError` is not used here - it
  // reads false across the query's retry backoff, so a guard on it renders nothing.
  const unresolvedIds = useMemo(
    () =>
      (achievementProgress ?? [])
        .filter((progress) => !definitions.has(progress.questId))
        .map((progress) => progress.questId)
        .join(","),
    [achievementProgress, definitions],
  );

  // Staleness alone never refetches a query that stays mounted, so a definition published after
  // this was cached would otherwise never arrive. Pull again as soon as a row cannot be resolved,
  // keyed on the ids themselves: a refetch that comes back with the same rows leaves the key
  // unchanged and does not fire a second time. `cancelRefetch: false` because progress can land
  // before the first catalogue fetch does, and the default would abort that request and reissue
  // it; joining it instead keeps a healthy mount at a single round-trip.
  useEffect(() => {
    if (unresolvedIds) void refetch({ cancelRefetch: false });
  }, [unresolvedIds, refetch]);

  const quests = useMemo(() => {
    return [
      // Tier quests, plus any achievement whose objectives kept it on the user object.
      ...(userData?.userQuests?.filter((uq) =>
        ["tier", "achievement"].includes(uq.quest.questType),
      ) ?? []),
      // A progress row whose definition is missing renders nothing rather than throwing on
      // `uq.quest`; the banner below tells the player the list is short.
      ...(achievementProgress ?? []).flatMap((progress) => {
        const quest = definitions.get(progress.questId);
        return quest ? [{ ...progress, quest }] : [];
      }),
    ];
  }, [userData?.userQuests, achievementProgress, definitions]);

  useEffect(() => {
    if (quests.length > 0 && !activeElement) {
      const firstAchievement = quests[0];
      if (firstAchievement) {
        setActiveElement(firstAchievement.quest.name);
      }
    }
  }, [quests, activeElement]);

  if (isLoading) return <Loader explanation="Loading achievements..." />;

  return (
    <div className="">
      {/* Say so, and keep whatever did arrive on screen: a list that looks complete but is not
          hides achievements, and one that never renders never auto-claims either. Held back while
          fetch is in flight, or has yet to happen at all, so the refetch above can fix it
          without the banner flashing in between. */}
      {isFetched && !isFetching && unresolvedIds && (
        <div className="flex flex-row items-center gap-3 p-3">
          <span className="text-muted-foreground text-sm">
            Could not load every achievement. Your progress is safe.
          </span>
          <Button type="button" variant="info" onClick={() => void refetch()}>
            Retry
          </Button>
        </div>
      )}
      <QuestAccordionList
        quests={quests.filter((uq) => uq.completed === 0)}
        trackers={userData?.questData}
        activeElement={activeElement}
        onSelect={setActiveElement}
      />
    </div>
  );
};

export default Logbook;

/**
 * Renders the active logbook component.
 * @returns The active logbook component.
 */
export const LogbookActive: React.FC = () => {
  const { data: userData } = useRequiredUserDataSelector(selectQuestProgress);
  const [activeElement, setActiveElement] = useState<string>("");
  const quests = userData?.userQuests?.filter(
    (uq) => !["tier", "achievement"].includes(uq.quest.questType),
  );

  useEffect(() => {
    if (quests && !activeElement && quests.length > 0) {
      const firstUserQuest = quests[0];
      if (firstUserQuest) {
        setActiveElement(firstUserQuest.quest.name);
      }
    }
  }, [quests]);

  return (
    <div className="">
      <QuestAccordionList
        quests={quests}
        trackers={userData?.questData}
        activeElement={activeElement}
        onSelect={setActiveElement}
      />
      {quests?.length === 0 && (
        <div className="p-3 text-muted-foreground">No active quests</div>
      )}
    </div>
  );
};

/** One collapsible logbook entry per quest with a tracker. */
const QuestAccordionList: React.FC<{
  quests: UserQuest[] | undefined;
  trackers: QuestTrackerType[] | null | undefined;
  activeElement: string;
  onSelect: React.Dispatch<React.SetStateAction<string>>;
}> = ({ quests, trackers, activeElement, onSelect }) =>
  quests?.map((uq) => {
    const tracker = trackers?.find((q) => q.id === uq.questId);
    return (
      tracker && (
        <Accordion
          key={uq.questId}
          title={uq.quest.name}
          selectedTitle={activeElement}
          titlePrefix={`${capitalizeFirstLetter(uq.quest.questType)}: `}
          onClick={onSelect}
        >
          <LogbookEntry userQuest={uq} tracker={tracker} hideTitle />
        </Accordion>
      )
    );
  });

/**
 * Renders a logbook of battles.
 *
 * @component
 * @example
 * ```tsx
 * <LogbookBattles />
 * ```
 */
export const LogbookBattles: React.FC = () => (
  <BattleHistoryTable secondsBack={3600 * 3} />
);

/**
 * Renders a logbook history component.
 *
 * @component
 * @example
 * ```tsx
 * <LogbookHistory />
 * ```
 */
export const LogbookHistory: React.FC = () => {
  const [lastElement, setLastElement] = useState<HTMLDivElement | null>(null);

  // Queries
  const {
    data: history,
    fetchNextPage,
    hasNextPage,
    isPending,
  } = api.quests.getQuestHistory.useInfiniteQuery(
    {
      limit: 10,
    },
    {
      getNextPageParam: (lastPage) => lastPage.nextCursor,
      placeholderData: (previousData) => previousData,
    },
  );
  const allHistory = history?.pages
    .flatMap((page) => page.data)
    .filter((e) => e.quest)
    .map((e) => {
      return {
        image: e.quest.image,
        questType: e.questType,
        name: e.quest.name,
        info: (
          <div>
            <p>
              <b>Start:</b> {e.startedAt.toLocaleString()}
            </p>
            {e.endAt && (
              <p>
                <b>End:</b> {e.endAt.toLocaleString()}
              </p>
            )}
            {e.completed === 1 ? (
              <>
                <p className="text-green-500">Completed</p>
                {e.quest.content.postDialogue?.ending && e.questType !== "daily" && (
                  <ResidentVisitButton userQuest={e} />
                )}
              </>
            ) : (
              <>
                <p className="text-red-500">Not Completed</p>
                {e.completed === 0 &&
                  !e.endAt &&
                  e.questType === "event" &&
                  e.quest.questType === "event" &&
                  !e.quest.hidden &&
                  e.quest.requiredBloodlineId && (
                    <EventBloodlineRequirement quest={e.quest} />
                  )}
              </>
            )}
          </div>
        ),
      };
    });

  type Entry = ArrayElement<typeof allHistory>;
  useInfinitePagination({ fetchNextPage, hasNextPage, lastElement });

  const columns: ColumnDefinitionType<Entry, keyof Entry>[] = [
    // Below 336px the portrait pushes the replay control beyond the table's edge.
    {
      key: "image",
      header: "",
      type: "avatar",
      className: "@max-[336px]/history:hidden",
    },
    { key: "questType", header: "Type", type: "string" },
    { key: "name", header: "Title", type: "string" },
    { key: "info", header: "Info", type: "jsx" },
  ];

  if (isPending) return <Loader explanation="Loading history..." />;

  return (
    <div className="@container/history">
      <Table data={allHistory} columns={columns} setLastElement={setLastElement} />
    </div>
  );
};

/** An unequipped bloodline hides an open event from Active. Show only its public listing. */
function EventBloodlineRequirement({ quest }: Pick<UserQuest, "quest">) {
  const { data: equipped, timeDiff } = useUserDataSelector((u) => u.bloodlineId);
  const [timestamp, setTimestamp] = useState(Date.now);
  useRefreshAt(
    [quest.startsAt, quest.endsAt],
    () => setTimestamp(Date.now()),
    timeDiff,
  );
  const now = new Date(timestamp - timeDiff);
  if (
    equipped === undefined ||
    !quest.description ||
    quest.requiredBloodlineId === equipped ||
    (quest.startsAt && new Date(quest.startsAt) > now) ||
    hasEndDatePassed(quest.endsAt, now)
  )
    return null;
  return (
    <details>
      <summary className="cursor-pointer font-semibold">Bloodline not equipped</summary>
      {parseHtml(quest.description)}
    </details>
  );
}

interface LogbookEntryProps {
  userQuest: UserQuest;
  tracker: QuestTrackerType;
  showScene?: boolean;
  onMeet?: (id: string, stage: "briefing" | "resume") => void;
  hideTitle?: boolean;
  /** Narrow activity panel: one objective column and no abandon control. */
  compact?: boolean;
}

/** A visit is a detour. The quest card retains its usual progress and reward controls. */
function ResidentVisitButton({
  userQuest,
  tracker,
  withQuestName,
  alternative,
  closeUpdate,
  besideAbandon,
}: {
  userQuest: UserQuest;
  tracker?: QuestTrackerType;
  withQuestName?: boolean;
  alternative?: React.ReactNode;
  closeUpdate?: () => void;
  besideAbandon?: boolean;
}) {
  const { data: user } = useRequiredUserDataSelector((u) => ({
    home: residentVillage(u, userQuest.quest),
    sector: u.sector,
    hasPendingTimer: hasPendingQuestTimer(u.questData),
  }));
  const { openVisit, viewport, isMeetingOpen } = useVillageMeeting(
    userQuest.quest.name,
  );
  const onTravel = useContext(ObjectiveTravelContext);
  const world = useActiveLayout() === "sector";
  const ending = userQuest.quest.content.postDialogue?.ending;
  const pending = userQuest.quest.content.postDialogue?.field
    ? fieldLetter(userQuest, tracker)
    : undefined;
  const reader = pending?.story;
  const story =
    reader ?? residentStory(user?.home, userQuest.quest, userQuest, tracker);
  const destination = pending?.arrival ?? user?.home;
  // Keep the map mounted until it sees the next objective and releases its conversation.
  if (
    !user?.home ||
    !story ||
    !destination ||
    (story.letter && (isMeetingOpen || (!reader && user.sector !== destination.sector)))
  )
    return viewport || alternative || null;
  // In a headerless illustration the visit shares its row with the floating close button.
  const style = cn(
    "h-auto min-h-9 text-balance whitespace-normal",
    besideAbandon ? "mr-12" : "w-full",
  );
  if (user.sector !== destination.sector) {
    if (user.hasPendingTimer) return null;
    return (
      <Button asChild variant="outline" className={style}>
        <Link
          href={getTravelHref(
            pending?.arrival
              ? { ...pending.arrival, readerQuestId: userQuest.questId }
              : { sector: destination.sector },
          )}
          onNavigate={() => onTravel?.()}
        >
          {reader
            ? `${story.label} · Sector ${destination.sector}`
            : `Return to ${user.home.name} · ${story.label}`}
        </Link>
      </Button>
    );
  }
  return (
    <>
      <Button
        variant="outline"
        className={style}
        onClick={() =>
          openVisit(
            {
              post: story.post,
              walking:
                world &&
                story.selection?.attempt === "ending" &&
                (ending?.onFoot || ending?.supportingCast?.some((g) => g.follow))
                  ? true
                  : undefined,
              selection: story.selection,
              replay:
                userQuest.completed && supportsResidentBriefing(userQuest.quest)
                  ? { receiptId: userQuest.id, quest: userQuest.quest }
                  : undefined,
            },
            closeUpdate,
          )
        }
      >
        <MessagesSquare aria-hidden="true" className="mr-2 size-4 shrink-0" />
        {story.topics.length > 1
          ? "Ask about these tasks"
          : withQuestName
            ? `${story.label} · ${story.name}`
            : story.label}
      </Button>
      {viewport}
      {alternative && (
        <details key={story.selection.attempt}>
          <summary className="cursor-pointer p-3 font-semibold">
            Read and answer here
          </summary>
          {alternative}
        </details>
      )}
    </>
  );
}

interface QuestDialogSceneProps {
  background: string | undefined;
  characters: string[];
  description?: string | null;
}

/**
 * Renders the shared quest-dialog scene used by Logbook and overworld NPC dialogs.
 */
export const QuestDialogScene: React.FC<QuestDialogSceneProps> = ({
  background,
  characters,
  description,
}) => {
  const setSceneCharacters = useSetAtom(sceneCharactersAtom);
  const characterKey = characters.join("\n");
  useEffect(() => {
    const shown = characterKey ? characterKey.split("\n") : [];
    setSceneCharacters((scenes) => [...scenes, shown]);
    return () =>
      setSceneCharacters((scenes) => scenes.filter((entry) => entry !== shown));
  }, [characterKey, setSceneCharacters]);
  return (
    <div className="relative aspect-3/2 w-full overflow-hidden">
      {background !== undefined ? (
        <Image
          src={background}
          alt="SceneBackground"
          className="relative aspect-3/2 w-full"
          width={512}
          height={341}
        />
      ) : (
        <div className="bg-muted grid h-full place-items-center">
          <Loader2 className="size-5 animate-spin" aria-label="Loading illustration" />
        </div>
      )}
      {characters.map((character, index) => (
        <div
          key={`${character}-${index}`}
          className="absolute bottom-0 w-2/5"
          style={{ left: getSceneCharacterLeft(index, characters.length) }}
        >
          <Image
            src={character}
            alt="Character"
            className="max-h-full w-auto object-contain"
            width={341}
            height={512}
          />
        </div>
      ))}
      {description && (
        <div className="pointer-events-none absolute inset-x-0 bottom-0 flex max-h-1/3 flex-col items-center">
          <div
            data-reading-text
            className="pointer-events-auto mb-2 max-h-32 min-h-10 w-full max-w-[calc(100%-2rem)] overflow-y-auto rounded-lg border-2 bg-poppopover p-2"
          >
            {parseHtml(description)}
          </div>
        </div>
      )}
    </div>
  );
};

/**
 * Represents a logbook entry component.
 *
 * @component
 * @example
 * ```tsx
 * <LogbookEntry userQuest={userQuest} tracker={tracker} />
 * ```
 *
 * @param props - The component props.
 * @returns The rendered component.
 */
export const LogbookEntry: React.FC<LogbookEntryProps> = (props) => {
  const activeObjective = getActiveObjective(props.userQuest.quest, props.tracker);
  const approach =
    activeObjective?.task === "dialog"
      ? fieldDestination(activeObjective, props.tracker)
      : undefined;
  const {
    data: userData,
    prepareUserUpdate,
    updateUser,
    refreshUser,
    timeDiff,
  } = useRequiredUserDataSelector((u) => ({
    userId: u.userId,
    hasDailyQuota: !!questDailyQuota(props.userQuest.quest.questType, u),
    pyramidLevel:
      props.userQuest.quest.questType === "battlepyramid"
        ? getUnscaledLevel(u)
        : undefined,
    joinedVillageAt: u.joinedVillageAt,
    tenureStartedAt:
      props.userQuest.quest.questType === "achievement" &&
      u.village?.kageId === u.userId &&
      u.villageId === u.village.id &&
      (!props.userQuest.quest.requiredVillage ||
        props.userQuest.quest.requiredVillage === u.villageId)
        ? u.village.leaderUpdatedAt
        : undefined,
    userQuests: u.userQuests,
    dailyMissions: u.dailyMissions,
    isOutlaw: u.isOutlaw,
    missionsC: u.missionsC,
    role: u.role,
    playsAsPlayer: u.playsAsPlayer,
    status: u.status,
    minigameRunId: u.minigameRunId,
    minigameProtectionUntil: u.minigameProtectionUntil,
    autoWakeUp: u.autoWakeUp,
    battleId: u.battleId,
    atApproach:
      approach &&
      (approach.sector ?? u.sector) === u.sector &&
      oddQHexDistance(approach.longitude, approach.latitude, u.longitude, u.latitude) <=
        1,
    tutorialActive: isTutorialActive(u),
    tutorialStep: u.tutorialStep,
    sector: u.sector,
    encounter: getVillageEncounter(props.userQuest.quest, u),
  }));
  const { userQuest, tracker, hideTitle } = props;
  const quest = userQuest.quest;
  const aboveEntryLevel =
    !!userData?.pyramidLevel &&
    !!quest.maxLevel &&
    userData.pyramidLevel > getQuestMaxLevel(quest);
  const dailyCap = quest.questType === "daily" ? getQuestMaxLevel(quest) : undefined;
  const tierOrDaily = ["tier", "daily"].includes(quest.questType);
  const missionOrCrime = ["mission", "crime"].includes(quest.questType);
  // Lemu teaches the Academy Trials, so each of their scenes opens with her.
  const isTrialsQuest =
    quest.id === TUTORIAL_STARTER_QUEST_ID || quest.id === TUTORIAL_GENIN_EXAM_QUEST_ID;
  const rewardMultiplier =
    userData &&
    missionOrCrime &&
    isReducedMissionReward(userData.dailyMissions, { phase: "in-progress" })
      ? ADDITIONAL_MISSION_REWARD_MULTIPLIER
      : 1;
  const allDone = isQuestComplete(quest, tracker);
  const contentPaused =
    quest.questType === "battlepyramid" &&
    isQuestAttemptPaused(userQuest, userData ? getContentRole(userData) : "USER");
  const belowEntryLevel =
    userData?.pyramidLevel !== undefined && userData.pyramidLevel < quest.requiredLevel;
  const isPaused = contentPaused || belowEntryLevel;
  const climb =
    !isPaused && quest.questType === "battlepyramid" && (!hideTitle || allDone)
      ? getPyramidClimb(quest, tracker)
      : undefined;
  const canProgress =
    !isPaused &&
    (canAttemptAwakeAction(userData) ||
      (isBetweenPyramidBattles(userData) &&
        getIsolatedPyramid(userData)?.questId === quest.id));
  const utils = api.useUtils();
  const questStartedAt = userQuest.startedAt;
  const abandonIdentity = `${userQuest.id}:${quest.id}:${questStartedAt?.toISOString() ?? "missing-start"}`;
  const activeAbandonIdentityRef = useRef(abandonIdentity);
  const abandonFlight = useSingleFlight<{ identity: string; revision?: number }>();
  const [abandonDialogIdentity, setAbandonDialogIdentity] = useState<string | null>(
    null,
  );
  const [abandonedIdentity, setAbandonedIdentity] = useState<string | null>(null);

  useEffect(() => {
    activeAbandonIdentityRef.current = abandonIdentity;
    setAbandonDialogIdentity(null);
    setAbandonedIdentity(null);
    // A response for the previous attempt remains harmless because both the client response
    // handler and server CAS are bound to that attempt. Let the new attempt have its own action.
    if (abandonFlight.current()?.identity !== abandonIdentity) abandonFlight.release();
  }, [abandonIdentity]);

  // Scene composition
  // - If not consecutive objectives, use background & scene from quest
  // - If consecutive objectives, use background & scene from active objective
  // - If no background or scene, use default background & scene from quest
  // - The Academy Trials draw Lemu with her current portrait, ahead of the rest of the cast
  const briefingNotes = hasBriefingNotes(quest);
  const meeting = dialogueMeeting(quest, activeObjective?.id);
  const world = useActiveLayout() === "sector";
  const focusRoute = useSetAtom(selectMissionAtom);
  const placements = useQuestPlacements(
    world &&
      !userData?.tutorialActive &&
      quest.content.objectives.some((o) => o.overworldPlacementId && o.journey)
      ? userData
      : undefined,
  );
  const dialogWalk =
    world &&
    !userData?.tutorialActive &&
    !userData?.atApproach &&
    activeObjective?.task === "dialog" &&
    activeObjective.journey
      ? activeObjective
      : undefined;
  const walkSector =
    placements?.find((p) => p.npcPlacementId === dialogWalk?.overworldPlacementId)
      ?.sector ??
    meeting?.sector ??
    approach?.sector ??
    (dialogWalk?.overworldPlacementId
      ? fieldJourneySector(
          dialogWalk,
          tracker.goals.find((g) => g.id === dialogWalk.id),
        )
      : userData?.sector);
  const localWalk = walkSector === userData?.sector;
  const fieldNotes = hasFieldNotes(quest) || briefingNotes;
  // The final fight may close before the quest update opens. Keep the earned
  // illustration with its claim when the player returns via the Logbook.
  const soloCompletion =
    !quest.teamEnabled &&
    !userQuest.pendingRewardChoice &&
    allDone &&
    !tracker.failed &&
    !userQuest.completed &&
    !userQuest.endAt &&
    !userData?.tutorialActive &&
    !userData?.encounter;
  const readerEvent =
    soloCompletion &&
    quest.questType === "event" &&
    !!meeting?.reader &&
    quest.consecutiveObjectives &&
    !isRewardChoiceQuest(quest.content);
  const canShowScene =
    (props.showScene || readerEvent) &&
    !userData?.encounter &&
    (quest.questType === "medical" ||
      (!fieldNotes &&
        (!quest.content.postDialogue ||
          !!quest.content.postDialogue.meeting ||
          supportsResidentBriefing(quest))));
  const privateReader = !!(meeting?.reader || quest.content.postDialogue?.field);
  // A reader or a live quest giver can offer several endings. Follow the earned
  // branch so a conversation on a different route never replaces the summary.
  const soloOverworld = quest.questType === "overworld" && !quest.teamEnabled;
  const endingPath =
    canShowScene &&
    (privateReader || soloOverworld) &&
    allDone &&
    quest.consecutiveObjectives &&
    !tracker.failed
      ? selectedObjectivePath(quest.content.objectives, tracker).ids
      : undefined;
  const endingId =
    privateReader ||
    (endingPath &&
      quest.content.objectives.some(
        (o) =>
          o.task === "dialog" &&
          o.liveSpeaker &&
          o.overworldPlacementId &&
          endingPath.includes(o.id),
      ))
      ? endingPath?.at(-1)
      : undefined;
  const ending = endingId
    ? quest.content.objectives.find((o) => o.id === endingId && o.task === "win_quest")
    : undefined;
  const readerEnding = readerEvent && !!ending?.description?.trim();
  const showScene = canShowScene && (props.showScene || readerEnding);
  const liveDialog =
    activeObjective?.task === "dialog" &&
    !!userData?.encounter?.steps.some(
      (step) => step.objectiveId === activeObjective.id,
    );
  const onTravel = useContext(ObjectiveTravelContext);
  // The reward just earned is claimed before the conversation moves on; an answer would
  // collect it unseen.
  const holdsDialogForClaim =
    activeObjective?.task === "dialog" &&
    hasUnclaimedPredecessorReward(quest, tracker, activeObjective.id);
  const isAnsweredInLesson =
    activeObjective?.task === "dialog" &&
    isDialogAheadOfLesson({
      tutorialActive: !!userData?.tutorialActive,
      questId: quest.id,
      objectiveId: activeObjective.id,
      lessonStep: TUTORIAL_STEPS[userData?.tutorialStep ?? -1],
    });
  const setConfirmedTravelHref = useSetAtom(confirmedTravelHrefAtom);
  const handover = getPupHandover(quest, tracker);
  const travelHref =
    handover &&
    !handover.awaitingClaim &&
    !isAnsweredInLesson &&
    userData?.sector !== handover.sector
      ? getTravelHref(handover)
      : undefined;
  // Only the resident at a live post or a placed NPC can accept those replies.
  const isLogbookDialog =
    !travelHref &&
    (!userData?.encounter || (!liveDialog && isFarmLesson(quest))) &&
    activeObjective?.task === "dialog" &&
    !activeObjective.overworldPlacementId;
  useCombatPreload(
    canProgress &&
      !holdsDialogForClaim &&
      !isAnsweredInLesson &&
      isLogbookDialog &&
      activeObjective.nextObjectiveId.some((choice) =>
        quest.content.objectives.some(
          (objective) =>
            (objective.task === "start_battle" || objective.task === "protect_ally") &&
            objective.id ===
              dialogChoiceContentId(choice.nextObjectiveId, activeObjective.id),
        ),
      ),
  );
  // An older reward still waiting, such as an opening level check, leads the entry, so
  // the claim comes before the conversation's next answer and the answer before the
  // objectives already behind the player.
  const isWaitingClaim = (index: number) => {
    const objective = quest.content.objectives[index];
    return (
      !!objective &&
      isObjectiveComplete(tracker, objective).canCollect &&
      isQuestObjectiveAvailable(quest, tracker, index) &&
      rewardPayloads(objective).some(hasReward)
    );
  };
  const leadsWithObjectiveClaim = quest.content.objectives.some((_, index) =>
    isWaitingClaim(index),
  );
  const focusesTutorialClaim =
    userData?.tutorialActive && isTrialsQuest && leadsWithObjectiveClaim && !showScene;
  // Explain hidden dialog choices or reward collection instead of showing no actions at all.
  const routeChange = getQuestRouteChange(userQuest, tracker, userData);
  const awaitsPlayerAction =
    routeChange ||
    (activeObjective?.task === "dialog" && !activeObjective.overworldPlacementId) ||
    (allDone && !userQuest.completed && quest.questType !== "achievement");
  const progressBlockedMessage =
    !canProgress && !isPaused && awaitsPlayerAction
      ? questProgressBlockedMessage(userData?.status)
      : null;
  // The scene shows the current text itself; without it, keep what was said readable.
  const dialogue =
    showScene || (allDone && tierOrDaily && quest.content.postDialogue)
      ? []
      : getSeenQuestDialogue(quest, tracker)
          .filter((entry) => !liveDialog || entry.objectiveId !== activeObjective.id)
          .reverse();
  const latest = dialogue[0];
  const illustratedPatrol =
    showScene && quest.questType === "event" && !!quest.content.postDialogue?.briefing;
  const victory =
    allDone && (latest || illustratedPatrol)
      ? getTerminalVictory(quest, tracker, latest?.objectiveId)
      : undefined;
  const latestDialogue =
    victory && !showScene
      ? { objectiveId: victory.id, text: victory.successDescription?.trim() ?? "" }
      : latest;
  const earlierDialogue = victory ? dialogue : dialogue.slice(1);
  // The prize picker also collects the final win. Keep intermediate claims
  // available and never replace a lesson or an in-world hand-in.
  const combineWinClaim =
    soloCompletion &&
    (isRewardChoiceQuest(quest.content)
      ? quest.questType === "special"
      : soloOverworld || readerEnding) &&
    canProgress &&
    quest.content.objectives.some(
      (step, index) => step.task === "win_quest" && isWaitingClaim(index),
    );
  // Keep the drop chance visible without directing winners to a completed
  // battle's map coordinates. Include only unpaid steps on the earned path.
  const readerPayout = readerEnding
    ? [
        quest.content.reward,
        ...(combineWinClaim
          ? quest.content.objectives.filter((_, index) => isWaitingClaim(index))
          : []),
      ]
        .flatMap((reward) =>
          getRewardArray(reward, { showRequirements: true, countItemUnits: true }),
        )
        .join(", ")
    : undefined;
  const sceneObjective = activeObjective ?? ending;
  const scene = quest.consecutiveObjectives ? sceneObjective : undefined;
  const sceneBackground = scene?.sceneBackground || quest.content.sceneBackground;
  // A trials scene adds to Lemu only whom its objective names, never the quest's cast.
  const characterIds = scene?.sceneCharacters?.length
    ? scene.sceneCharacters
    : isTrialsQuest
      ? []
      : (quest.content.sceneCharacters ?? []);
  const shownText =
    (scene?.description && !liveDialog && scene.description) ||
    victory?.successDescription?.trim() ||
    quest.description;

  // A journal stays open between pages. A field illustration belongs to one stop.
  const opening = quest.content.objectives[0];
  const journal =
    !showScene &&
    isLogbookDialog &&
    !!activeObjective.sceneBackground &&
    quest.questType === "overworld" &&
    quest.consecutiveObjectives &&
    !quest.teamEnabled &&
    !quest.content.postDialogue &&
    opening?.task === "dialog" &&
    opening.liveSpeaker &&
    quest.content.objectives.every(
      (o) =>
        (o.task === "dialog" && !o.overworldPlacementId) ||
        o.task === "win_quest" ||
        o.task === "fail_quest",
    );
  const fieldSceneId = journal
    ? abandonIdentity
    : props.showScene &&
        fieldNotes &&
        quest.questType === "event" &&
        quest.content.postDialogue?.field &&
        (activeObjective?.sceneBackground || activeObjective?.sceneCharacters?.length)
      ? activeObjective.id
      : undefined;
  const [illustratedId, setIllustratedId] = useState<string>();
  const showFieldScene = !!fieldSceneId && illustratedId === fieldSceneId;
  const setOpenJournals = useSetAtom(openActivityJournalsAtom);
  const reading = !!(props.compact && journal && showFieldScene);
  useEffect(() => {
    if (!reading) return;
    setOpenJournals((count) => count + 1);
    return () => setOpenJournals((count) => count - 1);
  }, [reading, setOpenJournals]);

  const { background, assets: gameAssets } = useQuestSceneAssets(
    sceneBackground,
    characterIds,
    !!showScene || showFieldScene,
  );
  // The cast stands in the order the content names it. Lemu is drawn with her current
  // portrait wherever a scene names her, and leads every Academy Trials scene.
  const cast = (gameAssets ?? [])
    .filter((asset) => asset.type === "SCENE_CHARACTER")
    .sort((a, b) => characterIds.indexOf(a.id) - characterIds.indexOf(b.id));
  const characters = isTrialsQuest
    ? [
        IMG_URL_ASSISTANT,
        ...cast
          .filter((asset) => !LEMU_SCENE_CHARACTER_IDS.includes(asset.id))
          .map((asset) => asset.image),
      ]
    : cast.map((asset) =>
        LEMU_SCENE_CHARACTER_IDS.includes(asset.id) ? IMG_URL_ASSISTANT : asset.image,
      );

  // Mutations
  const { checkRewards, isCheckingRewards } = useCheckRewards();
  const lastAchievementAutoClaimKeyRef = useRef<string | null>(null);

  // Membership and the current Kage term have separate clocks. The server
  // checks eligibility and elapsed days again before granting an achievement.
  const joined = userData?.joinedVillageAt;
  const tenure = userData?.tenureStartedAt;
  useRefreshAt(
    quest.questType === "achievement" && !userQuest.completed && !allDone
      ? quest.content.objectives.flatMap((objective) => {
          if (objective.task !== "days_in_village" && objective.task !== "days_as_kage")
            return [];
          const start = objective.task === "days_in_village" ? joined : tenure;
          return start && !isObjectiveComplete(tracker, objective).done
            ? [secondsFromDate(objective.value * DAY_S, start)]
            : [];
        })
      : [],
    refreshUser,
    timeDiff,
    true,
    joined ?? tenure,
  );

  /** Auto-claim achievements when objectives are satisfied.
   * Deduplicate by quest + completion state + history counters so `userData` refetches from
   * `checkRewards` invalidation do not call `checkRewards` again in a tight loop. */
  useEffect(() => {
    if (!allDone) {
      lastAchievementAutoClaimKeyRef.current = null;
      return;
    }

    const eligible =
      quest.questType === "achievement" &&
      !userQuest.completed &&
      allDone &&
      userData?.status === "AWAKE" &&
      !hasLiveMinigameProtection(userData) &&
      !isCheckingRewards;
    if (!eligible) return;

    const dedupeKey = `${quest.id}:${String(allDone)}:${userQuest.completed}:${userQuest.previousCompletes}:${userQuest.previousAttempts}`;
    if (lastAchievementAutoClaimKeyRef.current === dedupeKey) return;
    lastAchievementAutoClaimKeyRef.current = dedupeKey;

    void checkRewards({ questId: quest.id });
  }, [
    allDone,
    checkRewards,
    isCheckingRewards,
    quest.id,
    quest.questType,
    userData?.status,
    userData?.minigameRunId,
    userData?.minigameProtectionUntil,
    userQuest.completed,
    userQuest.previousAttempts,
    userQuest.previousCompletes,
  ]);

  const { mutateAsync: abandon } = api.quests.abandon.useMutation({
    meta: { handlesTransportError: true },
  });
  const isAbandoning = abandonFlight.pending?.identity === abandonIdentity;
  const isAbandoned =
    abandonedIdentity === abandonIdentity ||
    abandonedQuestAttemptTombstones.has(abandonIdentity);
  const abandonBlocked = questAbandonBlockedMessage(
    quest.questType,
    userData ? getContentRole(userData) : "USER",
  );

  const canAbandon =
    !isAbandoned && !props.compact && !!questStartedAt && !abandonBlocked;

  if (!canAbandon && abandonDialogIdentity) setAbandonDialogIdentity(null);

  const abandonCurrentQuest = async () => {
    if (!canAbandon || abandonFlight.current() || !questStartedAt) return;

    const request = { identity: abandonIdentity, revision: prepareUserUpdate() };
    await abandonFlight.run(request, async () => {
      // A parent may reuse this component for another attempt while the request is in flight.
      // The server committed only the captured attempt; never hide or toast for its successor.
      const isCurrentAttempt = () =>
        abandonFlight.owns(request) &&
        activeAbandonIdentityRef.current === request.identity;

      try {
        const data = await abandon({
          id: quest.id,
        });
        if (!isCurrentAttempt()) return;

        showMutationToast(data, { hideSuccess: true });
        if (!data.success) return;

        // Suppress and close before cache work. A failed/stale refresh must not immediately expose
        // a second destructive action for an attempt the server has already closed.
        abandonedQuestAttemptTombstones.add(request.identity);
        setAbandonedIdentity(request.identity);
        setAbandonDialogIdentity(null);
        await Promise.allSettled([
          utils.quests.allianceBuilding.invalidate(),
          updateUser(data, { revision: request.revision }),
        ]);
      } catch (error) {
        if (isCurrentAttempt()) {
          showRetryableErrorToast(
            error,
            "Could not abandon this quest. Check your connection and try again.",
          );
        }
      }
    });
    // A lost response can also have closed the timer or released a legacy contract.
    if (quest.questType === "gathering") await resetFieldSites(utils);
  };

  const showAbandonControl = !isAbandoned && !props.compact && !!questStartedAt;
  const isAbandonDialogOpen = canAbandon && abandonDialogIdentity === abandonIdentity;
  const attemptWarning =
    isAbandonDialogOpen && abandonWarning(userQuest, !!userData?.hasDailyQuota);
  // A fixed climb ends with one claim. Don't bury it under a row for every past fight.
  const objectiveCards = (include: (index: number) => boolean) =>
    !(allDone && climb && climb.cleared === climb.total) &&
    quest.content.objectives?.some((_, index) => include(index)) && (
      <div
        className={cn(
          // Consecutive quests show only their active objective, so it gets the full width.
          props.compact || tierOrDaily || quest.consecutiveObjectives
            ? "grid grid-cols-1 gap-4"
            : OBJECTIVE_GRID,
          showScene ? "px-3 pb-3" : "",
        )}
      >
        <QuestObjectives
          quest={quest}
          tracker={tracker}
          placements={placements}
          checkRewards={() => checkRewards({ questId: quest.id })}
          locked={!canProgress}
          claimWithQuest={combineWinClaim}
          include={include}
          compact={props.compact || briefingNotes}
        />
      </div>
    );
  // Keep the next assignment out of the narrow lesson until the player collects this one.
  const compactClaim = focusesTutorialClaim && props.compact;
  const dialogueSection = latestDialogue?.text && (
    <section aria-label={fieldNotes ? "Field notes" : "Quest dialogue"}>
      <h3 className="font-bold">{fieldNotes ? "Field notes" : "Dialogue"}</h3>
      <QuestDialogueText entry={latestDialogue} />
    </section>
  );
  const otherObjectives =
    !ending?.description?.trim() &&
    objectiveCards((index) => !leadsWithObjectiveClaim || !isWaitingClaim(index));
  // The quest's reward and story. The narrow dock leads with what the player does now,
  // so there they follow the objectives.
  const finalRewards = (
    <Reward
      info={userQuest.quest.content.reward}
      rewardMultiplier={rewardMultiplier}
      pickCount={
        isRewardChoiceQuest(userQuest.quest.content)
          ? getRewardPickCount(userQuest.quest.content)
          : undefined
      }
    />
  );
  const questSummary = !showScene && (
    <>
      {/* Without a title the reward line shares the top row with the abandon button. */}
      <div className={cn("pt-2", hideTitle && showAbandonControl && "pr-10")}>
        {focusesTutorialClaim && !compactClaim ? (
          <details>
            <summary className="cursor-pointer font-semibold">
              Final quest rewards
            </summary>
            {finalRewards}
          </details>
        ) : (
          finalRewards
        )}
        <EventTimer quest={quest} />
      </div>
      <QuestStoryLinks
        key={abandonIdentity}
        briefing={
          !tierOrDaily || quest.content.postDialogue ? quest.description : undefined
        }
        earlierDialogue={earlierDialogue}
      />
    </>
  );
  // A phone-sized scene leaves only a few lines for text over the artwork.
  // Keep the guided dialogue in the same scroll as its answer.
  const lessonDialogue = isTrialsQuest && userData?.tutorialActive && isLogbookDialog;
  const illustration = showScene && (
    <>
      {!isAnsweredInLesson && (isLogbookDialog || scene?.task === "start_battle") && (
        <DialogueVoice line={shownText} />
      )}
      <QuestDialogScene
        background={background}
        characters={characters}
        description={privateReader || lessonDialogue ? undefined : shownText}
      />
      {/* Keep a private reader’s terms on the same scroll as the choices. */}
      {(privateReader || lessonDialogue) && shownText && (
        <div
          data-reading-text
          className={cn("px-3", lessonDialogue && "py-3 text-[14px] leading-snug")}
        >
          {parseHtml(shownText)}
        </div>
      )}
    </>
  );
  const answers = canProgress &&
    !holdsDialogForClaim &&
    !isAnsweredInLesson &&
    isLogbookDialog && (
      // The tutorial ring frames the heading with the answers it names.
      <div id="tutorial-dialog-options" className="w-fit max-w-full">
        <h2
          className={cn(
            "flex items-center pl-2 text-lg font-bold",
            lessonDialogue && !isCheckingRewards && "sr-only",
          )}
        >
          Dialog Options
          {isCheckingRewards && (
            <Loader2
              className="ml-2 inline h-4 w-4 shrink-0 animate-spin"
              aria-label="Loading"
            />
          )}
        </h2>
        <div className="pointer-events-auto flex w-full flex-wrap gap-1 px-2 pb-1">
          {quest.id === TUTORIAL_GENIN_EXAM_QUEST_ID &&
          activeObjective.id === GENIN_QUEST_OBJECTIVES.choose ? (
            <ExamVillageButton
              key={`${abandonIdentity}:${userData?.tutorialActive}:${userData?.sector}`}
              options={activeObjective.nextObjectiveId}
              isPending={isCheckingRewards}
              checkRewards={checkRewards}
            />
          ) : (
            !isCheckingRewards &&
            activeObjective.nextObjectiveId.map((entry, index) => (
              <Button
                key={`${index}-${entry.text}`}
                type="button"
                className={cn(
                  "h-auto max-w-full text-left whitespace-normal",
                  lessonDialogue && "min-h-14 text-[14px]",
                )}
                onClick={() =>
                  checkRewards({
                    questId: quest.id,
                    nextObjectiveId: dialogChoiceContentId(
                      entry.nextObjectiveId,
                      activeObjective.id,
                    ),
                  })
                }
              >
                {entry.text}
              </Button>
            ))
          )}
        </div>
      </div>
    );
  // Only fold the illustrated alternative while the same reply is available at a home post.
  const illustratedLetter =
    fieldNotes &&
    !isPaused &&
    quest.questType === "medical" &&
    illustration &&
    answers ? (
      <>
        {illustration}
        {answers}
      </>
    ) : undefined;
  const journey = userData?.encounter ? encounterJourney(quest, tracker) : undefined;
  const fieldNote = isLogbookDialog && !!userData?.encounter;
  const hasQuestAction =
    (allDone || liveDialog || journey?.isLesson || fieldNote) && !userQuest.completed;
  const claimAfterScene = !props.compact || readerEnding;
  const questAction = hasQuestAction && canProgress && (
    <div className={cn("w-full", showScene ? "p-3" : "", !props.compact && "grow")}>
      {fieldNote ? (
        <Button asChild className="w-full">
          <Link href="/farm" onNavigate={onTravel}>
            Open your farm
          </Link>
        </Button>
      ) : props.onMeet &&
        journey &&
        userData?.status === "AWAKE" &&
        journey.villageSector === userData.sector ? (
        <Button
          className="h-auto min-h-9 w-full text-balance whitespace-normal"
          onClick={() =>
            props.onMeet?.(quest.id, journey.underway ? "resume" : "briefing")
          }
        >
          {journey.label}
        </Button>
      ) : userData?.encounter ? (
        <EncounterTravelButton
          questId={quest.id}
          journey={journey}
          fallback={allDone ? userData.encounter.handIn.label : "Return to the map"}
        />
      ) : (
        <Button
          id="return"
          data-quest-claim=""
          onClick={() => checkRewards({ questId: quest.id })}
          // A claim names every reward, so a long one wraps in a narrow column.
          className="h-auto min-h-9 w-full text-left text-balance whitespace-normal"
        >
          <Gift className="mr-2 h-5 w-5 shrink-0" aria-hidden="true" />
          {isRewardChoiceQuest(quest.content)
            ? "Choose your reward"
            : rewardMultiplier === 1
              ? getRewardClaimLabel(
                  collapseRewards([
                    ...rewardPayloads(quest.content.reward),
                    ...(combineWinClaim || claimsObjectivesTogether(quest)
                      ? quest.content.objectives.flatMap((step, index) =>
                          isWaitingClaim(index) ? rewardPayloads(step) : [],
                        )
                      : []),
                  ]),
                  {
                    countItemUnits:
                      combineWinClaim || quest.questType === "battlepyramid",
                  },
                )
              : "Claim reward"}
        </Button>
      )}
    </div>
  );

  return (
    <Post
      className={cn(!tierOrDaily && "col-span-2", showScene ? "p-0" : "px-3")}
      options={
        <div className="ml-3">
          <div className="mt-2 flex flex-row items-center">
            {showAbandonControl && abandonBlocked && (
              // Explain the missing abandon button instead of leaving players to look for it.
              <Popover>
                <PopoverTrigger asChild>
                  <Button
                    type="button"
                    size="icon"
                    variant="ghost"
                    aria-label={`Why can't I abandon ${quest.name}?`}
                    className="ml-2 h-8 w-8 rounded-full border-2 bg-popover p-1 text-muted-foreground"
                    onClick={(event) => event.stopPropagation()}
                  >
                    <Lock className="h-4 w-4" aria-hidden="true" />
                  </Button>
                </PopoverTrigger>
                <PopoverContent align="end" className="w-64 text-sm">
                  {abandonBlocked}
                </PopoverContent>
              </Popover>
            )}
            {canAbandon && (
              <Button
                type="button"
                size="icon"
                variant="ghost"
                disabled={
                  isAbandoning || (!!userData?.battleId && isManagedQuestRun(quest))
                }
                aria-label={`Abandon ${quest.name}`}
                aria-busy={isAbandoning}
                hoverText={`Abandon ${quest.name}`}
                className="ml-2 h-8 w-8 rounded-full border-2 bg-popover p-1 hover:text-orange-500"
                onClick={(event) => {
                  event.preventDefault();
                  event.stopPropagation();
                  setAbandonDialogIdentity(abandonIdentity);
                }}
              >
                <X className="h-5 w-5" aria-hidden="true" />
              </Button>
            )}
          </div>
          <Modal
            id={`abandon-quest-${quest.id}`}
            title={`Abandon ${quest.name}?`}
            isOpen={isAbandonDialogOpen}
            setIsOpen={(open) =>
              setAbandonDialogIdentity(open ? abandonIdentity : null)
            }
            proceed_label="Abandon quest"
            proceed_loading_label="Abandoning"
            confirmClassName="bg-red-600 text-white hover:bg-red-700"
            isLoading={isAbandoning}
            keepOpenOnAccept
            onAccept={(event) => {
              event.preventDefault();
              void abandonCurrentQuest();
            }}
          >
            <p>
              This permanently ends your current attempt and removes all progress for
              this quest.
            </p>
            {aboveEntryLevel && (
              <p className="font-semibold text-orange-500">
                You are above the entry level for this tower. You cannot restart it at
                your current level.
              </p>
            )}
            {attemptWarning && (
              <p className="font-semibold text-orange-500">{attemptWarning}</p>
            )}
            {!!quest.content.entryItems?.length && (
              <p>Consumed entry items will not be returned.</p>
            )}
          </Modal>
        </div>
      }
    >
      <div
        className="flex h-full flex-col gap-3"
        id={`logbook-entry-${quest.id}`}
        data-spotlight-panel=""
      >
        {belowEntryLevel && !contentPaused && (
          <p role="status" className="p-3 text-orange-500">
            This climb is paused. Reach level {quest.requiredLevel} to continue, or
            abandon the run.
          </p>
        )}
        {contentPaused && (
          <p role="status" className="p-3 text-orange-500">
            {hasQuestContentChanged(userQuest)
              ? aboveEntryLevel
                ? "This Pyramid was edited. You can abandon this run, but you are above the level limit for a new one."
                : "This Pyramid was edited. Abandon this run to start again if you still meet the entry requirements."
              : "This Pyramid is hidden. Your run is paused; you can still abandon it."}
          </p>
        )}
        {quest.teamEnabled && (
          <QuestTeams
            questId={quest.id}
            teamEnabled={quest.teamEnabled}
            maxPlayers={quest.teamMaxPlayers}
          />
        )}
        {!hideTitle && (
          <div className={cn(showScene ? "px-3 pt-3" : "")}>
            <div className={"text-xl font-bold"}>
              {quest.questType === "battlepyramid"
                ? "Battle Pyramid"
                : `Current ${capitalizeFirstLetter(quest.questType)}`}
            </div>
            <div className="font-bold text-sm">{quest.name}</div>
            {climb?.cleared !== undefined && (
              <div>
                {climb.cleared} of {climb.total} floors cleared
              </div>
            )}
          </div>
        )}
        {/* The narrow dock scrolls; its claim leads the entry instead of trailing the objectives. */}
        {focusesTutorialClaim ? objectiveCards(isWaitingClaim) : null}
        {dailyCap !== undefined && (
          <div className="text-muted-foreground text-xs">
            Claim before 00:00 UTC
            {dailyCap > 0 && dailyCap < MAX_PLAYER_LEVEL
              ? ` · through level ${dailyCap}`
              : ""}
          </div>
        )}
        {props.compact
          ? !claimAfterScene && questAction
          : !focusesTutorialClaim && questSummary}
        {(fieldNotes || quest.content.postDialogue?.briefing) && !isPaused && (
          <ResidentVisitButton
            userQuest={userQuest}
            tracker={tracker}
            alternative={illustratedLetter}
            besideAbandon={showScene && hideTitle && showAbandonControl}
            closeUpdate={props.showScene ? onTravel : undefined}
          />
        )}
        {!illustratedLetter && illustration}
        {!compactClaim && dialogueSection}
        {fieldSceneId && (
          <details
            key={fieldSceneId}
            open={showFieldScene}
            onToggle={(e) =>
              setIllustratedId(e.currentTarget.open ? fieldSceneId : undefined)
            }
          >
            <summary className="cursor-pointer font-semibold">
              {journal ? "View illustrations" : "View illustration"}
            </summary>
            {showFieldScene && (
              <QuestDialogScene background={background} characters={characters} />
            )}
          </details>
        )}
        {progressBlockedMessage && (
          <p
            role="status"
            className={cn("font-semibold text-orange-500", showScene ? "px-3" : "")}
          >
            {progressBlockedMessage}
          </p>
        )}
        {readerPayout ? <p className="px-3 text-sm">{readerPayout}</p> : null}
        {!(readerEnding && combineWinClaim && readerPayout) &&
        leadsWithObjectiveClaim &&
        !focusesTutorialClaim
          ? objectiveCards(isWaitingClaim)
          : null}
        {canProgress &&
          !holdsDialogForClaim &&
          !isAnsweredInLesson &&
          ((isLogbookDialog && meeting) || dialogWalk) && (
            <Button
              asChild
              variant="outline"
              className="h-auto min-h-9 w-full text-balance whitespace-normal"
            >
              <Link
                href={
                  dialogWalk
                    ? localWalk
                      ? "/travel"
                      : getTravelHref({ sector: walkSector })
                    : getTravelHref(meeting ?? {})
                }
                onNavigate={() => {
                  if (dialogWalk) focusRoute(quest.id, null, dialogWalk.id);
                  onTravel?.();
                }}
              >
                {dialogWalk
                  ? walkSector === undefined
                    ? "Open travel map"
                    : localWalk
                      ? "Show walking route"
                      : `Travel to sector ${walkSector}`
                  : `${meeting?.label} · Sector ${meeting?.sector}`}
              </Link>
            </Button>
          )}
        {canProgress && travelHref && (
          <Button asChild className="w-full">
            <Link
              href={travelHref}
              onNavigate={() => {
                setConfirmedTravelHref(travelHref);
                onTravel?.();
              }}
            >
              Travel to Wake Island
            </Link>
          </Button>
        )}
        {!illustratedLetter && answers}
        {canProgress &&
          !holdsDialogForClaim &&
          isAnsweredInLesson &&
          isLogbookDialog && (
            <p
              role="status"
              className={cn("font-semibold text-orange-500", showScene ? "px-3" : "")}
            >
              Your tutorial picks this conversation up when you get there.
            </p>
          )}
        {/* Placement-bound dialog: point the player to the NPC instead of showing nothing. */}
        {canProgress &&
          activeObjective?.task === "dialog" &&
          !!activeObjective.overworldPlacementId && (
            <p
              role="status"
              className={cn("font-semibold text-orange-500", showScene ? "px-3" : "")}
            >
              This conversation continues in person: walk up to the NPC on the travel
              map and talk to them to choose your answer.
            </p>
          )}

        {!compactClaim && otherObjectives}
        {canProgress && routeChange && (
          <div className={cn("text-center", showScene && "px-3 pb-3")}>
            <Button
              type="button"
              variant="outline"
              className="w-full"
              disabled={isCheckingRewards}
              onClick={() => checkRewards({ questId: quest.id, changeRoute: true })}
            >
              {routeChange.label}
            </Button>
            <p className="text-sm">{routeChange.description}</p>
          </div>
        )}
        {compactClaim ? (
          <details>
            <summary className="cursor-pointer font-semibold">Quest details</summary>
            {dialogueSection}
            {otherObjectives}
            {questSummary}
          </details>
        ) : props.compact || focusesTutorialClaim ? (
          questSummary
        ) : null}
        {claimAfterScene && questAction}
      </div>
    </Post>
  );
};

/**
 * The quest's briefing and the dialogue before the latest one, each folded behind a link
 * so the objectives stay near the quest name. Earlier dialogue reads oldest first, leading
 * into the current dialogue below it, and scrolls within a capped height so a long quest
 * keeps its card short.
 */
const QuestStoryLinks: React.FC<{
  briefing?: string | null;
  /** Dialogue before the latest, newest first. */
  earlierDialogue: QuestDialogueEntry[];
}> = ({ briefing, earlierDialogue }) => {
  const [isBriefingOpen, setIsBriefingOpen] = useState(false);
  const [isDialogueOpen, setIsDialogueOpen] = useState(false);
  const dialogueId = useId();
  if (!briefing && earlierDialogue.length === 0) return null;
  return (
    <div className="@container space-y-2">
      <div className="flex flex-wrap gap-x-4">
        {briefing && (
          <Button
            type="button"
            variant="link"
            className="text-link h-auto p-0"
            aria-expanded={isBriefingOpen}
            onClick={() => setIsBriefingOpen((open) => !open)}
          >
            {isBriefingOpen ? "Hide briefing" : "Read briefing"}
          </Button>
        )}
        {earlierDialogue.length > 0 && (
          <Button
            type="button"
            variant="link"
            className="text-link h-auto p-0"
            aria-expanded={isDialogueOpen}
            aria-controls={dialogueId}
            onClick={() => setIsDialogueOpen((open) => !open)}
          >
            {isDialogueOpen
              ? "Hide dialogue"
              : `Show dialogue (${earlierDialogue.length})`}
          </Button>
        )}
      </div>
      {isBriefingOpen && briefing && <div data-reading-text>{parseHtml(briefing)}</div>}
      {isDialogueOpen && (
        // One readable column in the classic 650px centre, two where a wide layout has 768px.
        <section
          id={dialogueId}
          aria-label="Earlier quest dialogue"
          // biome-ignore lint/a11y/noNoninteractiveTabindex: Browsers that leave scroll containers out of the tab order (Safari) would otherwise keep the clipped entries out of keyboard reach.
          tabIndex={0}
          className="grid max-h-96 grid-cols-1 gap-3 overflow-y-auto overscroll-contain rounded-md border p-2 @5xl:grid-cols-2"
        >
          {[...earlierDialogue].reverse().map((entry) => (
            <QuestDialogueText key={entry.objectiveId} entry={entry} />
          ))}
        </section>
      )}
    </div>
  );
};

/** Select the saved encounter before travelling, even when several routes share a map. */
export const EncounterTravelButton: React.FC<{
  questId: string;
  journey: ReturnType<typeof encounterJourney>;
  fallback: string;
}> = ({ questId, journey, fallback }) => {
  const focus = useSetAtom(selectMissionAtom);
  const onFoot = useActiveLayout() === "sector" && journey?.onFoot;
  const onTravel = useContext(ObjectiveTravelContext);
  return (
    <Button asChild className="h-auto min-h-9 w-full text-balance whitespace-normal">
      <Link
        href={onFoot ? "/travel" : getTravelHref(journey?.destination ?? {})}
        onNavigate={() => {
          focus(questId, onFoot ? "resume" : null);
          onTravel?.();
        }}
      >
        {journey?.label ?? fallback}
      </Link>
    </Button>
  );
};

/**
 * Lays out objective cards in as many columns as keep each card's title and goal bar on
 * their own lines; a lone card takes the full width.
 */
export const OBJECTIVE_GRID =
  "grid gap-4 grid-cols-[repeat(auto-fit,minmax(min(100%,20rem),1fr))]";

/** A quest's objective cards, hiding those not yet relevant. Callers own the grid around them. */
export const QuestObjectives: React.FC<{
  placements?: ReturnType<typeof useQuestPlacements>;
  quest: UserQuest["quest"];
  tracker: QuestTrackerType;
  checkRewards: () => void;
  /** The parent collects the terminal objective through its own claim button. */
  claimWithQuest?: boolean;
  /** Gray out every objective, for a player who cannot progress right now. */
  locked?: boolean;
  /** The objectives, by index, this part of the entry shows; all by default. */
  include?: (index: number) => boolean;
  /** The narrow dock: finished objectives with nothing to claim take one line. */
  compact?: boolean;
}> = ({
  quest,
  tracker,
  checkRewards,
  locked,
  include,
  compact,
  claimWithQuest,
  placements,
}) => {
  const allDone = isQuestComplete(quest, tracker);
  const activeObjective = getActiveObjective(quest, tracker);
  return quest.content.objectives.map((objective, i) => {
    if (include && !include(i)) return null;
    const status = tracker.goals.find((g) => g.id === objective.id);
    return (
      <Objective
        compact={compact}
        objective={objective}
        placementSector={
          placements?.find((p) => p.npcPlacementId === objective.overworldPlacementId)
            ?.sector
        }
        tracker={tracker}
        questType={quest.questType}
        acceptsQuickPvp={acceptsQuickPvp(quest)}
        claimWithQuest={
          allDone &&
          (claimsObjectivesTogether(quest) ||
            (claimWithQuest &&
              (quest.questType !== "special" || objective.task === "win_quest")))
        }
        checkRewards={checkRewards}
        key={objective.id}
        titlePrefix={quest.consecutiveObjectives ? "Objective: " : `${i + 1}. `}
        grayedOut={locked || !isQuestObjectiveAvailable(quest, tracker, i)}
        hideIfNoRewards={
          objective.task === "dialog" ||
          (activeObjective && objective.id !== activeObjective.id) ||
          (allDone && !status?.done)
        }
      />
    );
  });
};

/** Abandoning closes this run. A counted lifetime attempt stays used. */
function abandonWarning(
  { quest, previousAttempts }: UserQuest,
  hasDailyQuota: boolean,
) {
  if (hasDailyQuota) return "This attempt still counts toward your daily limit.";
  if (!QuestTypesWithMaxAttempts.includes(quest.questType)) return null;
  if (
    !previousAttempts ||
    quest.retryDelay !== "none" ||
    quest.maxAttempts === QUEST_LIMIT_UNLIMITED
  )
    return null;
  return hasQuestAttemptsLeft({ ...quest, previousAttempts })
    ? "This attempt still counts toward your attempt limit."
    : "This is your last attempt. If you abandon it, you cannot take this quest again.";
}

/** These entries show a single claim that includes unpaid steps at completion. */
const claimsObjectivesTogether = (quest: UserQuest["quest"]) =>
  quest.questType === "tier" || quest.questType === "battlepyramid";

/** One part of a quest's dialogue and the player's answer to it. */
const QuestDialogueText: React.FC<{ entry: QuestDialogueEntry }> = ({ entry }) => (
  <div className="min-w-0 border-l-4 pl-2 break-words">
    <div data-reading-text>{parseHtml(entry.text)}</div>
    {entry.answer && (
      <p className="text-muted-foreground mt-1 italic">You: {entry.answer}</p>
    )}
  </div>
);

/** The "Quest Update" dialog for a quest whose objective just changed on the map or in battle. */
export const QuestUpdateModal: React.FC<{
  questId: string;
  onClose: () => void;
  battleWon?: boolean;
}> = ({ questId, onClose, battleWon }) => {
  const { data: userData } = useRequiredUserDataSelector(selectQuestProgress);
  const pulseDock = useSetAtom(storyDockPulseAtom);
  const userQuest = userData?.userQuests?.find((q) => q.questId === questId);
  const tracker =
    userQuest?.quest.questType === "battlepyramid"
      ? getPyramidRunTracker(userQuest, userData?.questData)
      : userData?.questData?.find((q) => q.id === questId);
  // The dock tracks the main chapter. A side case can leave its next letter
  // beside the battle rewards without covering them or interrupting a rematch.
  const isLead = isLeadQuest(questId);
  const inlineLetter =
    battleWon && isLead && userQuest && hasFieldNotes(userQuest.quest);
  const pulseOnly = !inlineLetter && (!!getChapterForQuest(questId) || isLead);
  useEffect(() => {
    if (!pulseOnly) return;
    pulseDock((count) => count + 1);
    onClose();
  }, [pulseOnly, questId]);
  if (!userQuest || !tracker || pulseOnly) return null;
  if (inlineLetter)
    return (
      <ResidentVisitButton userQuest={userQuest} tracker={tracker} withQuestName />
    );
  return (
    <Modal
      isOpen
      setIsOpen={(open) => {
        if (!open) onClose();
      }}
      title="Quest Update"
    >
      <ObjectiveTravelContext value={onClose}>
        <LogbookEntry
          userQuest={userQuest}
          tracker={tracker}
          showScene={true}
          hideTitle={false}
        />
      </ObjectiveTravelContext>
    </Modal>
  );
};

/** A timed field pickup outlives the logbook card. Keep its one completion owner across layouts. */
export function CollectionWatcher() {
  const { data: pickup, timeDiff } = useUserDataSelector(timedPickup);
  return pickup ? (
    <PickupDeadline key={pickup.deadline} {...pickup} timeDiff={timeDiff} />
  ) : null;
}

function PickupDeadline({
  questId,
  started,
  deadline,
  timeDiff,
}: {
  questId: string;
  started: string;
  deadline: string;
  timeDiff: number;
}) {
  const { checkRewards } = useCheckRewards(true);
  useRefreshAt(
    [deadline],
    () => checkRewards({ questId }),
    timeDiff,
    true,
    new Date(started),
  );
  return null;
}

/**
 * Checks rewards and reconciles their caches.
 * @returns The checkRewards mutation.
 */
export const useCheckRewards = (automatic = false) => {
  const { prepareUserUpdate, updateUser } = useUserInfo();
  const openRewardChoice = useOpenRewardChoice();
  const {
    prepareQuestRewardUpdate,
    updateQuestRewards,
    isCheckingQuest,
    recoverQuestSupplies,
  } = useQuestRewardCacheUpdate();

  // Tutorial step
  const { currentStep, lessonStep, completeTutorialAction } = useTutorialStep();

  // Mutations
  const { mutate: requestRewards, isPending: isCheckingRewards } =
    api.quests.checkRewards.useMutation({
      meta: { handlesTransportError: automatic },
      onMutate: (input) => ({
        userRevision: prepareUserUpdate(),
        quests: prepareQuestRewardUpdate(
          input?.questId,
          lessonStep?.afterFight?.returnScene &&
            lessonStep.relatedValue === input?.questId &&
            typeof lessonStep.objectiveId === "string" &&
            isWorldFrame()
            ? lessonStep.objectiveId
            : undefined,
        ),
      }),
      onError: async (_error, _input, context) => {
        if (context?.quests.farm || context?.quests.gathering)
          await Promise.allSettled([
            updateUser(undefined, { revision: context.userRevision }),
            recoverQuestSupplies(context.quests),
          ]);
      },
      onSuccess: async (data, variables, context) => {
        if (data.success)
          trackConversion("tutorial_complete", data.tutorialCompletionId);
        // If a failure, show a toast
        if (!data.success && "message" in data) {
          showMutationToast({ success: data.success, message: data.message });
        }
        if (data.success && data.retryHint) {
          showMutationToast({
            success: true,
            title: "Try again",
            message: data.retryHint,
            id: `quest-retry-${variables.questId}`,
          });
        }
        // Apply claimed progress before releasing the loader or opening the reward picker.
        const profileApplied = await updateUser(data, {
          revision: context?.userRevision,
          delta: data.userDelta,
        });
        // A finished "choose" quest (or one blocked by an earlier unpicked offer) opens the picker
        if (data.rewardChoicePending) {
          void openRewardChoice();
        }
        // If there is a userQuest, show the rewards
        if (data.userQuest && data.rewards) {
          const { rewards, userQuest, resolved, failed } = data;
          // The instructor delivers the story in person. Keep the receipt and
          // any other notices, including reward choices and failures.
          const spoken = !failed && !resolved && context?.quests?.spoken;
          const notifications = [
            ...(data.notifications ?? []).filter((line) => line !== spoken),
            ...(data.actionNotice ? [data.actionNotice] : []),
          ];
          const badges = data.badges ?? [];
          const quest = userQuest.quest;
          const showToast =
            failed ||
            notifications.length > 0 ||
            (resolved && quest.successDescription) ||
            hasAnyRewardValue(rewards);
          // Show toast
          const message = failed
            ? quest.name
            : resolved
              ? `Finished: ${quest.name}`
              : `Reward from ${quest.name}`;
          if (resolved || showToast)
            showRewardToast(
              notifications,
              rewards,
              message,
              resolved,
              { ...quest, failed },
              badges,
            );
        }
        if (data.success && !(data.userQuest && data.rewards))
          showActionReadinessToast(data);
        // A mounted farm needs the new stack before the next field action.
        const refreshed = Promise.allSettled([
          updateQuestRewards(data, context.quests, profileApplied),
        ]);
        if (context.quests?.farm) await refreshed;
        // A dialog lesson moves on once the server has accepted the answer; a refused one
        // keeps the step and its answer buttons for another try. The next lesson's
        // highlight finds its target once the lists refresh.
        if (
          data.success &&
          variables?.nextObjectiveId &&
          currentStep?.relatedValue === variables.questId
        ) {
          await completeTutorialAction("questDialog");
        }
      },
    });

  const checkRewards: typeof requestRewards = (input, options) => {
    // Resident replies hold their own single-flight lock until onSettled.
    if (options || !isCheckingQuest(input.questId)) requestRewards(input, options);
  };
  return { checkRewards, isCheckingRewards };
};

/** Quest progress fields shared by the logbook views. */
const selectQuestProgress = (user: NonNullable<UserWithRelations>) => ({
  userQuests: user.userQuests,
  questData: user.questData,
});

/** Where a scene character stands: one on the left, a cast spread from edge to edge. */
const getSceneCharacterLeft = (index: number, count: number) =>
  count > 1 ? `${(index * 60) / (count - 1)}%` : undefined;
