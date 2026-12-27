import { useEffect, useRef } from "react";
import { useFullscreenStage } from "@/hooks/useFullscreenStage";
import { useWorldStage } from "@/hooks/useWorldStage";

/** The world already fills the viewport. Only embedded touch games need to expand on start. */
export function useMinigameStage(inLobby: boolean, touchRunId?: string | null) {
  const fullscreen = useFullscreenStage();
  const { element, isFullscreen, toggle, exit } = fullscreen;
  const isWorld = useWorldStage(!inLobby);
  const staged = useRef<string | null>(null);
  useEffect(() => {
    if (inLobby) exit();
  }, [inLobby, exit]);
  useEffect(() => {
    if (isWorld || !element || !touchRunId || staged.current === touchRunId) return;
    staged.current = touchRunId;
    if (!isFullscreen && window.matchMedia("(pointer: coarse)").matches) toggle();
  }, [isWorld, element, touchRunId, isFullscreen, toggle]);
  return { ...fullscreen, isWorld, fill: isWorld || isFullscreen };
}
