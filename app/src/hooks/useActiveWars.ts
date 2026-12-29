import { useCallback, useEffect, useMemo, useRef } from "react";
import { api } from "@/app/_trpc/client";
import { useRefreshAt } from "@/hooks/useRefreshAt";
import {
  getObjectiveWarDeadline,
  isLivingWorldWarParticipant,
  isWorldWarEligibleVillage,
} from "@/libs/objectiveWar";
import { useUserDataSelector, useUserInfo } from "@/utils/UserContext";

/** Discover participation slowly; keep visible war progress and known deadlines current. */
export const useActiveWars = (
  villageId: string,
  {
    enabled = true,
    polling = false,
    timeDiff = 0,
  }: {
    enabled?: boolean;
    polling?: "discovery" | "live" | false;
    timeDiff?: number;
  } = {},
) => {
  const query = api.war.getActiveWars.useQuery(
    { villageId, isSummary: true },
    {
      enabled,
      staleTime: 10_000,
      refetchInterval:
        polling === "live" ? 10_000 : polling === "discovery" ? 60_000 : false,
      refetchIntervalInBackground: false,
      refetchOnWindowFocus: "always",
      refetchOnReconnect: "always",
      notifyOnChangeProps: ["data", "isFetchedAfterMount", "isSuccess"],
    },
  );
  const { refetch } = query;
  useEffect(() => {
    // Opening a live surface refreshes a discovery snapshot immediately.
    if (enabled && polling === "live") void refetch({ cancelRefetch: false });
  }, [enabled, polling, refetch]);
  const deadlines = useMemo(
    () =>
      query.data?.flatMap((war) => [
        war.combatStartedAt,
        war.type !== "WORLD_WAR" && war.combatStartedAt && war.rules
          ? getObjectiveWarDeadline(war.combatStartedAt, war.rules)
          : null,
      ]) ?? [],
    [query.data],
  );
  useRefreshAt(
    deadlines,
    () => void refetch({ cancelRefetch: false }),
    timeDiff,
    enabled,
  );
  return query;
};

/** Reconcile the shared summary on opening the War Room and when the global war changes. */
export const useWarRoomWars = (
  villageId: string,
  activeWorldWarId: string | undefined,
  enabled: boolean,
  timeDiff: number,
  isEligible = true,
) => {
  const { refreshUser } = useUserInfo();
  const {
    data: wars,
    refetch,
    isFetchedAfterMount,
    isSuccess,
  } = useActiveWars(villageId, { enabled, timeDiff });
  const confirmed = isFetchedAfterMount && isSuccess && wars !== undefined;
  const listedWorldWarId = wars?.find((war) => war.type === "WORLD_WAR")?.id;
  // The card may already be refreshing the profile when its invalidation removes it.
  const refreshedWarId = useRef<string | null>(null);
  const refreshWarProfile = useCallback(async () => {
    if (!activeWorldWarId || refreshedWarId.current === activeWorldWarId) return;
    refreshedWarId.current = activeWorldWarId;
    await refreshUser();
  }, [activeWorldWarId, refreshUser]);
  const observed = useRef<{
    villageId: string;
    activeWorldWarId?: string;
    trackedWarId?: string;
  } | null>(null);
  useEffect(() => {
    if (!enabled) return;
    const previous =
      observed.current?.villageId === villageId ? observed.current : null;
    const trackedWarId = previous ? previous.trackedWarId : activeWorldWarId;
    const matchingWarId =
      listedWorldWarId === activeWorldWarId ? listedWorldWarId : undefined;
    observed.current = {
      villageId,
      activeWorldWarId,
      trackedWarId: confirmed ? matchingWarId : trackedWarId,
    };
    // Travel can cache the list before the profile changes. Excluded settlements
    // legitimately have the global lock without a participant card.
    const shouldCheck = previous
      ? previous.activeWorldWarId !== activeWorldWarId
      : isEligible;
    if (shouldCheck && listedWorldWarId !== activeWorldWarId)
      void refetch({ cancelRefetch: false });
    // A summary can unmount the card before it sees the end. Reconcile only the
    // opening lock or a war the profile and a confirmed summary agreed on.
    if (
      confirmed &&
      isEligible &&
      trackedWarId &&
      trackedWarId === activeWorldWarId &&
      listedWorldWarId !== trackedWarId
    )
      void refreshWarProfile();
  }, [
    enabled,
    villageId,
    activeWorldWarId,
    listedWorldWarId,
    isEligible,
    confirmed,
    refetch,
    refreshWarProfile,
  ]);
  return {
    refreshWarProfile,
    // Hide cancelled actions while the replacement card loads.
    activeWars: activeWorldWarId
      ? wars?.filter((war) => war.type === "WORLD_WAR")
      : wars,
    hasWorldWarCard: !!listedWorldWarId,
    hasActiveWorldWar: !!activeWorldWarId || !!listedWorldWarId,
  };
};

