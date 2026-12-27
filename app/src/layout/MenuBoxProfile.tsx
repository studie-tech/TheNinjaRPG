import { useAtomValue } from "jotai";
import {
  Atom,
  ClipboardList,
  EyeOff,
  Flame,
  Gem,
  Hammer,
  House,
  LayoutList,
  Medal,
  ScanSearch,
  ShieldAlert,
  ShieldCheck,
  Star,
  Stethoscope,
  Swords,
  Utensils,
} from "lucide-react";
import React, { useEffect, useMemo, useState } from "react";
import { api } from "@/app/_trpc/client";
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import type { UserStatuses } from "@/drizzle/constants";
import {
  ELITE_JONIN_BRACKET,
  ERRANDS_PER_DAY,
  MASTERY_QUEUE_KIND_LABELS,
  MAX_EXPERIENCE_LEVEL,
  MAX_PLAYER_LEVEL,
  MAX_PVP_BRACKET,
  MasteryQueueKinds,
  MEDICAL_MISSIONS_PER_DAY,
  MISSIONS_PER_DAY,
  PVP_MISSIONS_PER_DAY,
  SOCIAL_LINKS,
} from "@/drizzle/constants";
import { useEffectivePools } from "@/hooks/useEffectivePools";
import { useGameMenu } from "@/hooks/useGameMenu";
import { selectVillageAccess, useSectorVillage } from "@/hooks/useSectorVillage";
import AvatarImage from "@/layout/Avatar";
import Countdown from "@/layout/Countdown";
import { FighterEffects } from "@/layout/FighterEffects";
import Image from "@/layout/Image";
import LevelUpBtn from "@/layout/LevelUpBtn";
import Link from "@/layout/Link";
import { PoolStatusBars } from "@/layout/PoolStatusBars";
import { SleepToggle } from "@/layout/SleepStatus";
import StatusBar from "@/layout/StatusBar";
import {
  getExpBracket,
  levelExperienceProgress,
  levelUpBlockMessage,
  unassignedExperienceTowardLevel,
} from "@/libs/profile";
import { isBetweenPyramidBattles } from "@/libs/questRun";
import { calcCovertTrainingFinishAt } from "@/libs/stealth";
import { regenerationBuffs } from "@/libs/titles";
import { masteryTrainingEndsAt } from "@/libs/train";
import type { UserWithRelations } from "@/routers/profile";
import { useBuildingLink } from "@/screens/travel/TravelNavigationContext";
import { formatClockTime, getGameTime } from "@/utils/time";
import {
  combatPresentedBattleAtom,
  combatResultHealingAtom,
  userBattleAtom,
  useUserDataSelector,
} from "@/utils/UserContext";
import { canAccessStructure } from "@/utils/village";

/**
 * Profile sidebar. Each section selects only the profile fields it displays, so a profile
 * write re-renders the sections showing a changed value.
 */
const MenuBoxProfile: React.FC<MenuBoxProfileProps> = ({ presentation = "full" }) => {
  const isSupplemental = presentation === "supplemental";
  const { data: identity } = useUserDataSelector(selectIdentity);
  const { location } = useGameMenu();
  const hasLocation = !!location;

  return (
    <>
      <div className="flex-col items-center justify-center">
        {!isSupplemental && (
          <div className="grid grid-cols-2 items-center justify-center md:grid-cols-1">
            <Link href="/profile">
              <AvatarImage
                href={identity?.avatar}
                alt={identity?.username}
                className="theme-player-avatar"
                size={100}
                hover_effect={true}
                priority
              />
            </Link>

            <div className="pt-5">
              <ProfilePools />
              <ProfileLevel />
            </div>
          </div>
        )}
        {isSupplemental && <ProfileLevel showProgress={false} />}

        {!isSupplemental && (
          <div className="mt-4">
            <hr />
            <ProfileStanding />
            <p suppressHydrationWarning>
              <b>Time: </b> <GameClock />
            </p>
          </div>
        )}
        <ProfileBattleEffects />
        {!isSupplemental && (
          <>
            <hr className="my-2" />
            <div className="flex flex-col gap-1">
              <ProfileMoney hasLocation={hasLocation} />
              <ProfileTimers />
              <ProfileDailyActivities />
              <ProfileReputation />
              <ProfileBracket />
            </div>
          </>
        )}
      </div>
      {!isSupplemental && (
        <>
          <hr className="my-2" />
          <ProfileSocialLinks />
        </>
      )}
    </>
  );
};

