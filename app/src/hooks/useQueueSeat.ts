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
    return success;
  }, [refreshUser, utils]);
};

/** Reconcile a lost shrine seat on the first confirmed lobby read and later changes. */
export const useShrineQueueSeat = ({
  userId,
  sectorNumber,
  lobbyId,
  confirmedAt,
  isExiting,
}: {
  userId: string;
  sectorNumber: number;
  lobbyId?: string;
  confirmedAt: number | null;
  isExiting: boolean;
}) => {
  const utils = api.useUtils();
  const refreshSeat = useRefreshQueueSeat();
  const observed = useRef<{
    userId: string;
    sectorNumber: number;
    lobbyId?: string;
    confirmedAt: number;
  } | null>(null);
  useEffect(() => {
    if (confirmedAt === null || isExiting) return;
    const previous = observed.current;
    let previousLobbyId: string | undefined;
    if (previous?.userId === userId && previous.sectorNumber === sectorNumber) {
      if (previous.confirmedAt === confirmedAt || previous.lobbyId === lobbyId) return;
      previousLobbyId = previous.lobbyId;
    } else {
      // The queue notice keeps the seat while Solo Battle unmounts the team lobby.
      const seat = utils.raids.getQueuedActivity.getData();
      if (seat?.kind === "SHRINE" && seat.sector === sectorNumber)
        previousLobbyId = seat.lobbyId;
    }
    const current = { userId, sectorNumber, lobbyId, confirmedAt };
    observed.current = current;
    if (!previousLobbyId || previousLobbyId === lobbyId) return;
    const user = utils.profile.getUser.getData()?.userData;
    if (user?.userId !== userId || user.status !== "QUEUED") return;
    void refreshSeat().then((success) => {
      // Only this observation can retry on a later poll. A new seat supersedes it.
      if (!success) current.lobbyId = previousLobbyId;
    });
  }, [userId, sectorNumber, lobbyId, confirmedAt, isExiting, utils, refreshSeat]);
};
