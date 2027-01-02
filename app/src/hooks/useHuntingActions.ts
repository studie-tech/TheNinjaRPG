import { useState } from "react";
import { api, type RouterInputs } from "@/app/_trpc/client";
import { useCombatEntry } from "@/hooks/combatEntry";
import { useNavigationRouter as useRouter } from "@/hooks/navigation";
import { showActionReadinessToast } from "@/libs/actionFeedback";
import { pushToCombat } from "@/utils/routing";
import { useUserInfo } from "@/utils/UserContext";
import type { UserDeltaResponse } from "@/validators/userCache";

/** The board, travel and embedded result share one reservation, player revision and combat entry. */
export function useHuntingActions(onStarted?: () => void, sector?: number) {
  const router = useRouter();
  const [message, setMessage] = useState("");
  const { prepareCombatEntry, loadBattle } = useCombatEntry();
  const utils = api.useUtils();
  const { updateUser, prepareUserUpdate, pusher, timeDiff } = useUserInfo();
  const refreshTrails = () =>
    utils.hunting.getTrails.invalidate(sector === undefined ? undefined : { sector });
  const refreshSession = (input: SessionInput) =>
    Promise.all([
      utils.hunting.getBoard.invalidate(),
      utils.hunting.getSession.invalidate(),
      // Accepting or finishing a hunt changes eligibility in every sector.
      // Reset discards in-flight reads and refetches only the observed map.
      "action" in input && input.action === "prepare"
        ? refreshTrails()
        : utils.hunting.getTrails.reset(),
    ]);
  const handleError = (e: { message: string }, input: SessionInput) => {
    setMessage(e.message);
    // The session change may have committed before the response was lost.
    return refreshSession(input);
  };
  /** Keep expected rejections beside the action and refetch authoritative state after success. */
  const refresh = async (
    result: UserDeltaResponse,
    input: SessionInput,
    revision: number | undefined,
  ) => {
    showActionReadinessToast(result);
    if (
      result.success ||
      result.userPatch ||
      result.actionNotice ||
      result.userRecovery
    )
      await updateUser(result, {
        revision,
        refetch: sector === undefined && !!(result.success || result.userPatch),
      });
    setMessage(sector !== undefined && result.success ? "" : result.message);
    if (result.success) await refreshSession(input);
    else if (sector !== undefined) await refreshTrails();
  };
  const accept = api.hunting.accept.useMutation({
    onSuccess: refresh,
    onMutate: prepareUserUpdate,
    onError: handleError,
  });
  const action = api.hunting.sessionAction.useMutation({
    onSuccess: refresh,
    onMutate: prepareUserUpdate,
    onError: handleError,
  });
  const start = api.hunting.start.useMutation({
    onMutate: () => {
      if (!onStarted) prepareCombatEntry();
      return prepareUserUpdate();
    },
    onSuccess: async (result, _variables, revision) => {
      showActionReadinessToast(result);
      setMessage(sector !== undefined && result.success ? "" : result.message);
      if (result.success && "battleId" in result && result.battleId) {
        if (!onStarted) loadBattle(result.battleId, result.battle);
        // Clear the previous result before publishing the new battle, as arena starts do.
        onStarted?.();
        await updateUser(result, { revision });
        if (sector !== undefined)
          void utils.hunting.getTrails.invalidate({ sector }, { refetchType: "none" });
        if (onStarted) {
          // Embedded hunts stay on this page, which shows the battle and the board.
          await Promise.all([
            utils.hunting.getBoard.invalidate(),
            utils.hunting.getSession.invalidate(),
            utils.combat.getBattle.invalidate(),
          ]);
        } else {
          pushToCombat(router, result.battleId);
          // The board refetches when the player returns to it; the battle keeps its prefetch.
          void utils.hunting.getBoard.invalidate(undefined, { refetchType: "none" });
          void utils.hunting.getSession.invalidate(undefined, { refetchType: "none" });
        }
      } else {
        if (result.userRecovery) await updateUser(result, { revision, refetch: false });
        if (sector !== undefined) await refreshTrails();
        else await utils.hunting.getBoard.invalidate();
      }
    },
    onError: (e) => {
      setMessage(e.message);
      if (sector !== undefined) void refreshTrails();
    },
  });
  const pending = accept.isPending || action.isPending || start.isPending;

  return { message, accept, action, start, pending, pusher, timeDiff };
}

type SessionInput =
  | RouterInputs["hunting"]["accept"]
  | RouterInputs["hunting"]["sessionAction"];
