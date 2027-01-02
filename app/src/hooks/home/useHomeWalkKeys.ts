import { type RefObject, useEffect, useRef } from "react";
import { isInField, openOverlays } from "@/utils/dom";

export type HomeWalkKey = "up" | "down" | "left" | "right";

/**
 * Walk with WASD or the arrows and use what is near with E. Letters work wherever the page has
 * no other use for them; arrows only inside the scene, since they scroll the page elsewhere.
 */
export const useHomeWalkKeys = ({
  sceneRef,
  isActive,
  onHold,
  onRelease,
  onUse,
}: {
  sceneRef: RefObject<HTMLElement | null>;
  isActive: boolean;
  /**
   * `button` tells the two keys of a direction apart. `isRepeat`: the keyboard repeats a key
   * that is held already.
   */
  onHold: (
    key: HomeWalkKey,
    isDown: boolean,
    isRepeat: boolean,
    button: string,
  ) => void;
  onRelease: () => void;
  onUse: () => void;
}) => {
  const latest = useRef({ isActive, onHold, onRelease, onUse });
  useEffect(() => {
    latest.current = { isActive, onHold, onRelease, onUse };
  });
  useEffect(() => {
    const press = (event: KeyboardEvent) => {
      const { isActive, onHold, onUse } = latest.current;
      const isDown = event.type === "keydown";
      const isInScene = !!sceneRef.current?.contains(event.target as Node);
      const direction =
        WALK_KEYS[event.code as keyof typeof WALK_KEYS] ??
        (isInScene || !isDown
          ? ARROW_KEYS[event.key as keyof typeof ARROW_KEYS]
          : undefined);
      const button = event.code || event.key;
      if (!isDown) {
        if (direction) onHold(direction, false, false, button);
        return;
      }
      if (
        !isActive ||
        event.ctrlKey ||
        event.metaKey ||
        event.altKey ||
        isInField(event.target) ||
        openOverlays(sceneRef.current).length
      )
        return;
      if (direction) {
        event.preventDefault();
        event.stopPropagation();
        onHold(direction, true, event.repeat, button);
      } else if (event.code === "KeyE" && !event.repeat) {
        event.preventDefault();
        onUse();
      }
    };
    const release = () => latest.current.onRelease();
    window.addEventListener("keydown", press, true);
    window.addEventListener("keyup", press, true);
    window.addEventListener("blur", release);
    return () => {
      window.removeEventListener("keydown", press, true);
      window.removeEventListener("keyup", press, true);
      window.removeEventListener("blur", release);
    };
  }, [sceneRef]);
};

/** By position, so the keys stay under the same fingers on every keyboard. */
const WALK_KEYS = { KeyW: "up", KeyA: "left", KeyS: "down", KeyD: "right" } as const;
const ARROW_KEYS = {
  ArrowUp: "up",
  ArrowLeft: "left",
  ArrowDown: "down",
  ArrowRight: "right",
} as const;
