import { useCallback, useRef, useState } from "react";
import { api } from "@/app/_trpc/client";
import type { UserData, War } from "@/drizzle/schema";
import { showMutationToast } from "@/libs/toast";
import { canAdministrateWars, getContentRole } from "@/utils/permissions";
import { useUserDataSelector, useUserInfo } from "@/utils/UserContext";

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
  refreshWarProfile?: () => Promise<void>,
) => {
  return useWarEndDialog(
    war.id,
    war.status === "ACTIVE" && canAdministrateWars(getContentRole(user)),
    refreshWarProfile,
  );
};

/** The ordinary and World War dialogs share settlement refreshes but have different permissions. */
export const useWarEndDialog = (
  warId: string,
  canAdminEnd: boolean,
  refreshWarProfile?: () => Promise<void>,
) => {
  const utils = api.useUtils();
  const { data: viewer, refreshUser } = useUserDataSelector((user) => ({
    isActiveWorldWar: user.activeWorldWarId === warId,
    villageId: user.villageId,
  }));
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
        (viewer?.isActiveWorldWar || refreshProfile) &&
          (refreshWarProfile ?? refreshUser)(),
        viewer?.isActiveWorldWar &&
          viewer.villageId &&
          utils.village.get.invalidate({ id: viewer.villageId }),
        utils.war.getActiveWars.invalidate(),
        utils.war.getRaidOptions.invalidate(),
        utils.war.getEndedWars.invalidate(),
        utils.war.getAllyOffers.invalidate(),
        utils.war.getWarCampNotices.invalidate(),
        utils.war.getWarCypherNotices.invalidate(),
        utils.war.getWorldWarPreview.invalidate(),
      ]);
    },
    [utils, warId, viewer, refreshWarProfile, refreshUser],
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

/** A confirmed World War locks diplomacy even for admins in excluded settlements. */
export const useTriggerWorldWar = () => {
  const utils = api.useUtils();
  const { refreshUser } = useUserInfo();
  const [showDialog, setShowDialog] = useState(false);
  const { mutate, isPending } = api.war.triggerWorldWar.useMutation({
    onSuccess: async (data) => {
      showMutationToast(data);
      if (!data.success) return;
      setShowDialog(false);
      const [refreshed] = await Promise.all([
        refreshUser(),
        // The War Room reads its list when the profile's World War ID changes.
        utils.war.getActiveWars.invalidate(undefined, { refetchType: "none" }),
        utils.war.getEndedWars.invalidate(),
        utils.war.getAllyOffers.invalidate(),
        utils.war.getWarCampNotices.invalidate(),
        utils.war.getWarCypherNotices.invalidate(),
        utils.war.getWorldWarPreview.invalidate(),
        utils.village.getAlliances.invalidate(),
      ]);
      if (!refreshed) await utils.war.getActiveWars.invalidate();
    },
    onError: (error) => {
      showMutationToast({ success: false, message: error.message });
    },
  });
  return { isPending, showDialog, setShowDialog, triggerWorldWar: () => mutate() };
};
