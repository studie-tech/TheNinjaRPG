import { useCallback, useEffect, useState } from "react";

const EXIT_FULLSCREEN_STAGE = "exit-fullscreen-stage";

/** Give the fullscreen stage inside the active dialog the first Escape. */
export const dismissFullscreenStageOnEscape = (
  event: KeyboardEvent,
  content: HTMLElement | null,
) => {
  const stage = content?.querySelector("[data-fullscreen-stage]");
  if (!stage || event.defaultPrevented) return;
  event.preventDefault();
  stage.dispatchEvent(new Event(EXIT_FULLSCREEN_STAGE));
};

/** Fill the current window without taking over the browser's display mode.
 * Keep popovers inside the stage and let nested dialogs handle Escape first.
 */
export const useFullscreenStage = <T extends HTMLElement = HTMLDivElement>(
  initiallyExpanded = false,
) => {
  const [element, setStageElement] = useState<T | null>(null);
  const [isFullscreen, setIsFullscreen] = useState(initiallyExpanded);
  const exit = useCallback(() => setIsFullscreen(false), []);
  const toggle = useCallback(() => setIsFullscreen((open) => !open), []);

  useEffect(() => {
    if (!isFullscreen) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape" && !event.defaultPrevented) exit();
    };
    const overflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    element?.setAttribute("data-fullscreen-stage", "");
    element?.addEventListener(EXIT_FULLSCREEN_STAGE, exit);
    const restoreAncestors = lowerConfiningAncestors(element);
    window.addEventListener("keydown", onKey);
    return () => {
      document.body.style.overflow = overflow;
      element?.removeAttribute("data-fullscreen-stage");
      element?.removeEventListener(EXIT_FULLSCREEN_STAGE, exit);
      restoreAncestors();
      window.removeEventListener("keydown", onKey);
    };
  }, [element, exit, isFullscreen]);

  return { setStageElement, element, isFullscreen, toggle, exit };
};

/**
 * Laid over the viewport, a stage stays beneath the site's header while a positioned
 * ancestor with a z-index confines it; those ancestors stand down until the returned
 * function restores them.
 */
const lowerConfiningAncestors = (stage: HTMLElement | null) => {
  const lowered: { element: HTMLElement; zIndex: string }[] = [];
  for (let node = stage?.parentElement; node; node = node.parentElement) {
    // The sector shell raises the entire dialog layer above its navigation.
    if (node.hasAttribute("data-sector-screen-layer")) break;
    const style = getComputedStyle(node);
    if (style.position === "static" || style.zIndex === "auto") continue;
    lowered.push({ element: node, zIndex: node.style.zIndex });
    node.style.zIndex = "auto";
  }
  return () => {
    for (const { element, zIndex } of lowered) element.style.zIndex = zIndex;
  };
};
