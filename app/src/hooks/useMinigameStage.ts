import { useEffect, useRef } from "react";
import { useFullscreenStage } from "@/hooks/useFullscreenStage";
import { useWorldStage } from "@/hooks/useWorldStage";

/** The world already fills the viewport. Only embedded touch games need to expand on start. */
export function useMinigameStage(touchRunId?: string | null) {
  const fullscreen = useFullscreenStage();
  const { element, isFullscreen, toggle } = fullscreen;
  const isWorld = useWorldStage();
  const staged = useRef<string | null>(null);
  useEffect(() => {
    if (isWorld || !element || !touchRunId || staged.current === touchRunId) return;
    staged.current = touchRunId;
    if (!isFullscreen && window.matchMedia("(pointer: coarse)").matches) toggle();
  }, [isWorld, element, touchRunId, isFullscreen, toggle]);
  return { ...fullscreen, isWorld, fill: isWorld || isFullscreen };
}
