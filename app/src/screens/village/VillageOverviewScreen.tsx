"use client";

import type { LucideIcon } from "lucide-react";
import {
  Bot,
  BrickWall,
  DoorOpen,
  LockKeyhole,
  MapPinHouse,
  Pencil,
  ReceiptJapaneseYen,
  Users,
} from "lucide-react";
import type React from "react";
import { useEffect, useState } from "react";
import { api } from "@/app/_trpc/client";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import {
  VILLAGE_LEAVE_REQUIRED_RANK,
  VILLAGE_REDUCED_GAINS_DAYS,
  WAR_FACTION_MAX_SECTORS,
  WAR_VILLAGE_MAX_SECTORS,
} from "@/drizzle/constants";
import { useRefreshAt } from "@/hooks/useRefreshAt";
import { useNewSystemBadges, useStoryGuidance } from "@/hooks/useStoryGuidance";
import Building, { structureRewardEntries } from "@/layout/Building";
import Confirm from "@/layout/Confirm";
import ContentBox from "@/layout/ContentBox";
import { GroupOrders } from "@/layout/GroupOrders";
import Link from "@/layout/Link";
import Loader from "@/layout/Loader";
import { hasRequiredRank } from "@/libs/rank";
import { showMutationToast } from "@/libs/toast";
import { isFactionVillage } from "@/libs/war";
import { prettyNumber } from "@/utils/string";
import { formatDateTimeShort } from "@/utils/time";
import { useRequireInVillage } from "@/utils/UserContext";
import type { ProfileVillageStructure } from "@/utils/village";

