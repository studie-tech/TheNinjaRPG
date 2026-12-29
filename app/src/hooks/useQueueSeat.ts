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

/** Reconcile a lost shrine seat on the first confirmed lobby read and later changes. */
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
    lobbyId?: string;
  } | null>(null);
  useEffect(() => {
    if (!confirmed || isExiting) return;
    const previous = observed.current;
    observed.current = { userId, sectorNumber, lobbyId };
    if (previous?.userId === userId && previous.sectorNumber === sectorNumber) {
      if (!previous.lobbyId || previous.lobbyId === lobbyId) return;
    } else {
      // The queue notice keeps the seat while Solo Battle unmounts the team lobby.
      const seat = utils.raids.getQueuedActivity.getData();
      if (
        seat?.kind !== "SHRINE" ||
        seat.sector !== sectorNumber ||
        seat.lobbyId === lobbyId
      )
        return;
    }
    const user = utils.profile.getUser.getData()?.userData;
    if (user?.userId !== userId || user.status !== "QUEUED") return;
    void refreshSeat();
  }, [userId, sectorNumber, lobbyId, confirmed, isExiting, utils, refreshSeat]);
};
