import { useCallback, useEffect, useRef } from "react";
import { api } from "@/app/_trpc/client";
import { useUserInfo } from "@/utils/UserContext";

/** Only the profile distinguishes a released seat from battle admission or a new queue. */
export const useRefreshQueueSeat = () => {
  const utils = api.useUtils();
  const { refreshUser } = useUserInfo();
  return useCallback(async () => {
    const success = await refreshUser();
    if (success && utils.profile.getUser.getData()?.userData?.status === "QUEUED")
      void utils.raids.getQueuedActivity.invalidate();
  }, [refreshUser, utils]);
};

/** Reconcile remote exits from a shrine party observed by this sector's lobby poll. */
export const useShrineQueueSeat = ({
  userId,
  sectorNumber,
  lobbyId,
  confirmed,
  isExiting,
}: {
  userId: string;
  sectorNumber: number;
  lobbyId?: string;
  confirmed: boolean;
  isExiting: boolean;
}) => {
  const utils = api.useUtils();
  const refreshSeat = useRefreshQueueSeat();
  const observed = useRef<{
    userId: string;
    sectorNumber: number;
    lobbyId: string;
  } | null>(null);
  useEffect(() => {
    if (!confirmed || isExiting) return;
    const previous = observed.current;
    observed.current = lobbyId ? { userId, sectorNumber, lobbyId } : null;
    if (
      previous?.userId !== userId ||
      previous.sectorNumber !== sectorNumber ||
      previous.lobbyId === lobbyId
    )
      return;
    const user = utils.profile.getUser.getData()?.userData;
    if (user?.userId !== userId || user.status !== "QUEUED") return;
    void refreshSeat();
  }, [userId, sectorNumber, lobbyId, confirmed, isExiting, utils, refreshSeat]);
};
