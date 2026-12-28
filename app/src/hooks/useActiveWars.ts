import { useEffect, useMemo, useRef } from "react";
import { api } from "@/app/_trpc/client";
import { useRefreshAt } from "@/hooks/useRefreshAt";
import { isWorldWarEligibleVillage } from "@/libs/objectiveWar";
import { DAY_S } from "@/utils/time";
import { useUserDataSelector } from "@/utils/UserContext";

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
          ? war.combatStartedAt.getTime() + war.rules.durationDays * DAY_S * 1000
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

/** Reconcile the profile's membership lock even when the field dialog is closed. */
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
  const profileWarId = user?.activeWorldWarId;
  const listedWarId = wars?.find((war) => war.type === "WORLD_WAR")?.id;
  const confirmed = isFetchedAfterMount && isSuccess && wars !== undefined;
  const observed = useRef<{ villageId: string; warId?: string } | null>(null);
  useEffect(() => {
    if (!villageId || !confirmed) return;
    if (
      observed.current?.villageId === villageId &&
      observed.current.warId === listedWarId
    )
      return;
    observed.current = { villageId, warId: listedWarId };
    if (profileWarId === listedWarId) return;
    void refreshUser();
    void utils.war.getWarCampNotices.invalidate(undefined, undefined, {
      cancelRefetch: false,
    });
    void utils.war.getWarCypherNotices.invalidate(undefined, undefined, {
      cancelRefetch: false,
    });
  }, [villageId, confirmed, profileWarId, listedWarId, refreshUser, utils]);
  return { user, timeDiff, wars };
};