export default MenuBoxProfile;

/** Community channels shared by the profile sidebar and World Centric shortcuts. */
export const ProfileSocialLinks = () => (
  <div className="flex justify-center px-2 pt-2" data-profile-social>
    {SOCIAL_LINKS.map((social) => (
      <a
        target="_blank"
        href={social.url}
        key={social.url}
        title={social.alt}
        className="hover:opacity-80"
        rel="noopener"
      >
        <Image src={social.image} width={64} height={64} alt={social.alt} />
      </a>
    ))}
  </div>
);

/** Pools and effects follow the field. Energy recovery and result healing use live state. */
const useProfileBattle = () => {
  const live = useAtomValue(userBattleAtom);
  const presented = useAtomValue(combatPresentedBattleAtom);
  return { live, battle: presented && presented.id === live?.id ? presented : live };
};

/** Health, chakra, stamina and energy, with combat values while the player fights. */
export const ProfilePools: React.FC<{ compact?: boolean; onInspect?: () => void }> = ({
  compact = false,
  onInspect,
}) => {
  const { data: userData, timeDiff } = useUserDataSelector(selectPools);
  const { live, battle } = useProfileBattle();
  const liveResult = useAtomValue(combatResultHealingAtom);
  const usesLiveResultPools =
    liveResult?.status === "current" &&
    liveResult.battleId === live?.id &&
    liveResult.userId === userData?.userId &&
    userData.status === "AWAKE" &&
    !userData.battleId;
  const battleUser = usesLiveResultPools
    ? undefined
    : battle?.usersState.find((u) => u.userId === userData?.userId);
  // Checkpoints display the carried pools without the generic hidden BATTLE bars.
  const hasBattlePools = !!battleUser || !!userData?.isBetweenPyramidBattles;
  const passiveRegeneration =
    userData?.regenerationWithoutTimedBuffs ?? userData?.regeneration;
  const poolRegenerationBuffs = regenerationBuffs({
    raidBuffs: userData?.raidBuffs,
    titles: userData?.titles,
  });

  // Calculate effective pool values with fallbacks (effectivePools → battleUser → userData)
  const pools = useEffectivePools({
    battleUser,
    usersEffects: battle?.usersEffects,
    userData,
  });

  return (
    <>
      <PoolStatusBars
        pools={pools}
        compact={compact}
        onInspect={onInspect}
        remountOnChange
        lastRegenAt={userData?.regenAt}
        regen={hasBattlePools ? 0 : passiveRegeneration}
        timedBuffs={hasBattlePools ? undefined : poolRegenerationBuffs}
        status={hasBattlePools ? "AWAKE" : userData?.status}
        timeDiff={timeDiff}
      />
      <div id="tutorial-sidebar-energy">
        <StatusBar
          title="EP"
          resourceName="Energy"
          compact={compact}
          onInspect={onInspect}
          tooltip="Energy continues recovering during combat and is credited when you leave."
          combatRegenerationPeriods={
            userData?.status === "BATTLE" && live?.id === userData.battleId
              ? (live.extraState.energyRegenerationPeriods?.[userData.userId] ?? [])
              : undefined
          }
          timedBuffs={poolRegenerationBuffs}
          color="bg-violet-500"
          showText
          lastRegenAt={userData?.regenAt}
          regen={
            userData?.status === "BATTLE" && live?.id === userData.battleId
              ? (live.extraState.energyRegeneration?.[userData.userId] ??
                userData.regeneration)
              : passiveRegeneration
          }
          status={
            userData && ["BATTLE", "HOSPITALIZED", "TRAVEL"].includes(userData.status)
              ? "AWAKE"
              : userData?.status
          }
          current={userData?.curEnergy}
          total={userData?.maxEnergy}
          timeDiff={timeDiff}
        />
      </div>
    </>
  );
};

