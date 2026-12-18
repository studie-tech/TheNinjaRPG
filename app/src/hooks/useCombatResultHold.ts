import { useAtom } from "jotai";
import { useEffect, useRef } from "react";
import { combatHeldResultAtom } from "@/utils/UserContext";

/** Leave the final battlefield visible after its last animation finishes. */
const RESULT_PAUSE_MS = 1000;
/** A stalled renderer must not prevent access to the result controls. */
const RESULT_HOLD_MS = 12000;
/** Window for a browser to dispatch the click synthesized after a touch pointerup. */
const TRAILING_CLICK_MS = 500;

/**
 * Swallow the single synthesized click that follows a pointerup tap, releasing early on a
 * new user gesture or once the trailing-click window expires.
 */
const swallowTrailingClick = (onDone: () => void) => {
  let active = true;
  const disarm = () => {
    if (!active) return;
    active = false;
    clearTimeout(timer);
    document.removeEventListener("click", onClick, true);
    document.removeEventListener("pointerdown", disarm, true);
    document.removeEventListener("keydown", disarm, true);
    onDone();
  };
  const onClick = (event: MouseEvent) => {
    event.preventDefault();
    event.stopImmediatePropagation();
    disarm();
  };
  const timer = setTimeout(disarm, TRAILING_CLICK_MS);
  document.addEventListener("click", onClick, true);
  document.addEventListener("pointerdown", disarm, { capture: true, passive: true });
  document.addEventListener("keydown", disarm, { capture: true, passive: true });
  return disarm;
};

/**
 * Keep result controls hidden through the replay and its final pause, unless the player
 * taps on past them.
 */
export const useCombatResultHold = (battleId: string | undefined) => {
  const [heldResultVersion, setHeldResultVersion] = useAtom(combatHeldResultAtom);
  const pauseTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const clickGuardCleanup = useRef<(() => void) | undefined>(undefined);

  useEffect(() => () => clickGuardCleanup.current?.(), []);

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
    if (heldResultVersion === undefined) return;
    setHeldResultVersion(undefined);
    // Hiding the canvas on pointerup exposes result controls at the same coordinates
    // before the browser's trailing click arrives; drop that one click so it cannot act.
    clickGuardCleanup.current?.();
    clickGuardCleanup.current = swallowTrailingClick(() => {
      clickGuardCleanup.current = undefined;
    });
  };

  return { heldResultVersion, setHeldResultVersion, onResultPresented, skipResultHold };
};
