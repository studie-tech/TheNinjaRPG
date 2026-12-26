"use client";

import { sendGTMEvent } from "@next/third-parties/google";
import {
  Check,
  ChevronDown,
  DoorOpen,
  Eye,
  Fingerprint,
  Flame,
  Handshake,
  Info,
  ListPlus,
  Loader2,
  Medal,
  Moon,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  Star,
  Swords,
  Timer,
  UserRoundCheck,
  XCircle,
  Zap,
} from "lucide-react";
import {
  type Dispatch,
  type SetStateAction,
  startTransition,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import type { RouterOutputs } from "@/app/_trpc/client";
import { api } from "@/app/_trpc/client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { NumberInput } from "@/components/ui/number-input";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Tabs, TabsContent } from "@/components/ui/tabs";
import type {
  CombatStatName,
  MasteryQueueKind,
  TimedMasteryName,
  TrainingSpeed,
} from "@/drizzle/constants";
import {
  AWAY_TRAINING_EFFICIENCY,
  AWAY_TRAINING_SPEEDS,
  BasicElementName,
  CombatStatNames,
  ELEMENTAL_MASTERY_BOOST,
  ELEMENTAL_MASTERY_CAP,
  ELITE_JONIN_JUTSU_TRAIN_TIME_MULTIPLIER,
  IMG_TRAIN_BUKI_DEF,
  IMG_TRAIN_BUKI_OFF,
  IMG_TRAIN_GEN_DEF,
  IMG_TRAIN_GEN_OFF,
  IMG_TRAIN_INTELLIGENCE,
  IMG_TRAIN_NIN_DEF,
  IMG_TRAIN_NIN_OFF,
  IMG_TRAIN_SPEED,
  IMG_TRAIN_STRENGTH,
  IMG_TRAIN_TAI_DEF,
  IMG_TRAIN_TAI_OFF,
  IMG_TRAIN_WILLPOWER,
  JUTSU_LEVEL_CAP,
  MASTERY_QUEUE_KIND_LABELS,
  MASTERY_RANK_CAPS,
  MAX_DAILY_TRAININGS,
  MAX_JUTSU_TRAIN_TIME_MS,
  MasteryNames,
  SENSEI_JUTSU_TRAINING_BOOST_PERC,
  SENSEI_REQUIRED_RANK,
  SENSEI_STUDENT_RYO_PER_MISSION,
  STATS_PER_ENERGY,
  STEALTH_SENSORY_CAP,
  STEALTH_TRAIN_GAIN_PER_MINUTE,
  TOTAL_MASTERY_CAP,
  TRAINING_CAPTCHA_SOLVED_GRACE_MINUTES,
  TrainingSpeeds,
  TUTORIAL_JUTSU_ID,
} from "@/drizzle/constants";
import type { Jutsu } from "@/drizzle/schema";
import { useTutorialStep } from "@/hooks/tutorial";
import { useJutsuLoadoutCacheUpdate } from "@/hooks/useJutsuLoadoutCacheUpdate";
import { useJutsuTrainingCacheUpdate } from "@/hooks/useJutsuTrainingCacheUpdate";
import { useMasteryTrainingQueue } from "@/hooks/useMasteryTrainingQueue";
import { useMutationFeedback } from "@/hooks/useMutationFeedback";
import { useRefreshAt } from "@/hooks/useRefreshAt";
import { useStatTrainingCacheUpdate } from "@/hooks/useStatTrainingCacheUpdate";
import { ActionSelector } from "@/layout/CombatActions";
import Confirm from "@/layout/Confirm";
import ContentBox from "@/layout/ContentBox";
import Countdown from "@/layout/Countdown";
import { CovertStatCard } from "@/layout/CovertStatCard";
import { getElementImg } from "@/layout/ElementImage";
import { EnergyMeter } from "@/layout/EnergyMeter";
import {
  EnergyTrainingQueue,
  useEnergyTrainingQueue,
} from "@/layout/EnergyTrainingQueue";
import { FeedbackAlert } from "@/layout/FeedbackAlert";
import Image from "@/layout/Image";
import ItemWithEffects from "@/layout/ItemWithEffects";
import JutsuFiltering, {
  getFilter,
  JutsuStatQuickFilters,
  useFiltering,
} from "@/layout/JutsuFiltering";
import Link from "@/layout/Link";
import Loader from "@/layout/Loader";
import { MasteryTrainingQueue } from "@/layout/MasteryTrainingQueue";
import Modal from "@/layout/Modal";
import NavTabs from "@/layout/NavTabs";
import { usePageArt } from "@/layout/PageArt";
import { LazyPublicUser } from "@/layout/publicUser/LazyPublicUser";
import QuestPicker from "@/layout/QuestPicker";
import { TimedQueue } from "@/layout/TimedQueue";
import { UserAvatarTile } from "@/layout/UserAvatarTile";
import UserRequestSystem from "@/layout/UserRequestSystem";
import UserSearchSelect from "@/layout/UserSearchSelect";
import { showActionReadinessToast } from "@/libs/actionFeedback";
import {
  actionPrerequisiteUser,
  actionStatusMessage,
  canAttemptAwakeAction,
} from "@/libs/actionReadiness";
import { showTrainingCapcha } from "@/libs/captcha";
import { providedElements } from "@/libs/elementalMastery";
import {
  canTrainJutsu,
  canUseJutsu,
  checkJutsuBloodline,
  checkJutsuRank,
  checkJutsuVillage,
  isJutsuTrainToLearnRestricted,
} from "@/libs/jutsuRequirements";
import { effectiveMasteries } from "@/libs/mastery";
import { getMasteryRank, masteryTotal } from "@/libs/masteryProgression";
import { useInfinitePagination } from "@/libs/pagination";
import {
  type AwayTraining,
  getAwayTraining,
  getEnergyQueue,
  getMasteryQueue,
} from "@/libs/queue";
import { availableRanks, hasRequiredRank } from "@/libs/rank";
import { trainingEnergyNow } from "@/libs/regeneration";
import { cn } from "@/libs/shadui";
import { getStealthStatus } from "@/libs/stealth";
import { showMutationToast } from "@/libs/toast";
import {
  calcJutsuTrainCost,
  calcJutsuTrainTime,
  estimateAwayTraining,
  findJutsuInTraining,
  getMasteryTrainingState,
  getTrainingSections,
  isJutsuInTraining,
  isStatTrainingCapped,
  masteryTrainingBlockMessage,
  masteryTrainingGainRoom,
  queuedMasteryStartBlockMessage,
  statTrainingBlockMessage,
  trainEfficiency,
  trainingEnergyMessage,
} from "@/libs/train";
import { isJutsuAheadOfLesson, isTutorialJutsuPickStep } from "@/libs/tutorial";
import type { UserWithRelations } from "@/routers/profile";
import { isInArray } from "@/utils/array";
import { getQueueTotalCapacity, getQueueWaitingSlots } from "@/utils/paypal";
import { useUserPicker } from "@/utils/search";
import { safeLocalStorageSetItem } from "@/utils/storage";
import { capitalizeFirstLetter, formatAmount } from "@/utils/string";
import { getTimeLeftStr } from "@/utils/time";
import { useRequiredUserInfo, useRequireInVillage } from "@/utils/UserContext";
import type { BaseServerResponse } from "@/validators/base";

/** Where the last visited training section is remembered for a player. */
const trainingTabStorageKey = (userId: string) => `trainingTab:${userId}`;

/** The active away training session on the server-synced clock, if one is still running. */
const getActiveAwayTraining = (
  user: NonNullable<UserWithRelations>,
  timeDiff: number,
) => {
  const session = getAwayTraining(user);
  return session && session.finishesAt.getTime() > Date.now() - timeDiff
    ? session
    : undefined;
};

/** Render the traininggrounds screen independently of its route adapter. */
export function TrainingScreen() {
  // Ensure user is in village
  const { userData, timeDiff, access } = useRequireInVillage("/traininggrounds");
  // Null until NavTabs restores the last visited section (or falls back to the first).
  const [section, setSection] = useState<string | null>(null);
  // Links such as a story objective's "Find a sensei" open a section by name.
  useEffect(() => {
    const linked = new URLSearchParams(window.location.search).get("section");
    if (linked) setSection(linked);
  }, []);
  const { data: sidebarTimers } = api.profile.getSidebarTimers.useQuery(undefined, {
    enabled: !!userData && access,
  });

  // While loading userdata
  if (!userData) return <Loader explanation="Loading userdata" />;
  if (!access) return <Loader explanation="Accessing Training Grounds" />;

  // Show sensei component
  const showSenseiSystem =
    userData.rank === "GENIN" || hasRequiredRank(userData.rank, SENSEI_REQUIRED_RANK);
  const energyQueueLength = getEnergyQueue(userData).length;
  const hasActiveAwayTraining = Boolean(getActiveAwayTraining(userData, timeDiff));
  const trainingSections = getTrainingSections(showSenseiSystem);

  const activeSection = section;

  // Every user-driven section change is remembered, including Radix keyboard navigation,
  // which bypasses the NavTabs click handler.
  const sectionStorageKey = trainingTabStorageKey(userData.userId);
  const selectSection = (value: string) => {
    safeLocalStorageSetItem(sectionStorageKey, value);
    startTransition(() => setSection(value));
  };

  return (
    <Tabs value={activeSection ?? ""} onValueChange={selectSection}>
      <ContentBox
        title="Training Grounds"
        subtitle="Choose a training activity"
        defaultBackHref="/village"
      >
        <div className="overflow-x-auto overflow-y-hidden">
          <div className="mx-auto w-max min-w-full">
            <NavTabs
              id={sectionStorageKey}
              accessibleTabs
              label="Training activities"
              current={activeSection}
              onChange={setSection}
              options={trainingSections.options}
              // The open tab is not the next thing to press, so tutorial rings skip it.
              itemId={(option) =>
                option === activeSection ? undefined : `tutorial-${option}`
              }
              aliases={trainingSections.aliases}
              counts={{
                Stats: energyQueueLength + (hasActiveAwayTraining ? 1 : 0),
                Masteries:
                  getMasteryQueue(userData).length +
                  (userData.currentlyTrainingMastery ? 1 : 0),
                Elements:
                  getMasteryQueue(userData, "ELEMENT").length +
                  (userData.currentlyTrainingElement ? 1 : 0),
                Jutsu:
                  (sidebarTimers?.jutsuQueue.count ?? 0) +
                  (sidebarTimers?.jutsuTraining &&
                  isJutsuInTraining(sidebarTimers.jutsuTraining, Date.now() - timeDiff)
                    ? 1
                    : 0),
              }}
              countLabel="in queue"
              iconOnlyOptions={trainingSections.options}
              labelClassName={(option) =>
                option === activeSection ? "not-sr-only" : "sm:not-sr-only"
              }
              icons={{
                Stats: <Swords aria-hidden="true" className="h-4 w-4" />,
                Masteries: <Medal aria-hidden="true" className="h-4 w-4" />,
                Elements: <Flame aria-hidden="true" className="h-4 w-4" />,
                Jutsu: <Zap aria-hidden="true" className="h-4 w-4" />,
                [trainingSections.covertSection]: (
                  <Eye aria-hidden="true" className="h-4 w-4" />
                ),
              }}
              className="min-h-11 whitespace-nowrap px-3 py-2.5 text-sm sm:text-base"
            />
          </div>
        </div>
      </ContentBox>
      <TabsContent value={activeSection ?? ""} className="mt-0">
        {(activeSection === "Stats" ||
          activeSection === "Masteries" ||
          activeSection === "Elements") && (
          <StatsTraining
            userData={userData}
            timeDiff={timeDiff}
            section={activeSection}
          />
        )}
        {activeSection === "Jutsu" && (
          <JutsuTraining userData={userData} timeDiff={timeDiff} />
        )}
        {activeSection === trainingSections.covertSection && (
          <>
            <CovertTraining userData={userData} timeDiff={timeDiff} />
            {showSenseiSystem && <SenseiSystem userData={userData} />}
          </>
        )}
      </TabsContent>
    </Tabs>
  );
}

// Favorites live on the ranked loadout, whose cleanup drops jutsu ranked cannot use
const isRankedFavoritable = (j: Jutsu) =>
  !j.requiredSkillId && j.battleUsageType !== "PVE" && !j.villageId;

interface TrainingProps {
  userData: NonNullable<UserWithRelations>;
  timeDiff: number;
}

/** Component for sensei system */
const SenseiSystem: React.FC<Pick<TrainingProps, "userData">> = (props) => {
  const { prepareUserUpdate, updateUser } = useRequiredUserInfo();
  // Settings
  const { userData } = props;

  // tRPC useUtils
  const utils = api.useUtils();

  // User search
  const maxUsers = 1;
  const { methods: userSearchMethods, user: targetUser } = useUserPicker(maxUsers);

  // Queries
  const { data: students, isFetching } = api.sensei.getStudents.useQuery(
    { userId: userData.userId },
    { enabled: hasRequiredRank(userData.rank, SENSEI_REQUIRED_RANK) },
  );

  const { data: requests } = api.sensei.getRequests.useQuery(undefined, {
    staleTime: 5000,
  });

  /** Report a sensei request change and refresh the open requests. */
  const onRequestChange = async (data: BaseServerResponse) => {
    showMutationToast(data, { hideSuccess: true });
    if (data.success) await utils.sensei.getRequests.invalidate();
  };

  // Mutations
  const { mutate: remove, isPending: isRemoving } =
    api.sensei.removeStudent.useMutation({
      onSuccess: async (data) => {
        showMutationToast(data, { hideSuccess: true });
        if (data.success) {
          await Promise.all([
            utils.sensei.getRequests.invalidate(),
            utils.sensei.getStudents.invalidate(),
          ]);
        }
      },
    });

  const { mutate: create, isPending: isCreating } =
    api.sensei.createRequest.useMutation({ onSuccess: onRequestChange });

  const { mutate: accept, isPending: isAccepting } =
    api.sensei.acceptRequest.useMutation({
      onMutate: prepareUserUpdate,
      onSuccess: async (data, _variables, revision) => {
        showMutationToast(data, { hideSuccess: true });
        if (data.success) {
          await Promise.all([
            updateUser(data, { revision }),
            utils.sensei.getRequests.invalidate(),
            utils.sensei.getStudents.invalidate(),
          ]);
        }
      },
    });

  const { mutate: reject, isPending: isRejecting } =
    api.sensei.rejectRequest.useMutation({ onSuccess: onRequestChange });

  const { mutate: cancel, isPending: isCancelling } =
    api.sensei.cancelRequest.useMutation({ onSuccess: onRequestChange });

  const { mutate: leaveSensei, isPending: isLeaving } =
    api.sensei.leaveSensei.useMutation({
      onMutate: prepareUserUpdate,
      onSuccess: async (data, _variables, revision) => {
        showMutationToast(data, { hideSuccess: true });
        if (data.success) {
          await updateUser(data, { revision });
        }
      },
    });

  // Derived features
  const isPending =
    isFetching ||
    isCreating ||
    isLeaving ||
    isAccepting ||
    isRejecting ||
    isCancelling ||
    isRemoving;
  const canSensei = hasRequiredRank(userData.rank, SENSEI_REQUIRED_RANK);
  const message = canSensei
    ? "Search for Genin to take in as students."
    : "Search for Jonin to be your sensei. ";
  const reward = canSensei
    ? `You receive ${SENSEI_STUDENT_RYO_PER_MISSION} ryo (more with PvP boosts) every time a student completes a mission.`
    : `Jutsu training will be sped up by ${SENSEI_JUTSU_TRAINING_BOOST_PERC}%.`;
  const showRequestSystem = canSensei || !userData.senseiId;
  const showSensei = userData.rank === "GENIN" && userData.senseiId;
  const showStudents = canSensei && students && students.length > 0;

  // Render
  return (
    <div className="relative">
      <div inert={isPending}>
        {/* Show Students */}
        {showStudents && (
          <ContentBox
            title="Students"
            subtitle={`Past and present`}
            initialBreak={true}
          >
            <div className="grid grid-cols-2 sm:grid-cols-4 md:grid-cols-5">
              {students.map((user) => (
                <div className="relative" key={user.userId}>
                  <UserAvatarTile user={user} className="text-center" />
                  {user.rank === "GENIN" && (
                    <Confirm
                      title="Remove Student"
                      triggerLabel={`Remove ${user.username} as your student`}
                      triggerClassName="absolute top-[3%] right-[13%] rounded-full"
                      button={
                        <XCircle className="h-9 w-9 rounded-full bg-slate-300 p-1 text-slate-900 hover:text-orange-500" />
                      }
                      tone="destructive"
                      proceed_label="Remove student"
                      proceed_loading_label="Removing"
                      isLoading={isRemoving}
                      onAccept={(e) => {
                        e.preventDefault();
                        remove({ studentId: user.userId });
                      }}
                    >
                      Remove {user.username} as your student? This ends your sensei
                      relationship with them.
                    </Confirm>
                  )}
                </div>
              ))}
            </div>
          </ContentBox>
        )}
        {/* Show Sensei */}
        {showSensei && (
          <div className="flex flex-col gap-2">
            <LazyPublicUser initialBreak userId={showSensei} title="Your Sensei" />
            <Button onClick={() => leaveSensei()}>
              <DoorOpen className="mr-2 h-6 w-6" />
              Leave Sensei
            </Button>
          </div>
        )}
        {/* Show Requests */}
        {showRequestSystem && (
          <ContentBox
            title="Sensei"
            subtitle="Requests from and to"
            initialBreak={true}
            padding={false}
          >
            <div className="p-3">
              <p className="pb-2">{message}</p>
              <p className="pb-2">{reward}</p>
              <UserSearchSelect
                useFormMethods={userSearchMethods}
                showYourself={false}
                showAi={false}
                inline={true}
                maxUsers={maxUsers}
              />
              {targetUser && (
                <Button
                  id="send"
                  className="mt-2 w-full"
                  onClick={() => create({ targetId: targetUser.userId })}
                >
                  <Handshake className="mr-2 h-5 w-5" />
                  Send Request
                </Button>
              )}
            </div>
            {requests && requests.length > 0 && (
              <UserRequestSystem
                isLoading={isAccepting || isRejecting || isCancelling}
                requests={requests}
                userId={userData.userId}
                onAccept={accept}
                onReject={reject}
                onCancel={cancel}
              />
            )}
          </ContentBox>
        )}
      </div>
      {/* Overlay rather than replace the sections, so nothing around them moves */}
      {isPending && (
        <div className="absolute inset-0 z-30 flex items-center justify-center bg-slate-950/10 backdrop-blur-sm">
          <Loader explanation="Processing..." />
        </div>
      )}
    </div>
  );
};

/** Active countdown/stop card or collapsed setup disclosure for timed away stat training. */
function AwayTrainingPanel({
  user,
  available,
  active,
  pending,
  change,
  timeDiff,
}: {
  user: NonNullable<UserWithRelations>;
  available: number;
  active?: AwayTraining;
  pending: boolean;
  change: (input: Pick<AwayTraining, "speed" | "stat"> | { stop: Date }) => void;
  timeDiff: number;
}) {
  const [speed, setSpeed] = useState<AwayTraining["speed"]>("4hrs");
  const [picked, setPicked] = useState<CombatStatName>();
  const stat =
    (picked && !isStatTrainingCapped(user, picked) ? picked : undefined) ??
    CombatStatNames.find((s) => !isStatTrainingCapped(user, s));

  const utils = api.useUtils();
  if (active)
    return (
      <div className="bg-card text-card-foreground mt-3 flex flex-wrap items-center gap-2 rounded-md border border-violet-500/30 p-3">
        <Moon className="size-5 text-violet-600 dark:text-violet-400" />
        <div className="flex-1">
          <strong>Away training · {getTrainingLabel(active.stat)}</strong>
          <div className="text-muted-foreground text-sm">
            <Countdown
              targetDate={active.finishesAt}
              timeDiff={timeDiff}
              onFinish={() => void utils.profile.getUser.invalidate()}
            />{" "}
            · {AWAY_TRAINING_EFFICIENCY[active.speed] * 100}% efficiency
          </div>
        </div>
        <Button
          variant="outline"
          size="sm"
          disabled={pending}
          onClick={() => change({ stop: active.startsAt })}
        >
          Stop
        </Button>
      </div>
    );
  if (!stat) return null;
  const queue = getEnergyQueue(user);
  const options = AWAY_TRAINING_SPEEDS.map((duration) => ({
    duration,
    gain: estimateAwayTraining(user, available, queue, duration),
  }));
  const noGain = options.find((option) => option.duration === speed)?.gain === 0;
  return (
    <details className="group/away bg-card text-card-foreground mt-3 rounded-md border border-violet-500/30">
      <summary className="flex cursor-pointer list-none items-center gap-2 p-3 font-semibold [&::-webkit-details-marker]:hidden">
        <Moon className="size-5 text-violet-600 dark:text-violet-400" />
        Train while away
        <span className="text-muted-foreground ml-auto text-sm font-normal">
          4 or 8 hours
        </span>
        <ChevronDown className="size-4 group-open/away:rotate-180" />
      </summary>
      <div className="space-y-3 px-3 pb-3">
        <p className="text-sm">
          The timer starts now. Once your queue is empty and Energy is full, spare
          recovery trains your stat without draining the bar.
        </p>
        <div className="flex items-center justify-between gap-2">
          <Select
            value={stat}
            onValueChange={(s) => {
              if (isInArray(s, CombatStatNames)) setPicked(s);
            }}
          >
            <SelectTrigger aria-label="Away training stat" className="w-1/2">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {CombatStatNames.map((s) => (
                <SelectItem key={s} value={s} disabled={isStatTrainingCapped(user, s)}>
                  {getTrainingLabel(s)}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <Popover>
            <PopoverTrigger className="text-link flex h-9 items-center gap-1 text-sm hover:underline">
              How it works <Info className="size-4" />
            </PopoverTrigger>
            <PopoverContent className="max-w-72 space-y-2 text-sm">
              <p>
                The timer starts immediately, even while your queue runs. It uses no
                queue slot and stops automatically.
              </p>
              <p>
                Each minute, up to 1/240 of a full bar counts toward training. The
                selected efficiency applies to that amount.
              </p>
              <p>
                Estimates use your current recovery rate and queue, before bonuses and
                stat caps.
              </p>
            </PopoverContent>
          </Popover>
        </div>
        <fieldset
          aria-label="Away training duration"
          className="grid grid-cols-2 gap-2"
        >
          {options.map(({ duration, gain }) => (
            <Button
              key={duration}
              variant="outline"
              className="flex h-auto min-w-0 flex-col items-start gap-0.5 p-3 text-left whitespace-normal aria-pressed:border-violet-500 aria-pressed:bg-violet-500/10 aria-pressed:ring-1 aria-pressed:ring-violet-500"
              aria-pressed={duration === speed}
              onClick={() => setSpeed(duration)}
            >
              <span className="flex w-full items-center justify-between font-semibold">
                {duration.replace("hrs", " hours")}
                {duration === speed && (
                  <Check className="size-4 text-violet-600 dark:text-violet-400" />
                )}
              </span>
              <span className="text-muted-foreground text-sm font-normal">
                {AWAY_TRAINING_EFFICIENCY[duration] * 100}% efficiency
              </span>
              <span className="mt-1 text-sm font-semibold text-violet-700 tabular-nums dark:text-violet-300">
                {gain > 0
                  ? `≈ +${gain.toLocaleString(undefined, { maximumFractionDigits: 2 })} ${getTrainingLabel(stat)}`
                  : "No gain expected"}
              </span>
            </Button>
          ))}
        </fieldset>
        {noGain && (
          <p role="status" className="text-sm">
            Your queue and refill may take the whole session.
          </p>
        )}
        <Button
          className="w-full gap-2"
          disabled={pending}
          onClick={() => change({ stat, speed })}
        >
          <Timer className="size-4" />
          Start {speed.replace("hrs", "-hour")} training
        </Button>
      </div>
    </details>
  );
}

/** Interval tabs carry their efficiency, so intervals compare before one is picked. */
const TRAINING_SPEED_LABELS = Object.fromEntries(
  TrainingSpeeds.map((speed) => [
    speed,
    <span key={speed} className="flex flex-col leading-tight">
      <span>{speed}</span>
      <span className="font-normal text-muted-foreground text-xs">
        {trainEfficiency({ trainingSpeed: speed })}%
        <span className="sr-only"> efficiency</span>
      </span>
    </span>,
  ]),
);

/** Timed stat, mastery and element training sessions. */
const StatsTraining: React.FC<
  TrainingProps & { section: "Stats" | "Masteries" | "Elements" }
> = (props) => {
  const actionFeedback = useMutationFeedback();
  // Settings
  const { userData, timeDiff } = props;
  const { prepareUserUpdate, updateUser } = useRequiredUserInfo();
  const kind = props.section === "Elements" ? "ELEMENT" : "MASTERY";
  const session = getMasteryTrainingState(userData, kind);
  const [energy, setEnergy] = useState<number | null>(null);
  const [queueOffer, setQueueOffer] = useState<CombatStatName | null>(null);
  const [energyQueueErrorSource, setEnergyQueueErrorSource] = useState<
    "queue" | "away"
  >("queue");
  const [statTrainingMode, setStatTrainingMode] = useState<"Custom" | "Max" | "Queue">(
    "Max",
  );
  const isQueueingStats = statTrainingMode === "Queue";
  const [queuedMasterySpeeds, setQueuedMasterySpeeds] = useState<
    Partial<Record<MasteryQueueKind, TrainingSpeed>>
  >({});
  const [availableEnergy, setAvailableEnergy] = useState(() =>
    currentTrainingEnergy(userData, timeDiff),
  );
  const trainingEnergy =
    statTrainingMode === "Max"
      ? availableEnergy
      : (energy ?? (isQueueingStats ? userData.maxEnergy : availableEnergy));
  const energyEntries = getEnergyQueue(userData);
  const energyQueueLength = energyEntries.length;
  const isQueueFull = energyQueueLength >= getQueueTotalCapacity(userData);
  const away = getActiveAwayTraining(userData, timeDiff);
  useEffect(() => {
    const update = () => setAvailableEnergy(currentTrainingEnergy(userData, timeDiff));
    update();
    const interval = setInterval(update, 1000);
    return () => clearInterval(interval);
  }, [userData, timeDiff]);
  const showCaptcha = showTrainingCapcha(userData);

  // tRPC useUtils
  const utils = api.useUtils();

  // Query
  const { data: captcha } = api.misc.getCaptcha.useQuery(undefined, {
    staleTime: 5000,
    enabled: showCaptcha,
  });
  // A recent solve covers training for a while; the server then returns no image.
  const needsCaptcha = showCaptcha && captcha?.svg !== null;

  // Tutorial management hook
  const { currentStep, completeTutorialAction } = useTutorialStep();
  const isEnergyLesson = currentStep?.advanceOn === "trainStats";
  const isQueueLesson = currentStep?.advanceOn === "queueEnergy";

  // Mutations
  const { prepareStatTraining, updateStatTraining, rollbackStatTraining } =
    useStatTrainingCacheUpdate();
  const {
    mutate: startTraining,
    isPending: isStarting,
    variables: trainingVariables,
  } = api.train.startTraining.useMutation({
    onMutate: (variables) => prepareStatTraining(userData, variables.energy),
    onSuccess: async (result, _variables, context) => {
      actionFeedback.report(result);
      await Promise.all([
        utils.misc.getCaptcha.invalidate(),
        updateStatTraining(result, context),
      ]);
      if (result.success) {
        sendGTMEvent({ event: "stats_training" });
        void completeTutorialAction("trainStats");
      }
    },
    onError: async (_error, _variables, context) => {
      await rollbackStatTraining(context);
      await Promise.all([
        utils.profile.getUser.invalidate(),
        utils.misc.getCaptcha.invalidate(),
      ]);
    },
  });

  const {
    saveQueue: queueStatTraining,
    isPending: isQueueingEnergy,
    error: energyQueueError,
    clearError: clearEnergyQueueError,
  } = useEnergyTrainingQueue(
    async () => {
      await utils.misc.getCaptcha.invalidate();
    },
    () => {
      setQueueOffer(null);
      void completeTutorialAction("queueEnergy");
    },
  );

  const enqueueStat = (stat: CombatStatName, amount: number) => {
    setEnergyQueueErrorSource("queue");
    actionFeedback.clear();
    queueStatTraining({
      expectedEntries: energyEntries,
      entries: [...energyEntries, { stat, energy: amount }],
    });
  };
  const { mutate: startMasteryTraining, isPending: isStartingMastery } =
    api.train.startMasteryTraining.useMutation({
      onMutate: () => ({ revision: prepareUserUpdate() }),
      onSuccess: async (result, _variables, context) => {
        showMutationToast(result, { hideSuccess: true });
        await updateUser(result, {
          revision: context?.revision,
          achievementProgress: result?.achievementProgress,
        });
        if (result.success) {
          sendGTMEvent({ event: "mastery_training" });
        }
      },
      onError: () => utils.profile.getUser.invalidate(),
    });

  const { saveQueue: queueMasteryTraining, isPending: isQueueingMastery } =
    useMasteryTrainingQueue();

  const { mutate: stopMasteryTraining, isPending: isStoppingMastery } =
    api.train.stopMasteryTraining.useMutation({
      onMutate: () => ({ revision: prepareUserUpdate() }),
      onSuccess: async (result, _variables, context) => {
        showMutationToast(result);
        await Promise.all([
          utils.misc.getCaptcha.invalidate(),
          updateUser(result, {
            revision: context?.revision,
            achievementProgress: result?.achievementProgress,
          }),
        ]);
      },
      onError: async () => {
        await Promise.all([
          utils.profile.getUser.invalidate(),
          utils.misc.getCaptcha.invalidate(),
        ]);
      },
    });

  const { mutate: changeSpeed, isPending: isChanging } =
    api.train.updateTrainingSpeed.useMutation({
      onSuccess: async (data, variables) => {
        showMutationToast(data, { hideSuccess: true });
        if (data.success) {
          await updateUser({ trainingSpeed: variables.speed });
        }
      },
    });

  // A solved captcha covers stat, Energy queue and mastery actions for the grace window,
  // so the training actions themselves send no guess.
  const collectMasteryTraining = () => {
    const { stat, startedAt } = session;
    if (stat && startedAt) stopMasteryTraining({ stat, startedAt });
  };

  const isPending =
    isStarting ||
    isQueueingEnergy ||
    isStartingMastery ||
    isQueueingMastery ||
    isStoppingMastery ||
    isChanging;

  // Convenience definitions
  const showArt = usePageArt();
  const trainItemClassName = showArt
    ? "hover:opacity-50 hover:cursor-pointer relative"
    : "mx-1 my-1 flex min-h-16 cursor-pointer flex-col items-center justify-center rounded-lg border bg-card p-2 hover:bg-accent";
  const iconClassName = cn("size-5 text-blue-500", showArt && "absolute top-1 right-1");

  const masteryEntries = getMasteryQueue(userData, kind);
  const selectedMasterySpeed =
    session.stat || kind === "ELEMENT"
      ? (queuedMasterySpeeds[kind] ?? session.speed)
      : session.speed;
  const efficiency = trainEfficiency({
    ...userData,
    trainingSpeed: selectedMasterySpeed,
  });

  const renderCaptchaStop = () => {
    if (!needsCaptcha) {
      return (
        <Button
          size="icon"
          variant="ghost"
          aria-label={`Collect and stop ${MASTERY_QUEUE_KIND_LABELS[kind].toLowerCase()} training`}
          disabled={isPending}
          onClick={() => collectMasteryTraining()}
        >
          <XCircle className="h-4 w-4 text-red-600" />
        </Button>
      );
    }
    if (!captcha?.svg) return <Loader explanation="Loading captcha" />;
    return (
      <Popover>
        <PopoverTrigger
          aria-label={`Collect and stop ${MASTERY_QUEUE_KIND_LABELS[kind].toLowerCase()} training`}
          disabled={isPending}
          className="flex h-9 w-9 items-center justify-center"
        >
          <XCircle className="h-4 w-4 text-red-600" />
        </PopoverTrigger>
        <PopoverContent className="w-72">
          <TrainingCaptchaGate
            className="border-0 bg-transparent p-0 shadow-none"
            svg={captcha.svg}
            onVerified={collectMasteryTraining}
          />
        </PopoverContent>
      </Popover>
    );
  };

  // Overlay rather than replace each box, so the sections below keep their place. Stat
  // training shows its Energy spend at once and marks only the stat it trains.
  const pendingOverlay = isPending && !isStarting && (
    <div className="absolute inset-0 z-30 flex items-center justify-center bg-slate-950/10 backdrop-blur-sm">
      <Loader explanation="Processing..." />
    </div>
  );

  return (
    <>
      {actionFeedback.feedback && (
        <div className="mt-3">
          <FeedbackAlert feedback={actionFeedback.feedback} />
        </div>
      )}
      {props.section === "Stats" && energyQueueLength > 0 && (
        <EnergyTrainingQueue
          user={userData}
          availableEnergy={availableEnergy}
          refreshCaptcha={async () => {
            await utils.misc.getCaptcha.invalidate();
          }}
        />
      )}
      {props.section === "Stats" && (
        <ContentBox
          title="Combat stats"
          subtitle={isQueueingStats ? "Train as Energy recovers" : "Instant training"}
          initialBreak
          topRightContent={
            // The Energy controls only matter once the captcha check is out of the way
            needsCaptcha ? undefined : (
              <div className="my-2 ml-2 flex flex-col gap-1">
                <div
                  id="tutorial-training-amount"
                  className="flex items-center justify-end gap-1"
                >
                  <Popover>
                    <PopoverTrigger
                      aria-label="About Energy training"
                      className="flex h-9 w-9 items-center justify-center text-violet-500"
                    >
                      <Zap className="h-5 w-5" />
                    </PopoverTrigger>
                    <PopoverContent className="max-w-64 text-sm">
                      Custom trains immediately with the entered Energy amount. Max
                      keeps the amount synced with available Energy. Queue adds training
                      for when the entered Energy threshold recovers, starting with your
                      capacity. Select a stat image to train or add a queue entry. Each
                      Energy gives {STATS_PER_ENERGY} stats before training bonuses.
                    </PopoverContent>
                  </Popover>
                  <div className="flex">
                    <NumberInput
                      id="training-energy"
                      aria-label={isQueueingStats ? "Queued Energy" : "Energy to spend"}
                      min={1}
                      step={1}
                      value={trainingEnergy}
                      disabled={isPending}
                      onValueChange={(value) => {
                        setEnergy(value);
                        if (statTrainingMode === "Max") setStatTrainingMode("Custom");
                      }}
                      className="w-20 rounded-r-none"
                    />
                    <fieldset aria-label="Energy training mode" className="flex">
                      {(["Custom", "Max", "Queue"] as const).map((mode, index) => (
                        <Button
                          key={mode}
                          // The mode in use is not the next thing to press, so rings skip it.
                          id={
                            statTrainingMode === mode
                              ? undefined
                              : `tutorial-training-${mode.toLowerCase()}`
                          }
                          variant={statTrainingMode === mode ? "default" : "outline"}
                          size="sm"
                          className={cn(
                            "h-9 rounded-none border-l-0 px-2 sm:px-3",
                            index === 2 && "rounded-r-md",
                          )}
                          aria-pressed={statTrainingMode === mode}
                          disabled={isPending}
                          onClick={() => {
                            if (statTrainingMode === mode) return;
                            setQueueOffer(null);
                            actionFeedback.clear();
                            clearEnergyQueueError();
                            if (mode === "Custom") setEnergy(trainingEnergy);
                            else if (mode === "Queue") setEnergy(userData.maxEnergy);
                            setStatTrainingMode(mode);
                          }}
                        >
                          {mode}
                        </Button>
                      ))}
                    </fieldset>
                  </div>
                </div>
              </div>
            )
          }
        >
          {/* A filled queue shows the Energy it is waiting for above. */}
          {!needsCaptcha && energyQueueLength === 0 && (
            <div className="mb-3">
              <EnergyMeter
                id="tutorial-training-energy"
                available={availableEnergy}
                total={userData.maxEnergy}
                label="Energy available for training"
              />
            </div>
          )}
          {!needsCaptcha &&
            !isQueueingStats &&
            queueOffer &&
            !isStatTrainingCapped(userData, queueOffer) &&
            availableEnergy < userData.maxEnergy &&
            !isEnergyLesson &&
            !isQueueLesson && (
              <div className="mb-3 flex flex-wrap items-center gap-2 rounded-md border border-violet-500/30 bg-violet-500/5 p-3">
                <Zap className="size-5 text-violet-500" />
                <div className="min-w-36 flex-1 text-sm" role="status">
                  <strong className="block text-base">
                    {isQueueFull ? "Energy queue full" : "Energy is refilling"}
                  </strong>
                  {isQueueFull
                    ? "Make room in your queue above or wait for Energy."
                    : `Train ${getTrainingLabel(queueOffer)} automatically with ${userData.maxEnergy.toLocaleString()} Energy when full.`}
                </div>
                {!isQueueFull && (
                  <Button
                    size="sm"
                    disabled={isPending}
                    onClick={() => enqueueStat(queueOffer, userData.maxEnergy)}
                  >
                    <ListPlus className="mr-1 size-4" />
                    Queue {getTrainingLabel(queueOffer)}
                  </Button>
                )}
                <Button
                  size="icon"
                  variant="ghost"
                  aria-label="Dismiss queue suggestion"
                  onClick={() => {
                    setQueueOffer(null);
                    clearEnergyQueueError();
                  }}
                >
                  <XCircle className="size-5" />
                </Button>
              </div>
            )}
          {energyQueueError && energyQueueErrorSource === "queue" && (
            <p role="alert" className="text-destructive mb-3 text-sm">
              {energyQueueError}
            </p>
          )}
          {((isEnergyLesson && !isQueueingStats) ||
            (isQueueLesson && isQueueingStats)) && (
            <p
              id="tutorial-training-preview"
              className="mb-4 rounded-md border border-violet-500/40 bg-violet-500/10 p-2 text-center text-sm"
            >
              {isEnergyLesson
                ? `Spend ${trainingEnergy} Energy for about +${formatTrainingGain(trainingEnergy)} in the stat you pick.`
                : `Queue ${trainingEnergy} Energy: training continues on its own while you're offline, as your Energy refills.`}
            </p>
          )}
          {userData.status === "ASLEEP" && (
            <p className="mb-4 text-muted-foreground text-sm">
              Actions can wake you up when automatic waking is enabled. Existing queues
              continue while asleep.
            </p>
          )}
          {needsCaptcha ? (
            captcha?.svg ? (
              <TrainingCaptchaGate
                className="mx-auto my-6 max-w-sm"
                svg={captcha.svg}
                onVerified={() => {
                  actionFeedback.clear();
                  clearEnergyQueueError();
                }}
              />
            ) : (
              <Loader explanation="Loading captcha" />
            )
          ) : (
            /* Inert while pending: the overlay hides the controls from pointers only */
            <div inert={isPending}>
              <div className="grid grid-cols-3 text-center font-bold">
                {CombatStatNames.map((stat, i) => {
                  const label = getTrainingLabel(stat);
                  const overCap = isStatTrainingCapped(userData, stat);
                  const icon =
                    stat === "offence" ? (
                      <Swords className={iconClassName} />
                    ) : stat === "defence" ? (
                      <ShieldAlert className={iconClassName} />
                    ) : (
                      <Fingerprint className={iconClassName} />
                    );
                  return (
                    <button
                      type="button"
                      id={`tutorial-traininggrounds-${stat.toLowerCase()}`}
                      key={`${stat}-${i}`}
                      onClick={() => {
                        if (isPending) return;
                        const eligibility = statTrainingBlockMessage(
                          actionPrerequisiteUser(userData),
                        );
                        if (
                          !eligibility &&
                          !overCap &&
                          !isQueueingStats &&
                          !isEnergyLesson &&
                          !isQueueLesson &&
                          availableEnergy < userData.maxEnergy &&
                          (availableEnergy <= 0 || trainingEnergy > availableEnergy)
                        ) {
                          actionFeedback.clear();
                          clearEnergyQueueError();
                          setQueueOffer(stat);
                          return;
                        }
                        setQueueOffer(null);
                        clearEnergyQueueError();
                        const block =
                          eligibility ??
                          (overCap ? "Already capped" : null) ??
                          (isQueueingStats
                            ? isQueueFull
                              ? "Energy queue is full"
                              : !Number.isInteger(trainingEnergy) ||
                                  trainingEnergy <= 0 ||
                                  trainingEnergy > userData.maxEnergy
                                ? "Enter a whole Energy amount between 1 and your capacity."
                                : null
                            : trainingEnergyMessage(trainingEnergy, availableEnergy));
                        if (block)
                          actionFeedback.report({ success: false, message: block });
                        else if (isQueueingStats) {
                          enqueueStat(stat, trainingEnergy);
                        } else
                          startTraining({
                            stat,
                            energy: trainingEnergy,
                          });
                      }}
                      className="relative"
                    >
                      <div
                        className={cn(
                          trainItemClassName,
                          overCap ? "opacity-50 grayscale" : "",
                        )}
                      >
                        {showArt && (
                          <Image
                            src={getTrainingImage(stat)}
                            alt={label}
                            width={256}
                            height={256}
                          />
                        )}
                        {icon}
                        {label}
                      </div>
                      {overCap && (
                        <UserRoundCheck
                          className={
                            showArt
                              ? "absolute top-[50%] left-[50%] h-10 w-10 translate-x-[-50%] translate-y-[-50%] text-slate-100 hover:cursor-pointer"
                              : "absolute top-2 right-2 size-4"
                          }
                        />
                      )}
                      {isStarting && trainingVariables?.stat === stat && (
                        <span className="absolute inset-0 flex items-center justify-center">
                          <span className="rounded-full bg-slate-950/60 p-3 shadow-lg">
                            <Loader noPadding size={40} />
                          </span>
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>
            </div>
          )}
          {(away || (!needsCaptcha && !isEnergyLesson && !isQueueLesson)) && (
            <AwayTrainingPanel
              user={userData}
              timeDiff={timeDiff}
              available={availableEnergy}
              active={away}
              pending={isPending}
              change={(command) => {
                setEnergyQueueErrorSource("away");
                setQueueOffer(null);
                actionFeedback.clear();
                queueStatTraining({
                  entries: energyEntries,
                  expectedEntries: energyEntries,
                  away: command,
                });
              }}
            />
          )}
          {energyQueueError && energyQueueErrorSource === "away" && (
            <p role="alert" className="text-destructive mt-2 text-sm">
              {energyQueueError}
            </p>
          )}
          {pendingOverlay}
        </ContentBox>
      )}
      {props.section !== "Stats" && (
        <MasteryTrainingQueue
          kind={kind}
          user={userData}
          timeDiff={timeDiff}
          getLabel={getTrainingLabel}
          stopControl={renderCaptchaStop()}
          isProcessing={isPending}
        />
      )}
      {props.section !== "Stats" && (
        <ContentBox
          title={props.section}
          subtitle="Timed training · No Energy cost"
          initialBreak={true}
          topRightContent={
            <div className="my-2 ml-2 overflow-x-auto overflow-y-hidden">
              <NavTabs
                current={selectedMasterySpeed}
                options={TrainingSpeeds}
                labels={TRAINING_SPEED_LABELS}
                setValue={(value) => {
                  if (isPending) return;
                  if (session.stat || kind === "ELEMENT") {
                    setQueuedMasterySpeeds((speeds) => ({
                      ...speeds,
                      [kind]: value as TrainingSpeed,
                    }));
                    return;
                  }
                  changeSpeed({ speed: value as TrainingSpeed });
                }}
              />
            </div>
          }
        >
          <div className="mb-3 space-y-2">
            <p className="text-muted-foreground text-xs">
              {efficiency}% efficiency · {userData.dailyTrainings} /{" "}
              {MAX_DAILY_TRAININGS} daily sessions
            </p>
            <p className="text-muted-foreground text-xs">
              {userData.status === "ASLEEP"
                ? "Actions can wake you up when automatic waking is enabled. Existing queues continue while asleep."
                : session.stat
                  ? `Choose an interval, then select ${props.section === "Elements" ? "an element" : "a mastery"} image to add a session to the queue.`
                  : `Choose an interval, then select ${props.section === "Elements" ? "an element" : "a mastery"} image to start training.`}
            </p>
          </div>
          <div inert={isPending}>
            <div className="grid grid-cols-3 text-center font-bold">
              {(props.section === "Elements" ? BasicElementName : MasteryNames).map(
                (stat, i) => {
                  const label = getTrainingLabel(stat);
                  const overCap = masteryTrainingGainRoom(userData, stat) <= 0;
                  const isElement = isInArray(stat, BasicElementName);
                  const masteryRank = !isElement
                    ? getMasteryRank(userData, stat)
                    : null;
                  const value = isElement
                    ? (userData.elementalMastery[stat] ?? 0)
                    : userData[stat];
                  const cap = masteryRank
                    ? MASTERY_RANK_CAPS[masteryRank]
                    : ELEMENTAL_MASTERY_CAP;
                  const tile = (
                    <button
                      type="button"
                      id={`tutorial-traininggrounds-${stat.toLowerCase()}`}
                      key={`${stat}-${i}`}
                      onClick={() => {
                        actionFeedback.clear();
                        const entry = { stat, speed: selectedMasterySpeed };
                        const block = !canAttemptAwakeAction(userData)
                          ? actionStatusMessage(userData.status)
                          : session.stat
                            ? (queuedMasteryStartBlockMessage(userData, entry) ??
                              (masteryEntries.length >= getQueueWaitingSlots(userData)
                                ? `${MASTERY_QUEUE_KIND_LABELS[kind]} queue is full`
                                : null))
                            : masteryTrainingBlockMessage(
                                actionPrerequisiteUser(userData),
                                {
                                  ...session,
                                  speed: selectedMasterySpeed,
                                },
                              );
                        if (block)
                          actionFeedback.report({ success: false, message: block });
                        else if (overCap)
                          actionFeedback.report({
                            success: false,
                            message: isElement
                              ? providedElements(userData).includes(stat)
                                ? "Already provided by your innate elements or bloodline"
                                : "Elemental mastery is fully capped"
                              : "Mastery capped. Complete its rank-up exam or free space under the total cap.",
                          });
                        else if (session.stat)
                          queueMasteryTraining({
                            kind,
                            expectedEntries: masteryEntries,
                            entries: [...masteryEntries, entry],
                          });
                        else
                          startMasteryTraining({ stat, speed: selectedMasterySpeed });
                      }}
                      className="relative"
                    >
                      <div
                        className={cn(
                          trainItemClassName,
                          overCap ? "opacity-50 grayscale" : "",
                        )}
                      >
                        {showArt && (
                          <Image
                            src={getTrainingImage(stat)}
                            alt={label}
                            width={256}
                            height={256}
                          />
                        )}
                        <Medal className={iconClassName} />
                        {label}
                        <div className="font-normal text-xs">
                          {isElement && providedElements(userData).includes(stat)
                            ? "Already provided · "
                            : masteryRank && `${capitalizeFirstLetter(masteryRank)} · `}
                          {value.toLocaleString(undefined, {
                            maximumFractionDigits: 2,
                          })}{" "}
                          / {cap.toLocaleString()}
                        </div>
                      </div>
                      {overCap && (
                        <UserRoundCheck
                          className={
                            showArt
                              ? "absolute top-[50%] left-[50%] h-10 w-10 translate-x-[-50%] translate-y-[-50%] text-slate-100 hover:cursor-pointer"
                              : "absolute top-2 right-2 size-4"
                          }
                        />
                      )}
                    </button>
                  );
                  if (stat !== "sageMastery") return tile;
                  // The info button sits beside the tile, not inside it, so opening
                  // it can never start training.
                  return (
                    <div key={`${stat}-${i}`} className="relative">
                      {tile}
                      <Popover>
                        <PopoverTrigger asChild>
                          <Button
                            variant="ghost"
                            size="icon"
                            className="absolute top-0 left-0 size-7"
                            aria-label="About Sage training"
                          >
                            <Info className="size-4" aria-hidden="true" />
                          </Button>
                        </PopoverTrigger>
                        <PopoverContent className="max-w-64 text-sm">
                          Trains Sage Mastery for jutsu and item requirements. Sage Mode
                          rank comes from rewards, including quests.
                        </PopoverContent>
                      </Popover>
                    </div>
                  );
                },
              )}
            </div>
          </div>
          <p className="mt-3 text-sm">
            {props.section === "Elements" ? (
              <>
                Each element has its own cap and adds no character XP. Fully mastering
                it unlocks an additional element with a {ELEMENTAL_MASTERY_BOOST}%
                damage boost; select one in{" "}
                <Link href="/profile?tab=edit" className="underline">
                  Combat Preferences
                </Link>
                .{" "}
                <Link href="/profile/experience" className="underline">
                  Invest unused experience
                </Link>
                .
              </>
            ) : (
              <>
                Earned mastery total: {masteryTotal(userData).toLocaleString()} /{" "}
                {TOTAL_MASTERY_CAP.toLocaleString()}. Bloodline and Sage Mastery do not
                count toward this total. Rank-up exams use earned mastery; equipment and
                bloodline bonuses do not count.
              </>
            )}
          </p>
          {pendingOverlay}
        </ContentBox>
      )}
      {props.section === "Masteries" && (
        <QuestPicker
          questType="mastery"
          title="Mastery Rank-Up Exams"
          subtitle="Complete an available exam to advance your mastery rank"
          unavailableText="No exams available. Published exams unlock when you meet their earned mastery and previous rank requirements."
          initialBreak
        />
      )}
    </>
  );
};

/** Component for jutsu training */
const JutsuTraining: React.FC<TrainingProps> = (props) => {
  const actionFeedback = useMutationFeedback();
  // Settings
  const { userData, timeDiff } = props;
  const { prepareUserUpdate, updateUser } = useRequiredUserInfo();
  const [isOpen, setIsOpen] = useState<boolean>(false);
  const [jutsu, setJutsu] = useState<Jutsu | undefined>(undefined);
  // Successive levels of the selected jutsu to buy in one go
  const [levelCount, setLevelCount] = useState<number>(1);
  const [lastElement, setLastElement] = useState<HTMLDivElement | null>(null);
  // finishTraining is a server timestamp; compare it on the server clock, the same one
  // the countdown and the server's training guards use. The clock is state so typing in
  // the confirm dialog reuses the sorted list; it moves when a training ends or the rows
  // change, since the refetch after a finished countdown can return the same rows.
  const [clientNow, setClientNow] = useState(() => Date.now());
  const serverNow = clientNow - timeDiff;

  // tRPC useUtils
  const utils = api.useUtils();

  // Two-level filtering
  const [initialRanks] = useState(() => availableRanks(userData.rank));
  const state = useFiltering(initialRanks);
  const previousRank = useRef(userData.rank);

  // Rank changes update only ranks, preserving other filters and mount-time defaults.
  useEffect(() => {
    if (previousRank.current === userData.rank) return;
    previousRank.current = userData.rank;
    state.setRank(availableRanks(userData.rank));
  }, [userData.rank, state.setRank]);

  // Favorites are shared with the ranked loadout builder (same stored list & star)
  const { data: rankedLoadout, isError: isLoadoutUnavailable } =
    api.pvpRank.getRankedLoadout.useQuery(undefined);
  // Ownership and queue data also determine the catalogue's opening priority.
  const {
    data: userJutsus,
    isPending: isRefetchingUserJutsu,
    isError: isOwnershipUnavailable,
  } = api.jutsu.getUserJutsus.useQuery({});
  useEffect(() => {
    if (userJutsus) setClientNow(Date.now());
  }, [userJutsus]);
  useRefreshAt(
    (userJutsus ?? []).map((owned) => owned.finishTraining),
    () => setClientNow(Date.now()),
    timeDiff,
  );
  const { data: trainingQueue, isError: isQueueUnavailable } =
    api.jutsu.getTrainingQueue.useQuery(undefined);
  // Keep priorities fixed across offset pages; later favorite, training and level changes
  // re-sort loaded rows locally. Newly owned jutsu mark the catalogue stale in the cache hook.
  const [listPriorities, setListPriorities] = useState<{
    favoriteIds: string[];
    trainingIds: string[];
  } | null>(null);
  useEffect(() => {
    if (listPriorities !== null) return;
    if (!rankedLoadout && !isLoadoutUnavailable) return;
    if (!userJutsus && !isOwnershipUnavailable) return;
    if (!trainingQueue && !isQueueUnavailable) return;
    setListPriorities({
      favoriteIds: rankedLoadout?.loadout.favoriteJutsuIds ?? [],
      trainingIds: [
        ...(userJutsus ?? [])
          .filter((owned) => isJutsuInTraining(owned, Date.now() - timeDiff))
          .map((owned) => owned.jutsuId),
        ...(trainingQueue?.waiting ?? []).map((job) => job.jutsuId),
      ],
    });
  }, [
    listPriorities,
    rankedLoadout,
    isLoadoutUnavailable,
    userJutsus,
    isOwnershipUnavailable,
    trainingQueue,
    isQueueUnavailable,
    timeDiff,
  ]);

  // Jutsus
  const {
    data: jutsus,
    isPlaceholderData: isFilteringJutsus,
    isFetchingNextPage,
    fetchNextPage,
    hasNextPage,
  } = api.jutsu.getAll.useInfiniteQuery(
    // Favorites and learned jutsu come first, so later pages only add new ones below them.
    {
      limit: 100,
      hideAi: true,
      ownedFirst: true,
      favoriteIds: listPriorities?.favoriteIds.slice(0, 500),
      trainingIds: listPriorities?.trainingIds.slice(0, 500),
      ...getFilter(state),
    },
    {
      enabled: listPriorities !== null,
      getNextPageParam: (lastPage) => lastPage.nextCursor,
      placeholderData: (previousData) => previousData,
    },
  );
  useInfinitePagination({ fetchNextPage, hasNextPage, lastElement });

  // Get user students
  const { data: students } = api.sensei.getStudents.useQuery({
    userId: userData.userId,
  });

  // Worn gear and activated skills raise masteries, as the server's training gate counts
  const { data: userItems } = api.item.getUserItems.useQuery(undefined);
  // Tutorial management hook
  const { currentStep, completeTutorialAction } = useTutorialStep();
  const isJutsuPickStep = isTutorialJutsuPickStep(currentStep);

  const { data: tutorialJutsu } = api.jutsu.get.useQuery(
    { id: TUTORIAL_JUTSU_ID },
    { enabled: isJutsuPickStep },
  );

  const { prepareTrainingUpdate, updateTraining, refreshTraining } =
    useJutsuTrainingCacheUpdate();
  const { prepareLoadoutUpdate, updateEquippedLoadout } = useJutsuLoadoutCacheUpdate();
  // Mutations
  const { mutate: train, isPending: isStartingTrain } =
    api.jutsu.startTraining.useMutation({
      onMutate: () => ({
        revision: prepareUserUpdate(),
        training: prepareTrainingUpdate(),
        loadouts: prepareLoadoutUpdate(),
      }),
      onSuccess: async (result, variables, context) => {
        actionFeedback.report(result);
        if (!result.success && result.userRecovery)
          await updateUser(result, { revision: context.revision, refetch: false });
        if (result.success && result.data) {
          sendGTMEvent({ event: "jutsu_training" });
          await Promise.allSettled([
            updateUser(result, { revision: context.revision, refetch: false }),
            // An auto-equipped jutsu joined the active loadout.
            result.equip && updateEquippedLoadout(result.equip, context.loadouts),
          ]);
          if (variables.jutsuId === TUTORIAL_JUTSU_ID) {
            void completeTutorialAction("trainJutsu");
          }
        }
        await updateTraining(result, context.training);
      },
      onError: async (error, _input, context) => {
        showMutationToast({ success: false, message: error.message });
        await updateTraining(undefined, context?.training ?? prepareTrainingUpdate());
      },
      onSettled: () => {
        setIsOpen(false);
        setJutsu(undefined);
      },
    });

  const { mutate: cancel, isPending: isStoppingTrain } =
    api.jutsu.stopTraining.useMutation({
      onSuccess: async (data) => {
        showMutationToast(data, { hideSuccess: true });
        await refreshTraining();
      },
      onSettled: () => {
        setIsOpen(false);
        setJutsu(undefined);
      },
    });

  const { mutate: cancelQueued, isPending: isCancellingQueued } =
    api.jutsu.cancelQueuedTraining.useMutation({
      onMutate: prepareUserUpdate,
      onSuccess: async (data, _variables, revision) => {
        actionFeedback.report(data);
        await refreshTraining();
        if (data.success) {
          await updateUser(undefined, { revision, delta: data.userDelta });
        }
      },
    });

  // Mutation loading
  const isPending = isStartingTrain || isStoppingTrain || isCancellingQueued;

  const favoriteJutsuIds = rankedLoadout?.loadout.favoriteJutsuIds ?? [];
  const { mutate: saveFavorites, isPending: isSavingFavorite } =
    api.pvpRank.updateRankedLoadout.useMutation({
      onSuccess: async (data) => {
        if (!data.success) showMutationToast(data);
        await utils.pvpRank.getRankedLoadout.invalidate();
      },
    });
  const toggleFavorite = (jutsuId: string) => {
    if (!rankedLoadout || isSavingFavorite) return;
    saveFavorites({
      ...rankedLoadout.loadout,
      favoriteJutsuIds: favoriteJutsuIds.includes(jutsuId)
        ? favoriteJutsuIds.filter((id) => id !== jutsuId)
        : [...favoriteJutsuIds, jutsuId],
    });
  };

  // Selecting a jutsu restyles every tile of the grid and mounts or unmounts the confirm
  // modal; as a transition, that render does not block the tap's next paint.
  const setJutsuConfirmOpen: Dispatch<SetStateAction<boolean>> = (open) => {
    const next = typeof open === "function" ? open(isOpen) : open;
    startTransition(() => {
      setIsOpen(next);
      if (!next) setJutsu(undefined);
      setLevelCount(1);
    });
  };

  // Memoized so the tiles keep their identity while the confirm dialog's level count changes
  const storedFavoriteIds = rankedLoadout?.loadout.favoriteJutsuIds;
  const jutsuPages = jutsus?.pages;
  const { alljutsus, userJutsuCounts } = useMemo(
    () =>
      buildTrainableJutsuTiles({
        pages: jutsuPages,
        userJutsus,
        trainingQueue,
        userData,
        userItems,
        favoriteJutsuIds: storedFavoriteIds,
        tutorialJutsu,
        isJutsuPickStep,
        serverNow,
      }),
    [
      jutsuPages,
      userJutsus,
      trainingQueue,
      userData,
      userItems,
      storedFavoriteIds,
      tutorialJutsu,
      isJutsuPickStep,
      serverNow,
    ],
  );

  // Training time
  const finishTrainingAt = findJutsuInTraining(userJutsus, serverNow);

  // Derived calculations. Behind an active training the level is queued: it builds on
  // the stored level plus the levels of this jutsu already waiting.
  const queuedJobs = trainingQueue?.waiting ?? [];
  const isQueueing = !!finishTrainingAt?.finishTraining || queuedJobs.length > 0;
  const isQueueFull =
    isQueueing &&
    (finishTrainingAt?.finishTraining ? 1 : 0) + queuedJobs.length >=
      (trainingQueue?.capacity ?? 1);
  const level = isQueueing
    ? (queuedJobs.filter((job) => job.jutsuId === jutsu?.id).at(-1)?.level ??
      userJutsus?.find((uj) => uj.jutsuId === jutsu?.id)?.level ??
      0)
    : userJutsuCounts?.find((entry) => entry.id === jutsu?.id)?.quantity || 0;
  // The same jutsu can be bought several levels at once, up to the free queue slots
  // (all of them, the active one included, when nothing is training) and the level cap.
  const freeSlots =
    (trainingQueue?.capacity ?? 1) -
    (finishTrainingAt?.finishTraining ? 1 : 0) -
    queuedJobs.length;
  const maxLevelCount = Math.max(1, Math.min(freeSlots, JUTSU_LEVEL_CAP - level));
  const count = Math.min(levelCount || 1, maxLevelCount);
  const countLevels = Array.from({ length: count }, (_, i) => level + i);
  const trainTimeLabel =
    jutsu &&
    getTimeLeftStr(
      countLevels.reduce(
        (sum, lvl) => sum + calcJutsuTrainTime(jutsu, lvl, userData),
        0,
      ),
    );
  const cost =
    (jutsu &&
      countLevels.reduce(
        (sum, lvl) => sum + calcJutsuTrainCost(jutsu, lvl, userData, students),
        0,
      )) ||
    0;
  const okRank = checkJutsuRank(jutsu?.jutsuRank, userData.rank);
  const okVillage = checkJutsuVillage(jutsu, userData);
  const okBloodline = checkJutsuBloodline(jutsu, userData);
  const canAfford = cost && userData.money >= cost;
  const isCapped = level >= JUTSU_LEVEL_CAP;
  const isAheadOfLesson = isJutsuAheadOfLesson(currentStep, jutsu?.id);
  const canTrain =
    !isAheadOfLesson &&
    okRank &&
    okVillage &&
    okBloodline &&
    !isCapped &&
    canAfford &&
    !isQueueFull &&
    Number.isFinite(levelCount);

  // Label for proceed button
  let proceed_label: string | undefined;
  if (!isPending && !isCapped) {
    if (isAheadOfLesson) {
      proceed_label = `Learn ${tutorialJutsu?.name ?? "the highlighted jutsu"} first`;
    } else if (!Number.isFinite(levelCount)) {
      proceed_label = "Enter a number of levels";
    } else if (!canAfford) {
      proceed_label = `Need ${formatAmount(cost - userData.money)} more ryo`;
    } else if (isCapped) {
      proceed_label = `Level capped`;
    } else if (!okRank) {
      proceed_label = `Cannot train ${jutsu?.jutsuRank} rank`;
    } else if (!okVillage) {
      proceed_label = `Wrong village`;
    } else if (!okBloodline) {
      proceed_label = `Wrong bloodline`;
    } else if (isQueueFull) {
      proceed_label = `Training queue full`;
    } else if (trainTimeLabel && cost) {
      proceed_label = `${isQueueing ? "Queue" : level === 0 ? "Learn" : "Train"}${count > 1 ? ` ${count} levels` : ""} [${trainTimeLabel}, ${cost} ryo]`;
    }
  }

  const activeTraining = finishTrainingAt?.finishTraining
    ? {
        title: finishTrainingAt.jutsu?.name ?? "Jutsu",
        detail: `level ${finishTrainingAt.level}`,
        finishesAt: finishTrainingAt.finishTraining,
        stopControl: isRefetchingUserJutsu ? undefined : (
          <Confirm
            title="Stop jutsu training"
            disabled={isPending}
            triggerLabel="Stop training (no refund)"
            button={
              <span className="flex h-9 w-9 items-center justify-center">
                <XCircle className="h-4 w-4 text-red-600" aria-hidden />
              </span>
            }
            proceed_label="Stop training"
            proceed_loading_label="Stopping"
            confirmClassName="bg-red-600 text-white hover:bg-red-700"
            isLoading={isStoppingTrain}
            keepOpenOnAccept
            onAccept={(_e, { close }) =>
              cancel(undefined, {
                onSuccess: (data) => {
                  if (data.success) close();
                },
              })
            }
          >
            <p>
              Stop training {finishTrainingAt.jutsu?.name ?? "this jutsu"} to level{" "}
              {finishTrainingAt.level}? It has{" "}
              <Countdown
                targetDate={finishTrainingAt.finishTraining}
                timeDiff={timeDiff}
              />{" "}
              left. The level is not gained, and the ryo paid for it is not refunded.
            </p>
          </Confirm>
        ),
      }
    : null;

  return (
    <>
      {actionFeedback.feedback && <FeedbackAlert feedback={actionFeedback.feedback} />}
      {(activeTraining || queuedJobs.length > 0) && (
        <TimedQueue
          id="tutorial-jutsu-queue"
          title="Jutsu training queue"
          subtitle="Levels that start when the active training ends"
          capacity={trainingQueue?.capacity ?? 1}
          help="Select a jutsu while another is training to queue its next level. Its ryo is paid when queued and refunded if you cancel it before it starts. Queued levels start one after another, also while you are offline; a level that became cheaper by then refunds the difference."
          active={activeTraining}
          waiting={queuedJobs.map((job) => ({
            id: job.id,
            title: job.name,
            detail: `to level ${job.level}, ${job.reservedRyo.toLocaleString()} ryo`,
            startsAt: job.startsAt,
            finishesAt: job.finishesAt,
          }))}
          cancelLabel="Cancel and refund"
          onCancel={(queueId) => cancelQueued({ queueId })}
          isPending={isPending}
          timeDiff={timeDiff}
          emptyText="Nothing in training. Select a jutsu below to start."
          onActiveFinish={async () => {
            setClientNow(Date.now());
            await refreshTraining();
          }}
        />
      )}
      <ContentBox
        title="Techniques"
        subtitle="Jutsu Techniques"
        initialBreak
        topRightContent={
          <JutsuFiltering state={state} fixedBloodline={userData.bloodlineId} />
        }
      >
        <JutsuStatQuickFilters state={state} />
        {/* Bound the selector's scroll area; retain its height while jutsu load. */}
        <div className={cn("pt-3", !jutsus && "min-h-[320px]")}>
          <div
            id="jutsu-training-picker"
            className="max-h-[min(60vh,32rem)] overflow-y-auto overscroll-contain pr-1"
          >
            <ActionSelector
              gridClassNameOverwrite="grid grid-cols-[repeat(auto-fill,minmax(6.5rem,1fr))]"
              items={alljutsus}
              counts={userJutsuCounts}
              selectedId={jutsu?.id}
              labelSingles={true}
              emptyText="No jutsu available for your rank"
              onClick={(id) => {
                if (id === jutsu?.id) {
                  setJutsuConfirmOpen(false);
                } else {
                  const selected = alljutsus?.find((jutsu) => jutsu.id === id);
                  startTransition(() => {
                    setJutsu(selected);
                    setLevelCount(1);
                    setIsOpen(true);
                  });
                }
              }}
              showBgColor={false}
              showLabels={true}
              setLastElement={setLastElement}
            />
          </div>
          {isOpen && jutsu && (
            <Modal
              // The lesson points at this confirm only for the jutsu it teaches.
              id={isAheadOfLesson ? undefined : "tutorial-traininggrounds-trainJutsu"}
              title={level === 0 ? `Learn ${jutsu.name}` : `Train ${jutsu.name}`}
              proceed_label={proceed_label}
              proceedDisabled={!Number.isFinite(levelCount)}
              isOpen={isOpen}
              setIsOpen={setJutsuConfirmOpen}
              keepOpenOnAccept
              onClose={() => startTransition(() => setJutsu(undefined))}
              onAccept={() => {
                if (canTrain && !isPending) {
                  train({ jutsuId: jutsu.id, levels: count });
                } else {
                  setJutsuConfirmOpen(false);
                }
              }}
              confirmClassName={
                canTrain
                  ? "bg-blue-600 text-white hover:bg-blue-700"
                  : "bg-red-600 text-white hover:bg-red-700"
              }
            >
              <div className="relative">
                <p className="pb-3">
                  You have {userData.money.toLocaleString()} ryo in your pocket
                </p>
                {jutsu.requiredRank === "ELITE JONIN" && (
                  <p className="pb-3 text-muted-foreground text-sm">
                    Elite Jonin jutsu take {ELITE_JONIN_JUTSU_TRAIN_TIME_MULTIPLIER}× as
                    long to train, up to{" "}
                    {(MAX_JUTSU_TRAIN_TIME_MS *
                      ELITE_JONIN_JUTSU_TRAIN_TIME_MULTIPLIER) /
                      3_600_000}{" "}
                    hours per level. Training Grounds cap: level {JUTSU_LEVEL_CAP}.
                  </p>
                )}
                {!isPending && maxLevelCount > 1 && (
                  <div className="mb-3 rounded-lg bg-slate-100 p-3 dark:bg-slate-800">
                    <label
                      htmlFor="jutsu-level-count"
                      className="mb-2 block font-medium text-sm"
                    >
                      Levels to {isQueueing ? "queue" : "train"} (Max: {maxLevelCount})
                    </label>
                    {/* A short centred count beside its explanation reads as a value, not an empty field. */}
                    <div className="flex items-center gap-3">
                      <NumberInput
                        id="jutsu-level-count"
                        inputMode="numeric"
                        min={1}
                        max={maxLevelCount}
                        value={levelCount}
                        onValueChange={setLevelCount}
                        emptyFallback={1}
                        className="w-20 shrink-0 text-center text-base tabular-nums"
                      />
                      <p className="min-w-0 flex-1 text-muted-foreground text-xs">
                        {count > 1
                          ? `Levels ${level + 1}-${level + count}, trained one after another. Each level is priced at the level it trains.`
                          : `Level ${level + 1}. Raise this to queue further levels of the same jutsu.`}
                      </p>
                    </div>
                  </div>
                )}
                {!isPending && isRankedFavoritable(jutsu) && (
                  <Button
                    variant="outline"
                    size="sm"
                    className="mb-3 flex items-center gap-2"
                    disabled={!rankedLoadout || isSavingFavorite}
                    onClick={() => toggleFavorite(jutsu.id)}
                  >
                    {isSavingFavorite ? (
                      <>
                        <Loader2 className="h-4 w-4 animate-spin" />
                        Saving
                      </>
                    ) : (
                      <>
                        <Star
                          className={`h-4 w-4 ${favoriteJutsuIds.includes(jutsu.id) ? "fill-yellow-400 text-yellow-400" : "text-gray-400"}`}
                        />
                        {favoriteJutsuIds.includes(jutsu.id)
                          ? "Unfavorite"
                          : "Favorite"}
                      </>
                    )}
                  </Button>
                )}
                {!isPending && (
                  <ItemWithEffects
                    item={jutsu}
                    key={jutsu.id}
                    showStatistic="jutsu"
                    showEvolutions
                  />
                )}
                {isPending && <Loader explanation={`Training ${jutsu.name}`} />}
              </div>
            </Modal>
          )}
        </div>
        {isFetchingNextPage && (
          <div
            role="status"
            className="flex items-center justify-center gap-2 py-3 text-sm"
          >
            <Loader2 aria-hidden className="h-4 w-4 animate-spin" />
            Loading more jutsu
          </div>
        )}
        {/* The list can be taller than the screen, so the loader sticks in view. Only a
            first load or a filter change covers it; later pages load below the list. */}
        {(listPriorities === null || !jutsus || isFilteringJutsus) && (
          <div className="absolute inset-0 z-10 bg-slate-950/10 backdrop-blur-sm">
            <div className="sticky top-24 flex justify-center py-16">
              <Loader explanation="Loading jutsu" />
            </div>
          </div>
        )}
      </ContentBox>
    </>
  );
};

/** Component for covert operations training (stealth & sensory) */
const CovertTraining: React.FC<TrainingProps> = (props) => {
  const { userData, timeDiff } = props;
  const { prepareUserUpdate, updateUser } = useRequiredUserInfo();

  // Stealth status derived from userData
  const stealthStatus = getStealthStatus(
    userData,
    STEALTH_SENSORY_CAP,
    STEALTH_TRAIN_GAIN_PER_MINUTE,
    timeDiff,
  );

  // Training mutation
  const { mutate: trainCovert, isPending: isTrainingCovert } =
    api.stealth.trainCovert.useMutation({
      onMutate: prepareUserUpdate,
      onSuccess: async (data, variables, revision) => {
        showActionReadinessToast(data);
        if (data.success && data.data) {
          // Derive start time from server-provided finish time to avoid clock-skew issues
          const covertTrainingStartedAt = new Date(
            data.data.covertTrainingFinishAt.getTime() - variables.minutes * 60_000,
          );
          await updateUser(
            {
              covertTrainingType: variables.type,
              covertTrainingStartedAt,
              covertTrainingMinutes: variables.minutes,
            },
            { revision, refetch: false, userRecovery: data.userRecovery },
          );
        } else {
          if (data.userRecovery) await updateUser(data, { revision });
          showMutationToast(data);
        }
      },
    });

  const { mutate: stopTraining, isPending: isStoppingTraining } =
    api.stealth.stopCovertTraining.useMutation({
      onSuccess: async (data) => {
        if (data.success && data.data) {
          const statUpdate =
            stealthStatus.covertTrainingType === "stealth"
              ? { stealth: data.data.newValue }
              : { sensory: data.data.newValue };
          await updateUser({
            covertTrainingType: null,
            covertTrainingStartedAt: null,
            covertTrainingMinutes: null,
            ...statUpdate,
          });
        } else {
          showMutationToast(data);
        }
      },
    });

  const { mutate: cancelTraining, isPending: isCancellingTraining } =
    api.stealth.cancelCovertTraining.useMutation({
      onSuccess: async (data) => {
        if (data.success) {
          await updateUser({
            covertTrainingType: null,
            covertTrainingStartedAt: null,
            covertTrainingMinutes: null,
          });
        } else {
          showMutationToast(data);
        }
      },
    });

  // Check if currently training
  const isTraining = !!stealthStatus.covertTrainingType;
  const trainingType = stealthStatus.covertTrainingType;
  const trainingFinishAt = stealthStatus.covertTrainingFinishAt;
  const trainingGain = stealthStatus.covertTrainingGain;

  return (
    <ContentBox
      title="Covert Operations"
      subtitle="Stealth & Sensory Training"
      initialBreak={true}
    >
      <div className="space-y-6">
        {/* Training Overlay - shown when training is in progress */}
        {isTraining && trainingFinishAt && (
          <div className="relative rounded-lg border bg-background p-6">
            <div className="flex flex-col items-center justify-center space-y-4 text-center">
              <div className="font-semibold text-lg">
                Training {trainingType === "stealth" ? "Stealth" : "Sensory"}
              </div>
              <div className="font-bold text-3xl">
                <Countdown targetDate={trainingFinishAt} timeDiff={timeDiff} />
              </div>
              {trainingGain && (
                <div className="text-muted-foreground text-sm">
                  Expected gain: +{trainingGain.toFixed(0)} points
                </div>
              )}
              <div className="flex gap-2">
                <Button onClick={() => stopTraining()} disabled={isStoppingTraining}>
                  {isStoppingTraining ? "Collecting..." : "Collect Reward"}
                </Button>
                <Button
                  variant="outline"
                  onClick={() => cancelTraining()}
                  disabled={isCancellingTraining}
                >
                  <XCircle className="mr-1 h-4 w-4" />
                  {isCancellingTraining ? "Cancelling..." : "Cancel"}
                </Button>
              </div>
            </div>
          </div>
        )}

        {/* Skill sections - hidden when training */}
        {!isTraining &&
          (["stealth", "sensory"] as const).map((type) => (
            <CovertStatCard
              key={type}
              kind={type}
              status={stealthStatus}
              actions={[10, 30].map((minutes) => (
                <Button
                  key={minutes}
                  onClick={() => trainCovert({ type, minutes })}
                  disabled={
                    isTrainingCovert ||
                    (stealthStatus[type] / STEALTH_SENSORY_CAP) * 100 >= 100
                  }
                  className="w-full"
                >
                  <Timer className="mr-1 h-4 w-4" />
                  {isTrainingCovert ? "Starting..." : `Train ${minutes} min`}
                </Button>
              ))}
            />
          ))}

        {/* Info Box */}
        <div className="rounded-lg border border-border bg-muted p-4 text-sm">
          <h4 className="mb-2 font-bold">How Covert Operations Work</h4>
          <ul className="list-inside list-disc space-y-1 text-muted-foreground">
            <li>
              <b>Stealth:</b> Go undetected in enemy territory. Higher stat = longer
              duration and better chance to stay hidden when performing actions.
            </li>
            <li>
              <b>Sensory:</b> Detect stealthed enemies. Higher stat = better detection
              chance and shorter cooldown.
            </li>
            <li>Actions like attacking or robbing may break your stealth.</li>
            <li>Being attacked will always break your stealth.</li>
          </ul>
        </div>
      </div>
    </ContentBox>
  );
};

/**
 * Training captcha check: the server-rendered image, a control that swaps it for a new
 * one, and an answer field. A correct answer covers training for the grace window.
 */
const TrainingCaptchaGate: React.FC<{
  svg: string;
  className?: string;
  onVerified?: () => void;
}> = ({ svg, className, onVerified }) => {
  const utils = api.useUtils();
  const [guess, setGuess] = useState("");
  const { mutate: refreshCaptcha, isPending: isRefreshing } =
    api.misc.refreshCaptcha.useMutation({
      onSuccess: async (result) => {
        if (!result.success) {
          showMutationToast(result);
          return;
        }
        await utils.misc.getCaptcha.invalidate();
        setGuess("");
      },
    });
  const { mutate: verifyCaptcha, isPending: isVerifying } =
    api.misc.verifyCaptcha.useMutation({
      onSuccess: async (result) => {
        // A wrong answer consumes the captcha, so either way a fresh state is fetched
        await utils.misc.getCaptcha.invalidate();
        setGuess("");
        if (!result.success) {
          showMutationToast(result);
          return;
        }
        onVerified?.();
      },
    });
  return (
    <div
      className={cn("bg-card rounded-xl border p-4 text-center shadow-sm", className)}
    >
      <div className="flex items-center justify-center gap-2">
        <ShieldCheck className="h-5 w-5 text-primary" />
        <p className="font-semibold">Quick check</p>
      </div>
      <p className="mt-1 text-muted-foreground text-sm">
        Type the characters below to keep training. One check covers the next{" "}
        {TRAINING_CAPTCHA_SOLVED_GRACE_MINUTES} minutes.
      </p>
      <div className="mt-3 flex items-center justify-center gap-2">
        {/* biome-ignore lint/performance/noImgElement: SVG captcha requires img element for data URI */}
        <img
          alt="Captcha: type these characters into the field below"
          className="h-auto min-w-0 max-w-full rounded-lg border"
          src={`data:image/svg+xml;utf8,${encodeURIComponent(svg)}`}
        />
        <Button
          type="button"
          size="icon"
          variant="outline"
          className="shrink-0"
          aria-label="New captcha"
          title="New captcha"
          disabled={isRefreshing || isVerifying}
          onClick={() => refreshCaptcha()}
        >
          <RefreshCw className={cn("h-4 w-4", isRefreshing && "animate-spin")} />
        </Button>
      </div>
      <form
        className="mt-3 flex gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          if (guess.trim()) verifyCaptcha({ guess });
        }}
      >
        <Input
          aria-label="Captcha answer"
          placeholder="Your answer"
          className="text-center font-mono uppercase tracking-[0.3em] placeholder:font-sans placeholder:normal-case placeholder:tracking-normal"
          autoCapitalize="none"
          autoComplete="off"
          autoCorrect="off"
          spellCheck={false}
          maxLength={20}
          value={guess}
          onChange={(e) => setGuess(e.target.value)}
        />
        <Button type="submit" disabled={!guess.trim() || isVerifying}>
          {isVerifying ? "Checking…" : "Verify"}
        </Button>
      </form>
    </div>
  );
};

/** Each tile gets its own art; the per-type images are matched by look, not by name */
const getTrainingImage = (stat: CombatStatName | TimedMasteryName) => {
  if (isInArray(stat, BasicElementName)) return getElementImg(stat);
  switch (stat) {
    case "intelligence":
      return IMG_TRAIN_INTELLIGENCE;
    case "willpower":
      return IMG_TRAIN_WILLPOWER;
    case "strength":
      return IMG_TRAIN_STRENGTH;
    case "speed":
      return IMG_TRAIN_SPEED;
    case "offence":
      return IMG_TRAIN_TAI_DEF;
    case "defence":
      return IMG_TRAIN_NIN_DEF;
    case "ninjutsuMastery":
      return IMG_TRAIN_NIN_OFF;
    case "genjutsuMastery":
      return IMG_TRAIN_GEN_OFF;
    case "taijutsuMastery":
      return IMG_TRAIN_TAI_OFF;
    case "bukijutsuMastery":
      return IMG_TRAIN_BUKI_OFF;
    case "bloodlineMastery":
      return IMG_TRAIN_GEN_DEF;
    case "sageMastery":
      return IMG_TRAIN_BUKI_DEF;
  }
};

const currentTrainingEnergy = (
  userData: NonNullable<UserWithRelations>,
  timeDiff: number,
) => Math.floor(trainingEnergyNow(userData, timeDiff));

const getTrainingLabel = (stat: CombatStatName | TimedMasteryName) => {
  switch (stat) {
    case "offence":
      return "Offence";
    case "defence":
      return "Defence";
    case "ninjutsuMastery":
      return "Ninjutsu";
    case "genjutsuMastery":
      return "Genjutsu";
    case "taijutsuMastery":
      return "Taijutsu";
    case "bukijutsuMastery":
      return "Bukijutsu";
    case "bloodlineMastery":
      return "Bloodline";
    case "sageMastery":
      return "Sage";
    default:
      return stat.charAt(0).toUpperCase() + stat.slice(1);
  }
};

/**
 * Training-grid tiles and the trained level of every owned jutsu. One call over the query
 * data, so the compiler reuses both while the confirm dialog's level count changes.
 */
const buildTrainableJutsuTiles = (input: {
  pages: RouterOutputs["jutsu"]["getAll"][] | undefined;
  userJutsus: RouterOutputs["jutsu"]["getUserJutsus"] | undefined;
  trainingQueue: RouterOutputs["jutsu"]["getTrainingQueue"] | undefined;
  userData: NonNullable<UserWithRelations>;
  userItems: RouterOutputs["item"]["getUserItems"] | undefined;
  favoriteJutsuIds: string[] | undefined;
  tutorialJutsu: RouterOutputs["jutsu"]["get"] | undefined;
  isJutsuPickStep: boolean;
  serverNow: number;
}) => {
  const { pages, userJutsus, trainingQueue, userData, userItems, tutorialJutsu } =
    input;
  const { isJutsuPickStep, serverNow } = input;
  const favoriteJutsuIds = input.favoriteJutsuIds ?? [];
  const userJutsuById = new Map(
    (userJutsus ?? []).map((owned) => [owned.jutsuId, owned]),
  );

  const masteries = effectiveMasteries({
    ...userData,
    items: userItems ?? [],
  });

  const userJutsuCounts = userJutsus?.map((userJutsu) => {
    return {
      id: userJutsu.jutsuId,
      quantity: isJutsuInTraining(userJutsu, serverNow)
        ? userJutsu.level - 1
        : userJutsu.level,
    };
  });

  // Jutsu in active training or waiting in the queue, shown right after favorites
  const trainingJutsuIds = new Set([
    ...(userJutsus ?? [])
      .filter((uj) => isJutsuInTraining(uj, serverNow))
      .map((uj) => uj.jutsuId),
    ...(trainingQueue?.waiting ?? []).map((job) => job.jutsuId),
  ]);

  // Collect all ancestor jutsu IDs that the user has evolved past
  const evolvedAncestorIds = new Set<string>();
  for (const uj of userJutsus ?? []) {
    for (const id of uj.ancestorIds) evolvedAncestorIds.add(id);
  }

  // Filtering jutsus. A jutsu learned after the opening pages shifts later offset pages
  // by one, so a row can arrive twice until the catalogue rereads.
  const seenJutsuIds = new Set<string>();
  const alljutsus =
    pages
      ?.flatMap((page) => page.data)
      .filter((j) => !seenJutsuIds.has(j.id) && seenJutsuIds.add(j.id))
      .filter((j) => {
        if (j.parentJutsuId)
          return (
            // Training/leveling is item-free, so ignore the bloodline item requirement here
            canUseJutsu(j, userData, true, masteries, true) && userJutsuById.has(j.id)
          );
        return canTrainJutsu(j, userData, masteries);
      })
      .filter((j) => !evolvedAncestorIds.has(j.id))
      .filter(
        (j) => userJutsuById.has(j.id) || !isJutsuTrainToLearnRestricted(j.jutsuType),
      )
      .map((j) => {
        const uj = userJutsuById.get(j.id);
        return {
          ...j,
          level: uj?.level || 0,
          highlight: isJutsuPickStep && j.id === TUTORIAL_JUTSU_ID,
          isFavorite: favoriteJutsuIds.includes(j.id),
        };
      })
      .filter((j) => j.level < JUTSU_LEVEL_CAP)
      // Favorites first, then jutsu in training/queued, then highest level
      .sort(
        (a, b) =>
          Number(b.isFavorite) - Number(a.isFavorite) ||
          Number(trainingJutsuIds.has(b.id)) - Number(trainingJutsuIds.has(a.id)) ||
          b.level - a.level,
      ) ?? [];

  const tutorialJutsuLevel =
    userJutsus?.find((uj) => uj.jutsuId === TUTORIAL_JUTSU_ID)?.level || 0;
  if (
    isJutsuPickStep &&
    tutorialJutsu &&
    canTrainJutsu(tutorialJutsu, userData, masteries) &&
    // The list drops capped jutsu; pinning one back would show a tile whose
    // confirm modal can only say "Level capped".
    tutorialJutsuLevel < JUTSU_LEVEL_CAP &&
    !alljutsus.some((j) => j.id === tutorialJutsu.id)
  ) {
    alljutsus.unshift({
      // jutsu.get carries no relations, unlike the paginated jutsu.getAll rows
      bloodline: null,
      ...tutorialJutsu,
      level: tutorialJutsuLevel,
      highlight: true,
      isFavorite: favoriteJutsuIds.includes(tutorialJutsu.id),
    });
  } else if (isJutsuPickStep) {
    const pinnedIdx = alljutsus.findIndex((j) => j.id === TUTORIAL_JUTSU_ID);
    if (pinnedIdx > 0) {
      const [pinned] = alljutsus.splice(pinnedIdx, 1);
      if (pinned) alljutsus.unshift(pinned);
    }
  }

  return { alljutsus, userJutsuCounts };
};

/** Stats gained from an Energy amount before training bonuses, rounded for a preview. */
const formatTrainingGain = (energy: number) =>
  Math.max(1, Math.round(energy * STATS_PER_ENERGY)).toLocaleString();