/** Experience toward the next level, the level-up action or Elite Jonin milestones. */
export const ProfileLevel: React.FC<{
  compact?: boolean;
  onInspect?: () => void;
  showProgress?: boolean;
}> = ({ compact = false, onInspect, showProgress = true }) => {
  const { data: userData } = useUserDataSelector(selectLevel);
  const assignExperienceAction =
    !compact && userData && userData.unassignedExperience > 0 ? (
      <TooltipProvider>
        <Tooltip>
          <TooltipTrigger asChild>
            <Link
              href="/profile/experience"
              aria-label={`Assign XP: ${userData.unassignedExperience.toLocaleString()} unassigned experience`}
              className="shrink-0 rounded-sm text-sm leading-none font-semibold text-orange-700 underline decoration-dotted underline-offset-2 hover:text-orange-600 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-orange-500 dark:text-orange-400 dark:hover:text-orange-300"
            >
              Assign XP
            </Link>
          </TooltipTrigger>
          <TooltipContent>
            {userData.unassignedExperience.toLocaleString()} unassigned XP. Assign it to
            your stats to progress toward your next level.
          </TooltipContent>
        </Tooltip>
      </TooltipProvider>
    ) : null;
  if (!compact && userData?.rank === "ELITE JONIN")
    return (
      <Link href="/academy" className="block text-center text-sm underline">
        Milestones: {Math.max(0, userData.level - MAX_EXPERIENCE_LEVEL)}/
        {MAX_PLAYER_LEVEL - MAX_EXPERIENCE_LEVEL}
      </Link>
    );
  if (!compact && userData?.canLevelUp) return <LevelUpBtn />;
  return (
    <>
      {(showProgress || compact) && (
        <StatusBar
          title="XP"
          resourceName="Experience"
          compact={compact}
          onInspect={onInspect}
          tooltip={
            userData?.canLevelUp
              ? "Ready to level up in your player menu"
              : userData?.rank === "ELITE JONIN"
                ? "Elite Jonin milestones are available at the Academy"
                : "Experience required for next level"
          }
          color="bg-yellow-500"
          showText={true}
          labelAction={assignExperienceAction}
          regen={0}
          status={userData?.status}
          current={userData?.earnedExperience ?? 0}
          total={userData?.requiredExperience}
        />
      )}
      {!showProgress && assignExperienceAction}
    </>
  );
};

/** Status and village. */
const ProfileStanding = () => {
  const { data: userData } = useUserDataSelector(selectStanding);
  return (
    <>
      <p className="mt-2 flex flex-row flex-wrap items-center">
        <b>Status:</b>
        <span className="ml-1">
          <StatusLink status={userData?.status ?? "UNKNOWN"} />
        </span>
      </p>
      {userData?.villageName && (
        <p className="flex flex-row">
          <b>Village: </b>{" "}
          <Link href="/village" className="ml-1 hover:text-orange-500">
            {userData.villageName}
          </Link>
        </p>
      )}
    </>
  );
};

/** Experience-based PvP bracket and its existing attack-range guidance. */
export const ProfileBracket: React.FC<{ compact?: boolean }> = ({
  compact = false,
}) => {
  const { data: userData } = useUserDataSelector((user) => ({
    bracket: getExpBracket(user.experience, user.rank),
    isEliteJonin: user.rank === "ELITE JONIN",
  }));
  if (!userData) return null;
  return (
    <TooltipProvider>
      <Tooltip>
        <TooltipTrigger asChild>
          {compact ? (
            <button type="button" aria-label={`PvP bracket: ${userData.bracket}`}>
              <Swords aria-hidden />
              <span data-player-summary-label>PvP bracket</span>
              {userData.bracket}
            </button>
          ) : (
            <p className="cursor-default">
              <b>Bracket: </b>
              {userData.bracket}/{MAX_PVP_BRACKET}
            </p>
          )}
        </TooltipTrigger>
        <TooltipContent side="bottom" className="max-w-72">
          {userData.isEliteJonin ? (
            <>
              Elite Jonin use bracket {ELITE_JONIN_BRACKET}. Your fights are limited to
              brackets {ELITE_JONIN_BRACKET - 1} and {ELITE_JONIN_BRACKET}, including
              during wars or when immunity is lifted.
            </>
          ) : (
            <>
              PvP bracket based on experience (Academy & Genin are bracket 0). You can
              freely attack players in your bracket, one bracket below, or higher.
              Attacking Elite Jonin requires bracket {ELITE_JONIN_BRACKET - 1} or{" "}
              {ELITE_JONIN_BRACKET}. Other players more than one bracket below are
              protected unless their immunity is lifted or both sides are active war
              participants.
            </>
          )}
        </TooltipContent>
      </Tooltip>
    </TooltipProvider>
  );
};

