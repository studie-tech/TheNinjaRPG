"use client";

import type React from "react";
import { useState } from "react";
import { api } from "@/app/_trpc/client";
import { useWarRoomWars } from "@/hooks/useActiveWars";
import { useRefreshAt } from "@/hooks/useRefreshAt";
import { useAllyOfferActions } from "@/hooks/useWarActions";
import ContentBox from "@/layout/ContentBox";
import NavTabs from "@/layout/NavTabs";
import { SectorWar } from "@/layout/SectorWar";
import UserRequestSystem from "@/layout/UserRequestSystem";
import { VillageWar } from "@/layout/VillageWar";
import { WarMap } from "@/layout/WarMap";
import { WorldWarCard } from "@/layout/WorldWarCard";
import { WorldWarAdminControls } from "@/layout/WorldWarRulesForm";
import { isWorldWarEligibleVillage } from "@/libs/objectiveWar";
import { isOfferForWarCard } from "@/libs/war";
import type { UserWithRelations } from "@/routers/profile";
import { isKage } from "@/utils/kage";
import { canTriggerWorldWar, getContentRole } from "@/utils/permissions";
import { useUserInfo } from "@/utils/UserContext";

/**
 * Wars Component
 */
export const WarRoom: React.FC<{
  user: NonNullable<UserWithRelations>;
  navTabs?: React.ReactNode;
  initialBreak?: boolean;
}> = ({ user, navTabs, initialBreak }) => {
  const { timeDiff } = useUserInfo();

  // State
  const [warType, setWarType] = useState<"Active" | "Ended">("Active");

  // Queries
  const profileVillage = user.village?.id === user.villageId ? user.village : null;
  const { activeWars, hasActiveWorldWar, hasWorldWarCard, refreshWarProfile } =
    useWarRoomWars(
      user.villageId ?? "",
      user.activeWorldWarId,
      warType === "Active",
      timeDiff,
      !!profileVillage && isWorldWarEligibleVillage(profileVillage),
    );

  const { data: endedWars } = api.war.getEndedWars.useQuery(
    { villageId: user.villageId ?? "" },
    { staleTime: 10000, enabled: !!user.villageId && warType === "Ended" },
  );

  const { data: villageData } = api.village.getAlliances.useQuery(undefined, {
    staleTime: 10000,
  });

  const { data: requests } = api.war.getAllyOffers.useQuery(undefined, {
    staleTime: 30000,
    enabled: !hasActiveWorldWar,
  });

  // Mutations
  const allyOffers = useAllyOfferActions();

  // Derived
  const isLeader = isKage(user);
  const villages = villageData?.villages;
  const userVillage = villages?.find((v) => v.id === user.villageId);
  // The profile and alliance list refresh independently when a war ends.
  const profileExhaustion = profileVillage?.warExhaustionEndedAt?.getTime() ?? 0;
  const allianceExhaustion = userVillage?.warExhaustionEndedAt?.getTime() ?? 0;
  const exhaustionEndsAt = Math.max(profileExhaustion, allianceExhaustion);
  useRefreshAt([exhaustionEndsAt], () => undefined, timeDiff);
  const now = Date.now() - timeDiff;
  const relationships = villageData?.relationships || [];
  // Ended sector wars have no ended view, so only village wars are listed as ended
  const shownWars =
    warType === "Active"
      ? activeWars
      : endedWars?.filter((war) => war.type !== "SECTOR_WAR");
  // Each village war card lists its own offers with their war; the board keeps the rest.
  const warIdsListingOffers = user.isOutlaw
    ? []
    : (activeWars ?? [])
        .filter(
          (war) =>
            war.type !== "SECTOR_WAR" &&
            war.type !== "WORLD_WAR" &&
            war.status === "ACTIVE",
        )
        .map((war) => war.id);
  const boardOffers = requests?.filter(
    (request) => !warIdsListingOffers.some((id) => isOfferForWarCard(request, id)),
  );
  const areAllOffersOnCards = !!requests?.length && boardOffers?.length === 0;
  const showOffers =
    isLeader && warType === "Active" && !hasActiveWorldWar && !areAllOffersOnCards;

  return (
    <>
      <ContentBox
        title="Wars"
        subtitle="Manage Wars"
        defaultBackHref="/village"
        topRightContent={navTabs}
        initialBreak={initialBreak}
      >
        <div className="space-y-4">
          {/* The active participant card carries its own cancellation control. */}
          {canTriggerWorldWar(getContentRole(user)) &&
            (warType !== "Active" || !hasWorldWarCard) && (
              <WorldWarAdminControls refreshWarProfile={refreshWarProfile} />
            )}
          <WarMap
            user={user}
            isKage={isLeader}
            hasActiveWorldWar={hasActiveWorldWar}
            villages={villages}
            relationships={relationships}
          />
        </div>
      </ContentBox>

      {/* War Exhaustion Status */}
      {exhaustionEndsAt > now && (
        <ContentBox
          title="War Exhaustion"
          subtitle="Village is under war exhaustion"
          initialBreak={true}
        >
          <div className="space-y-2 text-center">
            <p className="text-muted-foreground">
              Your village cannot declare war until the exhaustion period ends.
            </p>
            <p className="text-lg font-semibold">
              Exhaustion ends: {new Date(exhaustionEndsAt).toLocaleString()}
            </p>
          </div>
        </ContentBox>
      )}

      <ContentBox
        title={`${warType} Wars`}
        subtitle={warType === "Active" ? "Current Conflicts" : "Past Conflicts"}
        initialBreak={true}
        topRightContent={
          <NavTabs
            id="warTypeSelection"
            current={warType}
            options={user.villageId ? ["Active", "Ended"] : ["Active"]}
            setValue={setWarType}
          />
        }
      >
        <div className="grid grid-cols-1 gap-4">
          {shownWars?.map((war) =>
            war.type === "WORLD_WAR" ? (
              <WorldWarCard
                key={war.id}
                war={war}
                user={user}
                refreshWarProfile={refreshWarProfile}
              />
            ) : war.type === "SECTOR_WAR" ? (
              <SectorWar key={war.id} war={war} user={user} isKage={isLeader} />
            ) : (
              <VillageWar
                key={war.id}
                war={war}
                user={user}
                villages={villages}
                relationships={relationships}
                userVillage={userVillage}
                isKage={isLeader}
                refreshWarProfile={refreshWarProfile}
              />
            ),
          )}
          {shownWars && shownWars.length === 0 && (
            <p>
              {warType === "Active" && hasActiveWorldWar
                ? "No active wars are listed for your settlement."
                : `No ${warType.toLowerCase()} wars`}
            </p>
          )}
        </div>
      </ContentBox>
      {showOffers && (
        <ContentBox
          title="War Contract Offers"
          subtitle="Pending war participation requests"
          initialBreak={true}
          padding={false}
        >
          {boardOffers && boardOffers.length > 0 && (
            <UserRequestSystem
              isLoading={allyOffers.isPending}
              requests={boardOffers}
              userId={user.userId}
              onAccept={allyOffers.onAccept}
              onReject={allyOffers.onReject}
              onCancel={allyOffers.onCancel}
            />
          )}
          {boardOffers && boardOffers.length === 0 && (
            <p className="p-4">No pending war participation requests</p>
          )}
        </ContentBox>
      )}
    </>
  );
};
