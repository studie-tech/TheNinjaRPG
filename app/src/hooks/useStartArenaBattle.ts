import { useEffect } from "react";
import type { RouterInputs, RouterOutputs } from "@/app/_trpc/client";
import { api } from "@/app/_trpc/client";
import { useCombatEntry } from "@/hooks/combatEntry";
import { useNavigationRouter as useRouter } from "@/hooks/navigation";
import { useArenaWakeConfirmationSetting } from "@/hooks/sleep";
import { useSingleFlight } from "@/hooks/useSingleFlight";
import { ARENA_WAKE_CONFIRMATION_REQUIRED } from "@/libs/actionReadiness";
import { showMutationToast } from "@/libs/toast";
import { pushToCombat } from "@/utils/routing";
import { useRequiredUserInfo, useUserDataSelector } from "@/utils/UserContext";

/**
 * Start an arena battle, retaining the selected action while its wake prompt is open.
 * A successful start navigates away, so only a failure frees the battle claim.
 */
export const useStartArenaBattle = (
  onStarted: (result: RouterOutputs["combat"]["startArenaBattle"]) => void,
) => {
  const { pusher, prepareUserUpdate, updateUser, refreshUser } = useRequiredUserInfo();
  const { data: actor } = useUserDataSelector((user) => ({
    userId: user.userId,
    status: user.status,
    autoWakeUp: user.autoWakeUp,
  }));
  const [confirmWake] = useArenaWakeConfirmationSetting();
  const router = useRouter();
  const flight = useSingleFlight();
  const wakePrompt = useSingleFlight<PendingArenaStart>();
  const { prepareCombatEntry, loadBattle } = useCombatEntry();

  const shouldConfirm = confirmWake && actor?.status === "ASLEEP" && actor.autoWakeUp;
  const { pending, release } = wakePrompt;
  const wakeRequest =
    shouldConfirm && pending?.userId === actor?.userId ? pending : null;
  useEffect(() => {
    if (pending && !wakeRequest) release(pending);
  }, [pending, wakeRequest, release]);

  const { mutate, isPending: isAttacking } = api.combat.startArenaBattle.useMutation({
    onMutate: () => {
      prepareCombatEntry();
      return prepareUserUpdate();
    },
    onSuccess: async (result, _variables, revision) => {
      if (result.success && result.battleId) {
        loadBattle(result.battleId, result.battle);
        await updateUser(result, { revision, refetch: false });
        pushToCombat(router, result.battleId);
        onStarted(result);
      } else {
        if (result.userRecovery) await updateUser(result, { revision, refetch: false });
        flight.release();
        showMutationToast(result);
        if (result.message === ARENA_WAKE_CONFIRMATION_REQUIRED) void refreshUser();
      }
    },
    onError: (error) => {
      flight.release();
      showMutationToast({ success: false, message: error.message });
    },
  });

  const dispatch = (request: PendingArenaStart, confirmedWake = false) => {
    if (isAttacking || !flight.claim()) return;
    mutate({
      ...request.input,
      ...(confirmWake && !confirmedWake ? { preventAutoWake: true } : {}),
      originSocketId: pusher?.connection.socket_id,
    });
    request.onDispatched?.();
  };
  const start = (input: ArenaStartInput, onDispatched?: () => void) => {
    if (!actor || isAttacking || flight.current() || wakePrompt.current()) return;
    const request = { input, userId: actor.userId, onDispatched };
    if (shouldConfirm) wakePrompt.claim(request);
    else dispatch(request);
  };
  const confirm = () => {
    if (!wakeRequest || !wakePrompt.owns(wakeRequest)) return;
    wakePrompt.release(wakeRequest);
    dispatch(wakeRequest, true);
  };

  return {
    start,
    isAttacking,
    wakeConfirmation: {
      open: !!wakeRequest,
      onCancel: () => wakePrompt.release(),
      onConfirm: confirm,
    },
  };
};

type ArenaStartInput = Omit<
  RouterInputs["combat"]["startArenaBattle"],
  "preventAutoWake"
>;

interface PendingArenaStart {
  input: ArenaStartInput;
  userId: string;
  onDispatched?: () => void;
}