/** Offer the action appropriate to the current status. */
export const StatusLink: React.FC<{
  status: (typeof UserStatuses)[number] | "UNKNOWN";
}> = ({ status }) => {
  switch (status) {
    case "BATTLE":
      return (
        <Link href="/combat" className="flex flex-row hover:text-orange-500">
          BATTLE <ShieldCheck className="ml-1 h-6 w-6 hover:text-orange-500" />
        </Link>
      );
    case "QUEUED":
      return (
        <span className="flex flex-row hover:text-orange-500">
          QUEUED <Swords className="ml-1 h-6 w-6 hover:text-orange-500" />
        </span>
      );
    case "AWAKE":
    case "ASLEEP":
      return (
        <span className="inline-flex items-stretch gap-2 align-middle pointer-coarse:gap-4">
          <SleepToggle status={status} />
          <HomeShortcut />
        </span>
      );
    default:
      return <span>{status}</span>;
  }
};

/** Open the residence from the sectors where its page admits the player. */
const HomeShortcut: React.FC = () => {
  const { data: userData } = useUserDataSelector(selectVillageAccess);
  const { sectorVillage } = useSectorVillage(userData);
  if (!userData) return null;
  if (!userData.isOutlaw && !canAccessStructure(userData, "/home", sectorVillage))
    return null;
  return (
    <Link
      href="/home"
      title="Home"
      aria-label="Home"
      className="inline-flex items-center rounded-md border border-border bg-muted px-2 text-foreground hover:brightness-110 focus-visible:outline-2"
    >
      <House className="size-4" aria-hidden />
    </Link>
  );
};

/** Effects active on the player in the current battle. */
const ProfileBattleEffects: React.FC = () => {
  const { data: userId } = useUserDataSelector(selectUserId);
  const { battle } = useProfileBattle();
  const battleUser = battle?.usersState.find((u) => u.userId === userId);
  if (!battle || !battleUser) return null;
  return (
    <>
      <hr className="my-2" />
      <FighterEffects key={battle.id} battle={battle} user={battleUser} />
    </>
  );
};

/** Money on hand, linked to the bank inside a location. */
export const ProfileMoney: React.FC<{ hasLocation: boolean; compact?: boolean }> = ({
  hasLocation,
  compact = false,
}) => {
  const buildingLink = useBuildingLink();
  const { data: money } = useUserDataSelector(selectMoney);
  return (
    <TooltipProvider>
      <Tooltip>
        <TooltipTrigger asChild>
          <Link
            aria-label={`Money on hand: ${money?.toLocaleString() ?? "Loading"}`}
            {...buildingLink(hasLocation ? "/bank" : "/profile")}
            className="w-full hover:text-orange-500"
          >
            <div className="flex flex-row items-center">
              <p className="mr-3 text-xl">両</p>
              {compact ? (
                <>
                  <span data-player-summary-label>Money</span>
                  <span data-player-summary-short-value>
                    {money === undefined ? "??" : compactNumberFormat.format(money)}
                  </span>
                  <span data-player-summary-full-value>
                    {money?.toLocaleString() ?? "??"}
                  </span>
                </>
              ) : (
                (money?.toLocaleString() ?? "??")
              )}
            </div>
          </Link>
        </TooltipTrigger>
        <TooltipContent>Money on hand</TooltipContent>
      </Tooltip>
    </TooltipProvider>
  );
};