/** Keep the profile's global lock and village participation current on the field. */
export const useWarField = (isOpen: boolean) => {
  const utils = api.useUtils();
  const {
    data: user,
    timeDiff,
    refreshUser,
  } = useUserDataSelector((user) => ({
    villageId: user.villageId,
    warMission: user.warMission,
    activeWorldWarId: user.activeWorldWarId,
    participantWarId: user.activeWars?.find((war) => war.type === "WORLD_WAR")?.id,
    isEligible:
      !!user.village &&
      user.village.id === user.villageId &&
      isWorldWarEligibleVillage(user.village),
  }));
  const {
    data: wars,
    isFetchedAfterMount,
    isSuccess,
  } = useActiveWars(user?.villageId ?? "", {
    enabled: !!user,
    polling: isOpen ? "live" : "discovery",
    timeDiff,
  });

  // The profile records the global war, but the list includes only participating villages,
  // including eliminated ones. Cached or failed reads cannot confirm a change.
  const villageId = user?.isEligible ? user.villageId : null;
  const listedWar = wars?.find((war) => war.type === "WORLD_WAR");
  const listedWarId = listedWar?.id;
  const activeWorldWarId = user?.activeWorldWarId;
  const warChanged = activeWorldWarId !== listedWarId;
  const eliminated =
    listedWar?.participants?.some(
      (p) => p.villageId === villageId && !isLivingWorldWarParticipant(p),
    ) ?? false;
  const staleParticipation = eliminated && user?.participantWarId === listedWarId;
  const confirmed = isFetchedAfterMount && isSuccess && wars !== undefined;
  const observed = useRef<{
    villageId: string;
    warId?: string;
    eliminated: boolean;
  } | null>(null);
  useEffect(() => {
    if (!villageId || !confirmed) return;
    // Let the open panel reconcile elimination. Check again on close if it missed it.
    if (isOpen && !warChanged && staleParticipation) return;
    if (
      observed.current?.villageId === villageId &&
      observed.current.warId === listedWarId &&
      observed.current.eliminated === eliminated
    )
      return;
    observed.current = { villageId, warId: listedWarId, eliminated };
    if (!warChanged && !staleParticipation) return;
    void refreshUser();
    // Defeat and settlement can change the Town Hall discount on village upgrades.
    if (eliminated || activeWorldWarId)
      void utils.village.get.invalidate({ id: villageId });
    // Mark spectator notices stale without refetching before the observers disable.
    const filters = eliminated ? { refetchType: "none" as const } : undefined;
    void utils.war.getWarCampNotices.invalidate(undefined, filters, {
      cancelRefetch: false,
    });
    void utils.war.getWarCypherNotices.invalidate(undefined, filters, {
      cancelRefetch: false,
    });
  }, [
    villageId,
    confirmed,
    isOpen,
    activeWorldWarId,
    warChanged,
    listedWarId,
    eliminated,
    staleParticipation,
    refreshUser,
    utils,
  ]);
  return { user, timeDiff, wars, eliminated };
};
