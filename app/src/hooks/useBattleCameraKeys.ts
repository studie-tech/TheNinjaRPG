import { type RefObject, useEffect } from "react";
import { type HotkeyMap, isBattleHotkeyBlocked } from "@/libs/combat/hotkeys";

/** Orbit the visible battlefield while Q or E is held, including paused recordings. */
export function useBattleCameraKeys(
  camera: RefObject<{ setCameraTurn: (direction: number) => void } | null>,
  enabled: boolean,
  bindings?: HotkeyMap,
) {
  // Player-assigned actions always take precedence over sector camera bindings.
  useEffect(() => {
    if (!enabled) return;
    const held = new Set<string>();
    const update = () =>
      camera.current?.setCameraTurn(Number(held.has("e")) - Number(held.has("q")));
    const turn = (event: KeyboardEvent) => {
      const key = event.key.toLowerCase();
      if (key !== "q" && key !== "e") return;
      if (event.type === "keyup") held.delete(key);
      else {
        if (
          event.repeat ||
          event.ctrlKey ||
          event.metaKey ||
          event.altKey ||
          bindings?.[key] ||
          isBattleHotkeyBlocked(event)
        )
          return;
        held.add(key);
      }
      update();
    };
    const stop = () => {
      held.clear();
      update();
    };
    document.addEventListener("keydown", turn);
    document.addEventListener("keyup", turn);
    window.addEventListener("blur", stop);
    return () => {
      document.removeEventListener("keydown", turn);
      document.removeEventListener("keyup", turn);
      window.removeEventListener("blur", stop);
      stop();
    };
  }, [camera, enabled, bindings]);
}