/** Meals, immunities and every running training or crafting countdown. */
export const ProfileTimers: React.FC<{ compact?: boolean }> = ({ compact = false }) => {
  const {
    data: userData,
    timeDiff,
    canReadAccount,
  } = useUserDataSelector(selectTimers);
  const [now, setNow] = useState(Date.now);
  const refreshTime = () => setNow(Date.now());
  const utils = api.useUtils();

  // Queued crafts settled by getUser decide which crafting timer runs.
  const { data: sidebarTimers } = api.profile.getSidebarTimers.useQuery(undefined, {
    enabled: !!userData,
  });
  const trainingJutsu = sidebarTimers?.jutsuTraining;
  const { data: timedBuffs } = api.raids.getUserRaidBuffs.useQuery(undefined, {
    enabled: canReadAccount,
  });
  // Server only returns unexpired buffs; Countdown handles expiry + refetch
  const mealBuffs = timedBuffs?.buffs.filter((buff) => buff.itemId) ?? [];

  /** Finish time for stealth or sensory training at the training grounds */
  const covertTrainingFinishAt = userData?.covertTrainingType
    ? calcCovertTrainingFinishAt(
        userData.covertTrainingStartedAt,
        userData.covertTrainingMinutes,
      )
    : null;

  const activeItemCraftingTimer = sidebarTimers?.crafting;
  const activeImbuementTimer = sidebarTimers?.imbuement;
  /** A finished craft or imbuement changes the inventory and the next sidebar timer. */
  const refreshItemTimers = async () => {
    await Promise.all([
      utils.item.getUserItems.invalidate(),
      utils.profile.getSidebarTimers.invalidate(),
    ]);
  };

  const immunitySecsLeft = useSecondsUntil(userData?.immunityUntil, now, timeDiff);
  const bracketImmunitySecsLeft = useSecondsUntil(
    userData?.bracketImmunityLiftedUntil,
    now,
    timeDiff,
  );
  const warParticipantSecsLeft = useSecondsUntil(
    userData?.warParticipantUntil,
    now,
    timeDiff,
  );

  return (
    <>
      {mealBuffs.map((buff) => (
        <TooltipProvider key={buff.id}>
          <Tooltip>
            <TooltipTrigger className="w-full">
              <div className="flex flex-row items-center">
                <Utensils className="mr-2 h-6 w-6" />
                <span>
                  {!compact && <>Meal: </>}
                  {compact && <span data-player-summary-label>Meal</span>}
                  <Countdown
                    format={compact ? formatBracketedClock : undefined}
                    targetDate={buff.expiresAt}
                    timeDiff={timeDiff}
                    onEndShow="Expired"
                    // UserContext refreshes the profile at every buff expiry.
                    onFinish={async () => {
                      refreshTime();
                      await utils.raids.getUserRaidBuffs.invalidate();
                    }}
                  />
                </span>
              </div>
            </TooltipTrigger>
            <TooltipContent>Meal effect: {buff.item?.name ?? "Meal"}</TooltipContent>
          </Tooltip>
        </TooltipProvider>
      ))}
      {userData && immunitySecsLeft > 0 && (
        <TooltipProvider>
          <Tooltip>
            <TooltipTrigger className="w-full">
              <div className="flex flex-row items-center">
                <ShieldCheck className="mr-2 h-6 w-6" />
                {compact && <span data-player-summary-label>PvP immunity</span>}
                <Countdown
                  targetDate={userData.immunityUntil}
                  timeDiff={timeDiff}
                  format={formatBracketedClock}
                  onFinish={refreshTime}
                />
              </div>
            </TooltipTrigger>
            <TooltipContent>Immune from PvP attacks</TooltipContent>
          </Tooltip>
        </TooltipProvider>
      )}
      {userData && !userData.battleId && bracketImmunitySecsLeft > 0 && (
        <TooltipProvider>
          <Tooltip>
            <TooltipTrigger className="w-full">
              <div className="flex flex-row items-center text-orange-500">
                <ShieldAlert className="mr-2 h-6 w-6" />
                {compact && (
                  <span data-player-summary-label>Bracket immunity lifted</span>
                )}
                <Countdown
                  targetDate={userData.bracketImmunityLiftedUntil}
                  timeDiff={timeDiff}
                  format={formatBracketedClock}
                  onFinish={refreshTime}
                />
              </div>
            </TooltipTrigger>
            <TooltipContent>Bracket Immunity Lifted</TooltipContent>
          </Tooltip>
        </TooltipProvider>
      )}
      {userData && !userData.battleId && warParticipantSecsLeft > 0 && (
        <TooltipProvider>
          <Tooltip>
            <TooltipTrigger className="w-full">
              <div className="flex flex-row items-center text-red-500">
                <Swords className="mr-2 h-6 w-6" />
                {compact && <span data-player-summary-label>War participant</span>}
                <Countdown
                  targetDate={userData.warParticipantUntil}
                  timeDiff={timeDiff}
                  format={formatBracketedClock}
                  onFinish={refreshTime}
                />
              </div>
            </TooltipTrigger>
            <TooltipContent>War Participant</TooltipContent>
          </Tooltip>
        </TooltipProvider>
      )}
      {userData &&
        MasteryQueueKinds.map((kind) => {
          const endsAt = masteryTrainingEndsAt(userData, kind);
          const Icon = kind === "ELEMENT" ? Flame : Medal;
          return endsAt ? (
            <SidebarTimerRow
              showSummaryLabel={compact}
              key={kind}
              icon={<Icon className="mr-2 h-6 w-6" />}
              href="/traininggrounds"
              tooltip={<>{MASTERY_QUEUE_KIND_LABELS[kind]} training</>}
            >
              <Countdown
                targetDate={endsAt}
                timeDiff={timeDiff}
                format={compact ? formatBracketedClock : undefined}
              />
            </SidebarTimerRow>
          ) : null;
        })}
      {trainingJutsu && (
        <SidebarTimerRow
          showSummaryLabel={compact}
          icon={<Atom className="mr-2 h-6 w-6" />}
          href="/traininggrounds"
          tooltip={
            <>
              Training {trainingJutsu.name} to level {trainingJutsu.level}
            </>
          }
        >
          <Countdown
            format={compact ? formatBracketedClock : undefined}
            targetDate={trainingJutsu.finishTraining}
            timeDiff={timeDiff}
            onFinish={async () => {
              await Promise.all([
                utils.jutsu.getUserJutsus.invalidate(),
                utils.profile.getSidebarTimers.invalidate(),
              ]);
            }}
          />
        </SidebarTimerRow>
      )}
      {userData?.covertTrainingType && covertTrainingFinishAt && (
        <SidebarTimerRow
          showSummaryLabel={compact}
          icon={
            userData.covertTrainingType === "stealth" ? (
              <EyeOff className="mr-2 h-6 w-6" />
            ) : (
              <ScanSearch className="mr-2 h-6 w-6" />
            )
          }
          href="/traininggrounds"
          tooltip={
            userData.covertTrainingType === "stealth"
              ? "Stealth training"
              : "Sensory training"
          }
        >
          <Countdown
            format={compact ? formatBracketedClock : undefined}
            targetDate={covertTrainingFinishAt}
            timeDiff={timeDiff}
            onFinish={async () => {
              await utils.profile.getUser.invalidate();
            }}
          />
        </SidebarTimerRow>
      )}
      {activeItemCraftingTimer && (
        <SidebarTimerRow
          showSummaryLabel={compact}
          icon={<Hammer className="mr-2 h-6 w-6" />}
          href="/occupation"
          tooltip={<>Crafting {activeItemCraftingTimer.itemName}</>}
        >
          <Countdown
            format={compact ? formatBracketedClock : undefined}
            targetDate={activeItemCraftingTimer.craftingFinishedAt}
            timeDiff={timeDiff}
            onFinish={refreshItemTimers}
          />
        </SidebarTimerRow>
      )}
      {activeImbuementTimer && (
        <SidebarTimerRow
          showSummaryLabel={compact}
          icon={<Gem className="mr-2 h-6 w-6" />}
          href="/occupation"
          tooltip={
            <>
              {activeImbuementTimer.service === "DISIMBUE" ? "Removing" : "Imbuing"}{" "}
              {activeImbuementTimer.imbuedName}{" "}
              {activeImbuementTimer.service === "DISIMBUE" ? "from" : "onto"}{" "}
              {activeImbuementTimer.targetName}
            </>
          }
        >
          <Countdown
            format={compact ? formatBracketedClock : undefined}
            targetDate={activeImbuementTimer.craftingFinishedAt}
            timeDiff={timeDiff}
            onFinish={refreshItemTimers}
          />
        </SidebarTimerRow>
      )}
    </>
  );
};

