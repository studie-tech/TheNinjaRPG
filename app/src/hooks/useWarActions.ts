import { useCallback, useRef, useState } from "react";
import { api } from "@/app/_trpc/client";
import type { UserData, War } from "@/drizzle/schema";
import { isWorldWarEligibleVillage } from "@/libs/objectiveWar";
import { showMutationToast } from "@/libs/toast";
import { canAdministrateWars, getContentRole } from "@/utils/permissions";
import { useUserDataSelector } from "@/utils/UserContext";

/** Ally-offer handlers for `UserRequestSystem`, sharing one pending flag. */
export const useAllyOfferActions = () => {
  const utils = api.useUtils();
  const onOfferClosed = async (data: { success: boolean; message: string }) => {
    showMutationToast(data, { hideSuccess: true });
    if (data.success) {
      await utils.war.getAllyOffers.invalidate();
    }
  };
  const accept = api.war.acceptAllyOffer.useMutation({
    onSuccess: async (data) => {
      showMutationToast(data);
      if (data.success) {
        await Promise.all([
          utils.war.getActiveWars.invalidate(),
          utils.war.getRaidOptions.invalidate(),
          utils.war.getEndedWars.invalidate(),
          utils.war.getAllyOffers.invalidate(),
        ]);
      }
    },
  });
  const reject = api.war.rejectAllyOffer.useMutation({ onSuccess: onOfferClosed });
  const cancel = api.war.cancelAllyOffer.useMutation({ onSuccess: onOfferClosed });
  return {
    isPending: accept.isPending || reject.isPending || cancel.isPending,
    onAccept: ({ id }: { id: string }) => accept.mutate({ offerId: id }),
    onReject: ({ id }: { id: string }) => reject.mutate({ id }),
    onCancel: ({ id }: { id: string }) => cancel.mutate({ offerId: id }),
  };
};

/** Administrative war removal; its confirmation dialog stays open if the server refuses. */
export const useAdminEndWar = (
  war: Pick<War, "id" | "status">,
  user: Pick<UserData, "role" | "playsAsPlayer">,
) => {
  return useWarEndDialog(
    war.id,
    war.status === "ACTIVE" && canAdministrateWars(getContentRole(user)),
  );
};

/** The ordinary and World War dialogs share settlement refreshes but have different permissions. */
export const useWarEndDialog = (warId: string, canAdminEnd: boolean) => {
  const utils = api.useUtils();
  const { data: isActiveWorldWar, refreshUser } = useUserDataSelector(
    (user) => user.activeWorldWarId === warId,
  );
  const [showDialog, setShowDialog] = useState(false);
  if (!canAdminEnd && showDialog) setShowDialog(false);
  const refreshedWarId = useRef<string | null>(null);
  const onWarEnded = useCallback(
    async ({ refreshProfile = false } = {}) => {
      // The objective poll and a successful cancellation can observe the same end.
      if (refreshedWarId.current === warId) return;
      refreshedWarId.current = warId;
      setShowDialog(false);
      await Promise.all([
        // The profile owns both the sidebar's wars and the World War membership lock.
        (isActiveWorldWar || refreshProfile) && refreshUser(),
        utils.war.getActiveWars.invalidate(),
        utils.war.getRaidOptions.invalidate(),
        utils.war.getEndedWars.invalidate(),
        utils.war.getAllyOffers.invalidate(),
        utils.war.getWarCampNotices.invalidate(),
        utils.war.getWarCypherNotices.invalidate(),
        utils.war.getWorldWarPreview.invalidate(),
      ]);
    },
    [utils, warId, isActiveWorldWar, refreshUser],
  );
  const { mutate, isPending } = api.war.adminEndWar.useMutation({
    onSuccess: async (data) => {
      showMutationToast(data, { hideSuccess: true });
      if (data.success) await onWarEnded();
    },
  });
  return {
    canAdminEnd,
    isPending,
    showDialog: canAdminEnd && showDialog,
    setShowDialog,
    onWarEnded,
    endWar: canAdminEnd ? () => mutate({ warId }) : undefined,
  };
};

/** Trigger a World War, cancelling all active wars and refreshing war & alliance caches. */
export const useTriggerWorldWar = () => {
  const utils = api.useUtils();
  const { data: isAffected, refreshUser } = useUserDataSelector(
    (user) =>
      !!user.activeWars?.length ||
      (!!user.village && isWorldWarEligibleVillage(user.village)),
  );
  const [showDialog, setShowDialog] = useState(false);
  const { mutate, isPending } = api.war.triggerWorldWar.useMutation({
    onSuccess: async (data) => {
      showMutationToast(data);
      if (!data.success) return;
      setShowDialog(false);
      await Promise.all([
        isAffected && refreshUser(),
        utils.war.getActiveWars.invalidate(),
        utils.war.getEndedWars.invalidate(),
        utils.war.getAllyOffers.invalidate(),
        utils.war.getWarCampNotices.invalidate(),
        utils.war.getWarCypherNotices.invalidate(),
        utils.war.getWorldWarPreview.invalidate(),
        utils.village.getAlliances.invalidate(),
      ]);
    },
    onError: (error) => {
      showMutationToast({ success: false, message: error.message });
    },
  });
  return { isPending, showDialog, setShowDialog, triggerWorldWar: () => mutate() };
};
