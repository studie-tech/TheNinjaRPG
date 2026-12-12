import { useEffect, useRef } from "react";
import { api } from "@/app/_trpc/client";
import { useNavigationRouter } from "@/hooks/navigation";
import { showMutationToast } from "@/libs/toast";
import { pushToCombat } from "@/utils/routing";
import { useUserDataSelector } from "@/utils/UserContext";

/** Reconcile a confirmed entry or exit with the profile captured before the action. */
export const useQuickQueueAction = (action: "join" | "leave") => {
  const utils = api.useUtils();
  const { prepareUserUpdate, updateUser } = useUserDataSelector((u) => u.userId);
  return api.quickPvp[action].useMutation({
    onMutate: prepareUserUpdate,
    onSuccess: (data, _input, revision) => {
      showMutationToast(data, { hideSuccess: true });
      if (data.success || data.userRecovery) void updateUser(data, { revision });
    },
    onSettled: async (data) => {
      await Promise.all([
        utils.quickPvp.status.invalidate(),
        utils.raids.getQueuedActivity.invalidate(),
        !data || (action === "leave" && !data.success)
          ? utils.profile.getUser.invalidate()
          : undefined,
      ]);
    },
  });
};

/** The global queue notice keeps matchmaking active away from the Arena. */
export const useQuickMatch = () => {
  const utils = api.useUtils();
  const router = useNavigationRouter();
  const { pusher, prepareUserUpdate, updateUser } = useUserDataSelector(
    (u) => u.userId,
  );
  const pending = useRef(false);
  const { mutate, data, error } = api.quickPvp.match.useMutation({
    meta: { handlesTransportError: true },
    onMutate: prepareUserUpdate,
    onSettled: () => {
      pending.current = false;
    },
    onSuccess: async (result, _input, revision) => {
      if (result.inQueue) return;
      const applied =
        "success" in result &&
        result.success &&
        (await updateUser(result, { revision, refetch: false }));
      await Promise.all([
        utils.quickPvp.status.invalidate(),
        !applied ? utils.profile.getUser.invalidate() : undefined,
        utils.raids.getQueuedActivity.invalidate(),
      ]);
      if (result.battleId) pushToCombat(router, result.battleId);
    },
    onError: () => utils.profile.getUser.invalidate(),
  });
  useEffect(() => {
    const interval = setInterval(() => {
      if (!pending.current) {
        pending.current = true;
        mutate({ originSocketId: pusher?.connection.socket_id });
      }
    }, 5000);
    return () => clearInterval(interval);
  }, [mutate, pusher]);
  return error ? "Could not check for matches. Retrying…" : data?.message;
};

/** Show the staff availability change result and refresh queue status after every outcome. */
export const useQuickPvpSwitch = () => {
  const utils = api.useUtils();
  return api.quickPvp.setEnabled.useMutation({
    onSuccess: (data) => {
      showMutationToast(data);
    },
    onSettled: () => utils.quickPvp.status.invalidate(),
  });
};