/** Daily missions, errands, medical and PvP missions still open today. */
export const ProfileDailyActivities: React.FC<{ compact?: boolean }> = ({
  compact = false,
}) => {
  const { data: userData } = useUserDataSelector(selectDailyActivities);
  return (
    <>
      {userData &&
        [
          {
            icon: LayoutList,
            name: "Missions",
            done: userData.dailyMissions,
            limit: MISSIONS_PER_DAY,
            tooltip: "Daily missions to complete",
          },
          {
            icon: ClipboardList,
            name: "Errands",
            done: userData.dailyErrands ?? 0,
            limit: ERRANDS_PER_DAY,
            tooltip: "Daily errands to complete",
          },
          {
            icon: Stethoscope,
            name: "Medical",
            done: userData.dailyMedicalMissions ?? 0,
            limit: MEDICAL_MISSIONS_PER_DAY,
            tooltip: "Daily medical missions to complete",
          },
          {
            icon: Swords,
            name: "PvP missions",
            done: userData.dailyPvpMissions ?? 0,
            limit: PVP_MISSIONS_PER_DAY,
            tooltip: "Daily PvP missions to complete",
          },
        ].map(({ icon: Icon, done, limit, tooltip, name }) =>
          done < limit ? (
            <SidebarLinkRow
              key={tooltip}
              href="/missionhall"
              tooltip={tooltip}
              label={`${tooltip}: ${done} / ${limit}`}
            >
              <Icon className="mr-2 h-6 w-6" />{" "}
              {compact && <span data-player-summary-label>{name}</span>}
              {compact ? `${done}/${limit}` : `${done} / ${limit}`}
            </SidebarLinkRow>
          ) : null,
        )}
    </>
  );
};