/** Render the village screen independently of its route adapter. */
export function VillageOverviewScreen() {
  // State
  const { userData, sectorVillage, timeDiff, access, prepareUserUpdate, updateUser } =
    useRequireInVillage();
  // Newly unlocked systems, and a chapter waiting at the Academy, are marked "New".
  const newSystems = useNewSystemBadges();
  const { item: storyItem } = useStoryGuidance();
  const newRoutes = new Set<string>(newSystems.map((system) => system.route));
  if (storyItem?.kind === "chapterReady") newRoutes.add("/academy");

  // Queries
  // Background refetches keep showing the loaded village; only the first load shows a loader.
  const {
    data,
    dataUpdatedAt,
    isStale,
    isFetchedAfterMount,
    isSuccess,
    isFetching,
    refetch,
  } = api.village.get.useQuery(
    { id: sectorVillage?.id ?? "" },
    { enabled: access && !!sectorVillage },
  );
  // Raid benefits and war levels expire independently, sharing one timer across all tiles.
  const [now, setNow] = useState(Date.now);
  const structureTime = new Date(Math.max(now, dataUpdatedAt) - timeDiff);
  useRefreshAt(
    data?.villageData.structures.flatMap((s) => [
      s.temporaryLevelBonusExpiresAt,
      s.raidBoostExpiresAt,
    ]) ?? [],
    () => setNow(Date.now()),
    timeDiff,
    access,
    structureTime,
  );

  // tRPC utility
  const utils = api.useUtils();

  // Derived
  const villageData =
    userData?.isOutlaw && data?.villageData
      ? { ...data.villageData, tokens: userData.clan?.points || 0 }
      : data?.villageData;
  // The profile can see a leadership change, payout or delayed Town Hall bonus first.
  const home = userData?.village;
  const profileLeader = home?.leaderUpdatedAt.getTime() ?? 0;
  const profileEnd = home?.lastWarEndedAt?.getTime();
  const profileBonus = townHallVictoryUntil(home?.structures);
  const villageEnd = villageData?.lastWarEndedAt?.getTime() ?? 0;
  const needsBonus =
    profileEnd === villageEnd &&
    profileBonus >
      Math.max(structureTime.getTime(), townHallVictoryUntil(villageData?.structures));
  const isHome = access && !!villageData && home?.id === villageData.id;
  const needsRefresh =
    isHome &&
    (profileLeader > villageData.leaderUpdatedAt.getTime() ||
      (profileEnd ?? 0) > villageEnd ||
      needsBonus);
  // Faction succession preserves the lockout timestamp. Either snapshot can be
  // ahead, so check the leader once and trust the confirmed village response.
  const checkFactionLeader =
    isHome &&
    isFactionVillage(villageData) &&
    profileLeader === villageData.leaderUpdatedAt.getTime() &&
    home.kageId !== villageData.kageId;
  const shouldRefresh = needsRefresh || checkFactionLeader;
  useEffect(() => {
    // Replace any read started before this profile revision, once per revision.
    if (shouldRefresh) void refetch();
  }, [
    shouldRefresh,
    home?.id,
    home?.kageId,
    profileLeader,
    profileEnd,
    profileBonus,
    refetch,
  ]);

  const ownSector = userData?.village?.sector === sectorVillage?.sector;
  const notice = villageData?.notice?.content ?? "No notice at this point";
  const isKage =
    (!checkFactionLeader || (isFetchedAfterMount && isSuccess && !isFetching)) &&
    villageData?.kageId === userData?.userId;
  const title = villageData
    ? `${villageData.name}`
    : userData?.isOutlaw
      ? "Faction"
      : "Village";
  const subtitle = ownSector ? "Your Community" : `Ally of ${userData?.village?.name}`;
  const href = villageData ? `/users/village/${villageData.id}` : "/users";

  // Determine sector cap
  const maxSectors = userData?.isOutlaw
    ? WAR_FACTION_MAX_SECTORS
    : WAR_VILLAGE_MAX_SECTORS;

  // Specific structures
  const walls = villageData?.structures.find((s) => s.name === "Walls");
  const protectors = villageData?.structures.find((s) => s.name === "Protectors");

  // Mutations
  const { mutateAsync: upsertNotice, isPending: isUpdating } =
    api.kage.upsertNotice.useMutation({
      onSuccess: async (data) => {
        showMutationToast(data, { hideSuccess: true });
        if (data.success) {
          await utils.village.get.invalidate();
        }
      },
    });

  const { mutate: leaveVillage, isPending: isLeaving } =
    api.village.leaveVillage.useMutation({
      onMutate: prepareUserUpdate,
      onSuccess: async (data, _variables, revision) => {
        showMutationToast(data, { hideSuccess: true });
        if (data.success || data.userRecovery) await updateUser(data, { revision });
      },
    });

  // Loading states
  if (!userData) return <Loader explanation="Loading userdata" />;
  if (!access || !villageData) return <Loader explanation="Loading village" />;

  const showLeaveOption =
    !userData.isOutlaw &&
    ownSector &&
    hasRequiredRank(userData.rank, VILLAGE_LEAVE_REQUIRED_RANK);
  const latestRejoinBan = Object.values(userData.villageRejoinBans ?? {})
    .map((expiresAt) => new Date(expiresAt))
    .filter((expiresAt) => expiresAt.getTime() > Date.now() - timeDiff)
    .sort((a, b) => b.getTime() - a.getTime())[0];

  const shownStructures = villageData?.structures
    .filter((s) => s.hasPage !== 0)
    .filter((s) => s.showInVillagePage)
    .filter((s) => ownSector || s.allyAccess);
  const upgrade =
    isKage && userData.villageId === villageData.id
      ? {
          village: villageData,
          clanId: userData.clanId,
          isStale: isStale || needsRefresh,
        }
      : undefined;

  return (
    <>
      <ContentBox
        title={title}
        subtitle={subtitle}
        topRightContent={
          <div className="flex flex-row items-center">
            <div className="grid grid-cols-3 gap-1">
              <VillageStat
                icon={MapPinHouse}
                label="Sectors"
                value={`${data?.sectorCount ?? "?"} / ${maxSectors}`}
              >
                Number of sectors owned (max {maxSectors})
              </VillageStat>
              <VillageStat
                icon={BrickWall}
                label="Walls"
                value={`lvl. ${walls?.level ?? "?"}`}
              >
                {walls
                  ? structureRewardEntries(walls, structureTime)
                  : "No walls built"}
              </VillageStat>
              <VillageStat
                icon={Bot}
                label="Protectors"
                value={`lvl. ${protectors?.level ?? "?"}`}
              >
                {protectors
                  ? structureRewardEntries(protectors, structureTime)
                  : "No protectors built"}
              </VillageStat>
              <Link
                href={href}
                aria-label={`${prettyNumber(villageData?.populationCount ?? 0)} ${userData?.isOutlaw ? "faction" : "village"} population`}
                className="flex flex-row hover:cursor-pointer hover:text-orange-500"
              >
                <Users aria-hidden className="mr-2 h-6 w-6" />
                {prettyNumber(villageData?.populationCount ?? 0)}
              </Link>
              <VillageStat
                icon={ReceiptJapaneseYen}
                label="Tokens"
                value={String(prettyNumber(villageData?.tokens ?? 0))}
              >
                Tokens earned through PvP and quests can be used to improve{" "}
                {userData?.isOutlaw ? "faction" : "village"}. Current tokens:{" "}
                {villageData?.tokens.toLocaleString()}.
              </VillageStat>
            </div>

            {showLeaveOption && !userData.activeWorldWarId && (
              <Confirm
                title="Leave Village"
                proceed_label="Submit"
                button={
                  <Button
                    className="ml-2"
                    aria-label="Leave village"
                    loading={isLeaving}
                  >
                    <DoorOpen className="h-6 w-6" />
                  </Button>
                }
                disabled={isLeaving}
                isLoading={isLeaving}
                keepOpenOnAccept
                onAccept={(_, { close }) =>
                  leaveVillage(undefined, { onSettled: close })
                }
              >
                Do you confirm that you wish to leave your village?
                {userData.villagePenaltyWaivers > 0
                  ? " Your expulsion exemption covers this departure, so no training or regeneration slow applies."
                  : ` Changing villages reduces training benefits and regeneration for ${VILLAGE_REDUCED_GAINS_DAYS} days.`}{" "}
                Village loyalty bonuses restart from day 0.
              </Confirm>
            )}
          </div>
        }
      >
        {showLeaveOption && userData.activeWorldWarId && (
          <p role="status" className="text-muted-foreground mb-4 text-sm">
            You cannot leave your village during a World War.
          </p>
        )}
        {userData.isOutlaw &&
          userData.villagePenaltyWaivers === 2 &&
          userData.villageKickReason && (
            <Alert className="mb-4">
              <AlertTitle>Village expulsion</AlertTitle>
              <AlertDescription>
                Reason: {userData.villageKickReason}. Your next village join and
                subsequent leave are exempt from the training and regeneration slow.
                {latestRejoinBan &&
                  ` You cannot rejoin the village that expelled you until ${formatDateTimeShort(latestRejoinBan)} UTC.`}
              </AlertDescription>
            </Alert>
          )}
        {isKage && villageData.structureMaintenanceDue > 0 && (
          <Alert className="mb-4" role="status">
            <LockKeyhole aria-hidden="true" />
            <AlertTitle>Structure upgrades are paused</AlertTitle>
            <AlertDescription className="gap-3">
              <p>
                Pay {villageData.structureMaintenanceDue.toLocaleString()} village
                tokens in outstanding maintenance to unlock upgrades.
              </p>
              <Button asChild size="sm">
                <Link href="/townhall#Village%20Mission">Manage maintenance</Link>
              </Button>
            </AlertDescription>
          </Alert>
        )}
        {/* Keep mobile building tiles compact to reduce scrolling. */}
        <div className="grid grid-cols-3 items-start sm:grid-cols-4">
          {shownStructures?.map((structure, index) => (
            <div
              key={structure.id}
              className="relative p-2"
              id={`tutorial-${structure.route.replace("/", "")}`}
            >
              {newRoutes.has(structure.route) && (
                <span className="pointer-events-none absolute top-1 right-1 z-20 rounded-full bg-amber-500 px-2 py-0.5 font-bold text-[0.7rem] text-black uppercase shadow">
                  New
                </span>
              )}
              <Building
                structure={structure}
                upgrade={upgrade}
                now={structureTime}
                eager={index < 3}
                showBar
              />
            </div>
          ))}
        </div>
      </ContentBox>

      {["OUTLAW", "VILLAGE"].includes(sectorVillage?.type || "unknown") && (
        <GroupOrders
          title="Notice Board"
          subtitle={`Information from ${sectorVillage?.type === "OUTLAW" ? "Leader" : "Kage"}`}
          content={notice}
          draft={villageData.notice?.content ?? ""}
          canPost={isKage}
          dialogTitle="Update Notice"
          inputLabel="Contents of your thread"
          isPending={isUpdating}
          onSubmit={upsertNotice}
          renderTrigger={(open) => (
            <Button id="create" onClick={open}>
              <Pencil className="h-6 w-6" />
            </Button>
          )}
        >
          {isUpdating && <Loader explanation="Updating notice" />}
        </GroupOrders>
      )}
    </>
  );
}

/** A header figure whose explanation opens on tap as well as click. */
const VillageStat: React.FC<VillageStatProps> = ({
  icon: Icon,
  label,
  value,
  children,
}) => (
  <Popover>
    <PopoverTrigger asChild>
      <button
        type="button"
        aria-label={`${label}: ${value}`}
        className="flex flex-row rounded-sm hover:cursor-pointer hover:text-orange-500 focus-visible:outline-hidden focus-visible:ring-1 focus-visible:ring-ring"
      >
        <Icon aria-hidden className="mr-2 h-6 w-6" />
        {value}
      </button>
    </PopoverTrigger>
    <PopoverContent className="w-auto max-w-72 p-3 text-sm">
      <p className="mb-1 font-semibold">{label}</p>
      {children}
    </PopoverContent>
  </Popover>
);

/** Compare victory discounts without counting the expiry of a defeat penalty. */
const townHallVictoryUntil = (structures?: ProfileVillageStructure[]) =>
  structures
    ?.find((s) => s.name === "Town Hall" && s.temporaryLevelBonus > 0)
    ?.temporaryLevelBonusExpiresAt?.getTime() ?? 0;

interface VillageStatProps {
  icon: LucideIcon;
  label: string;
  value: string;
  children: React.ReactNode;
}
