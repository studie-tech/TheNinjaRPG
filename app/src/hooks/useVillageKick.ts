import { useState } from "react";
import { api } from "@/app/_trpc/client";
import { KAGE_KICK_COOLDOWN_DAYS } from "@/drizzle/constants";
import { useRefreshAt } from "@/hooks/useRefreshAt";
import { showMutationToast } from "@/libs/toast";
import { addDays } from "@/utils/time";
import { useUserDataSelector } from "@/utils/UserContext";

/** Bind expulsion controls to the current Kage and refresh the affected membership list. */
export const useVillageKick = (villageId: string) => {
  const {
    data: user,
    timeDiff,
    prepareUserUpdate,
    updateUser,
  } = useUserDataSelector((u) => ({
    userId: u.userId,
    villageId: u.villageId,
    isOutlaw: u.isOutlaw,
    kageId: u.village?.kageId,
    activeWorldWarId: u.activeWorldWarId,
    lastKageKickAt: u.lastKageKickAt,
  }));
  const utils = api.useUtils();
  const mutation = api.village.kickMember.useMutation({
    onMutate: () => ({ user: prepareUserUpdate(), villageId }),
    onSuccess: async (result, _input, snapshot) => {
      showMutationToast(result, { hideSuccess: true });
      if (result.success) {
        // Offset-paginated member lists must refill after a removal to avoid skipping users.
        await Promise.all([
          updateUser(result, { revision: snapshot.user }),
          utils.profile.getPublicUsers.invalidate({ village: snapshot.villageId }),
        ]);
      }
    },
    onError: async (_error, _input, snapshot) => {
      // An unconfirmed response may follow a committed expulsion and consumed cooldown.
      if (snapshot) {
        await Promise.all([
          updateUser(undefined, { revision: snapshot.user }),
          utils.profile.getPublicUsers.invalidate({ village: snapshot.villageId }),
        ]);
      }
    },
  });
  const lastKick = user?.lastKageKickAt;
  const availableAt = lastKick
    ? addDays(new Date(lastKick), KAGE_KICK_COOLDOWN_DAYS)
    : null;
  const isVillageKage =
    !!user &&
    !user.isOutlaw &&
    user.villageId === villageId &&
    user.kageId === user.userId;
  const canKick = isVillageKage && !user.activeWorldWarId;
  const [now, setNow] = useState(() => Date.now());
  useRefreshAt([availableAt], () => setNow(Date.now()), timeDiff, canKick);
  return {
    ...mutation,
    canKick,
    isWorldWarLocked: isVillageKage && !!user.activeWorldWarId,
    actorId: user?.userId,
    availableAt,
    coolingDown:
      !!availableAt && availableAt.getTime() > Math.max(now, Date.now()) - timeDiff,
  };
};