/** Reputation points, linked to the black market. */
export const ProfileReputation: React.FC<{ compact?: boolean }> = ({
  compact = false,
}) => {
  const { data: reputationPoints } = useUserDataSelector(selectReputationPoints);
  return (
    <SidebarLinkRow
      href="/points"
      tooltip="Reputation points for use in black market"
      label={`Reputation points: ${reputationPoints?.toLocaleString() ?? "Loading"}`}
    >
      <Star className="mr-2 h-6 w-6" />{" "}
      {compact ? (
        <>
          <span data-player-summary-label>Reputation</span>
          <span data-player-summary-short-value>
            {reputationPoints === undefined
              ? "??"
              : compactNumberFormat.format(reputationPoints)}
          </span>
          <span data-player-summary-full-value>
            {reputationPoints?.toLocaleString() ?? "??"}
          </span>
        </>
      ) : (
        (reputationPoints?.toLocaleString() ?? "??")
      )}
    </SidebarLinkRow>
  );
};

/** Sidebar row whose countdown links to the page running the timer. */
const SidebarTimerRow: React.FC<{
  icon: React.ReactNode;
  href: string;
  tooltip: React.ReactNode;
  showSummaryLabel?: boolean;
  children: React.ReactNode;
}> = ({ icon, href, tooltip, children, showSummaryLabel = false }) => (
  <TooltipProvider>
    <Tooltip>
      <TooltipTrigger className="w-full">
        <div className="flex flex-row items-center hover:text-orange-500">
          {icon}
          {showSummaryLabel && <span data-player-summary-label>{tooltip}</span>}
          <Link href={href}>{children}</Link>
        </div>
      </TooltipTrigger>
      <TooltipContent>{tooltip}</TooltipContent>
    </Tooltip>
  </TooltipProvider>
);

/** Sidebar row linked as a whole to the page where the value is used. */
const SidebarLinkRow: React.FC<{
  href: string;
  tooltip: string;
  label?: string;
  children: React.ReactNode;
}> = ({ href, tooltip, label = tooltip, children }) => {
  const buildingLink = useBuildingLink();
  return (
    <TooltipProvider delayDuration={50}>
      <Tooltip>
        <TooltipTrigger asChild>
          <Link
            {...buildingLink(href)}
            aria-label={label}
            className="w-full hover:text-orange-500"
          >
            <div className="flex flex-row items-center">{children}</div>
          </Link>
        </TooltipTrigger>
        <TooltipContent>{tooltip}</TooltipContent>
      </Tooltip>
    </TooltipProvider>
  );
};

/** A live text node keeps UTC clock ticks outside the surrounding React tree. */
export const GameClock: React.FC = () => {
  const clock = React.useRef<HTMLSpanElement>(null);
  useEffect(() => {
    const update = () => {
      const label = clock.current,
        time = getGameTime();
      if (label && label.textContent !== time) label.textContent = time;
    };
    update();
    const interval = setInterval(update, 1000);
    return () => clearInterval(interval);
  }, []);
  return (
    <span ref={clock} suppressHydrationWarning>
      {getGameTime()}
    </span>
  );
};

