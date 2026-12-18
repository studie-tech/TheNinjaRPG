import { useAtom } from "jotai";
import { useEffect, useRef } from "react";
import { combatHeldResultAtom } from "@/utils/UserContext";

/** Leave the final battlefield visible after its last animation finishes. */
const RESULT_PAUSE_MS = 1000;
/** A stalled renderer must not prevent access to the result controls. */
const RESULT_HOLD_MS = 12000;

/**
 * Keep result controls hidden through the replay and its final pause, unless the player
 * taps on past them.
 */
export const useCombatResultHold = (battleId: string | undefined) => {
  const [heldResultVersion, setHeldResultVersion] = useAtom(combatHeldResultAtom);
  const pauseTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);

  useEffect(() => {
    if (heldResultVersion === undefined) return;
    const timeout = setTimeout(() => setHeldResultVersion(undefined), RESULT_HOLD_MS);
    return () => {
      clearTimeout(timeout);
      clearTimeout(pauseTimer.current);
      pauseTimer.current = undefined;
      setHeldResultVersion(undefined);
    };
  }, [battleId, heldResultVersion, setHeldResultVersion]);

  const onResultPresented = (version: number) => {
    if (
      heldResultVersion === undefined ||
      version < heldResultVersion ||
      pauseTimer.current !== undefined
    )
      return;
    pauseTimer.current = setTimeout(
      () => setHeldResultVersion(undefined),
      RESULT_PAUSE_MS,
    );
  };

  /** The player taps on past the replay: the result shows at once. */
  const skipResultHold = () => {
    if (heldResultVersion !== undefined) setHeldResultVersion(undefined);
  };

  return { heldResultVersion, setHeldResultVersion, onResultPresented, skipResultHold };
};
