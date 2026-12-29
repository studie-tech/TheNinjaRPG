import { useQueryClient } from "@tanstack/react-query";
import { getQueryKey } from "@trpc/react-query";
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
  isActiveTab: boolean,
  timeDiff: number,
  isEligible = true,
) => {
  const { refreshUser } = useUserInfo();
  const client = useQueryClient();
  // Capture a shared Travel or Shrine read before this mount starts its own.
  // Null marks a read that may predate even the opening profile.
  const summary = client.getQueryState(
    getQueryKey(api.war.getActiveWars, { villageId, isSummary: true }, "query"),
  );
  const observed = useRef<{
    villageId: string;
    activeWorldWarId: string | undefined | null;
  } | null>(
    isEligible && summary?.fetchStatus === "fetching"
      ? { villageId, activeWorldWarId: null }
      : null,
  );
  // Both tabs display the map and need its declaration lock to follow invalidations.
  const {
    data: wars,
    dataUpdatedAt,
    refetch,
    fetchStatus,
    isFetchedAfterMount,
    isSuccess,
    isStale,
  } = useActiveWars(villageId, { timeDiff });
  const listedWorldWarId = wars?.find((war) => war.type === "WORLD_WAR")?.id;
  // The card may already be refreshing the profile when its invalidation removes it.
  // Distinguish attempts even when successive cancellations share a pre-war profile.
  const profileRefresh = useRef<{ warId: string | undefined } | null>(null);
  const refreshWarProfile = useCallback(async () => {
    if (profileRefresh.current && profileRefresh.current.warId === activeWorldWarId)
      return;
    const attempt = { warId: activeWorldWarId };
    profileRefresh.current = attempt;
    if (!(await refreshUser()) && profileRefresh.current === attempt)
      profileRefresh.current = null;
  }, [activeWorldWarId, refreshUser]);
  const wasActiveTab = useRef(isActiveTab);
  useEffect(() => {
    const returning = isActiveTab && !wasActiveTab.current;
    wasActiveTab.current = isActiveTab;
    const previous =
      observed.current?.villageId === villageId ? observed.current : null;
    // Remember the opening profile. A later change must wait for an older read
    // to settle so the follow-up cannot join the request it needs to replace.
    if (previous && fetchStatus !== "idle") return;
    observed.current = { villageId, activeWorldWarId };
    const confirmed = isFetchedAfterMount && isSuccess && wars !== undefined;
    // An ordinary cancellation can leave both IDs undefined. Once the list
    // confirms that, the next cancellation or World War needs its own refresh.
    if (
      profileRefresh.current?.warId !== activeWorldWarId ||
      (confirmed && listedWorldWarId === activeWorldWarId)
    )
      profileRefresh.current = null;
    if (returning && isStale) {
      void refetch({ cancelRefetch: false });
      return;
    }
    if (listedWorldWarId === activeWorldWarId) return;
    // Travel can cache the list before the profile changes. Excluded settlements
    // legitimately have the global lock without a participant card.
    const shouldCheck = previous
      ? previous.activeWorldWarId !== activeWorldWarId
      : isEligible && !confirmed;
    if (shouldCheck) void refetch({ cancelRefetch: false });
    else if (confirmed && isEligible && !isStale) void refreshWarProfile();
  }, [
    isActiveTab,
    isStale,
    villageId,
    activeWorldWarId,
    listedWorldWarId,
    isEligible,
    isFetchedAfterMount,
    isSuccess,
    wars,
    dataUpdatedAt,
    fetchStatus,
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
  const query = useActiveWars(user?.villageId ?? "", {
    enabled: !!user,
    polling: isOpen ? "live" : "discovery",
    timeDiff,
  });
  const { data: wars, isFetchedAfterMount, isSuccess } = query;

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
  // Track identical reads for retries only while the profile disagrees with the field.
  const mismatchUpdatedAt =
    villageId && isFetchedAfterMount && (warChanged || staleParticipation)
      ? query.dataUpdatedAt
      : undefined;
  const reading =
    !isFetchedAfterMount ||
    (mismatchUpdatedAt !== undefined && query.fetchStatus !== "idle");
  const profile = useRef<{ activeWorldWarId?: string; waitAfter?: number }>({
    activeWorldWarId,
  });
  const observed = useRef<{
    villageId: string;
    warId?: string;
    eliminated: boolean;
    refresh: ReturnType<typeof createWarProfileRefresh>;
  } | null>(null);
  useEffect(() => {
    if (reading) return;
    // A war can start and end between polls. A changed profile needs a newer
    // summary even when the previous and next field reads are both empty.
    if (profile.current.activeWorldWarId !== activeWorldWarId) {
      profile.current = { activeWorldWarId, waitAfter: mismatchUpdatedAt };
      observed.current = null;
    }
    if (!villageId || !confirmed || mismatchUpdatedAt === undefined) return;
    if (profile.current.waitAfter === mismatchUpdatedAt) return;
    // Let the open panel reconcile elimination. Check again on close if it missed it.
    if (isOpen && !warChanged && staleParticipation) return;
    const previous = observed.current;
    if (
      previous?.villageId === villageId &&
      previous.warId === listedWarId &&
      previous.eliminated === eliminated
    ) {
      void previous.refresh(mismatchUpdatedAt, refreshUser);
      return;
    }
    const refresh = createWarProfileRefresh();
    observed.current = { villageId, warId: listedWarId, eliminated, refresh };
    void refresh(mismatchUpdatedAt, refreshUser);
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
    reading,
    confirmed,
    mismatchUpdatedAt,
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

/** Retry a failed profile refresh only on a later read of the same war change. */
export const createWarProfileRefresh = () => {
  let lastRead: number | undefined;
  let needsRefresh = true;
  return async (updatedAt: number, refreshUser: () => Promise<boolean>) => {
    if (lastRead === updatedAt) return;
    lastRead = updatedAt;
    if (!needsRefresh) return;
    needsRefresh = false;
    needsRefresh = !(await refreshUser());
  };
};