/**
 * Seconds left until the server time `until` on the parent clock, which the row's Countdown
 * advances on expiry. A new snapshot may already have expired since that clock last moved,
 * so a change of `until` also reads the current time.
 */
const useSecondsUntil = (
  until: Date | null | undefined,
  now: number,
  timeDiff: number,
) => {
  const untilMs = until ? until.getTime() + timeDiff : 0;
  const secsAtSnapshot = useMemo(
    () => Math.max(0, (untilMs - Date.now()) / 1000),
    [untilMs],
  );
  return Math.min(secsAtSnapshot, Math.max(0, (untilMs - now) / 1000));
};

/** Wrap a remaining duration in the sidebar's bracketed clock notation. */
const formatBracketedClock = (msLeft: number) => `[${formatClockTime(msLeft)}]`;

/** Account identity shown by the avatar. */
const selectIdentity = (user: ProfileUser) => ({
  avatar: user.avatar,
  username: user.username,
});

const selectUserId = (user: ProfileUser) => user.userId;

/** Pools, their regeneration and the battle state that replaces them in combat. */
const selectPools = (user: ProfileUser) => ({
  userId: user.userId,
  status: user.status,
  battleId: user.battleId,
  isBetweenPyramidBattles: isBetweenPyramidBattles(user),
  regenAt: user.regenAt,
  regeneration: user.regeneration,
  regenerationWithoutTimedBuffs: user.regenerationWithoutTimedBuffs,
  raidBuffs: user.raidBuffs,
  titles: user.titles,
  curHealth: user.curHealth,
  maxHealth: user.maxHealth,
  curChakra: user.curChakra,
  maxChakra: user.maxChakra,
  curStamina: user.curStamina,
  maxStamina: user.maxStamina,
  curEnergy: user.curEnergy,
  maxEnergy: user.maxEnergy,
});

/** Level progress, derived here so experience-neutral writes keep the selection equal. */
const selectLevel = (user: ProfileUser) => {
  const progress = levelExperienceProgress(user);
  return {
    rank: user.rank,
    level: user.level,
    status: user.status,
    earnedExperience: progress.earned,
    requiredExperience: progress.required,
    canLevelUp: !levelUpBlockMessage(user),
    unassignedExperience: unassignedExperienceTowardLevel(user),
  };
};

const selectStanding = (user: ProfileUser) => ({
  status: user.status,
  villageName: user.village?.name,
});

const selectMoney = (user: ProfileUser) => user.money;

/** Deadlines and training sessions behind the sidebar countdowns. */
const selectTimers = (user: ProfileUser) => ({
  battleId: user.battleId,
  immunityUntil: user.immunityUntil,
  bracketImmunityLiftedUntil: user.bracketImmunityLiftedUntil,
  warParticipantUntil: user.warParticipantUntil,
  currentlyTrainingMastery: user.currentlyTrainingMastery,
  masteryTrainingStartedAt: user.masteryTrainingStartedAt,
  trainingSpeed: user.trainingSpeed,
  currentlyTrainingElement: user.currentlyTrainingElement,
  elementalTrainingStartedAt: user.elementalTrainingStartedAt,
  elementalTrainingSpeed: user.elementalTrainingSpeed,
  covertTrainingType: user.covertTrainingType,
  covertTrainingStartedAt: user.covertTrainingStartedAt,
  covertTrainingMinutes: user.covertTrainingMinutes,
});

const selectDailyActivities = (user: ProfileUser) => ({
  dailyMissions: user.dailyMissions,
  dailyErrands: user.dailyErrands,
  dailyMedicalMissions: user.dailyMedicalMissions,
  dailyPvpMissions: user.dailyPvpMissions,
});

const selectReputationPoints = (user: ProfileUser) => user.reputationPoints;

/** Short HUD balances retain their exact amounts in the accessible link label. */
const compactNumberFormat = new Intl.NumberFormat("en", {
  notation: "compact",
  maximumFractionDigits: 1,
});

type ProfileUser = NonNullable<UserWithRelations>;

export interface MenuBoxProfileProps {
  /** Supplemental sidebars show only details that the persistent character HUD omits. */
  presentation?: "full" | "supplemental";
}
