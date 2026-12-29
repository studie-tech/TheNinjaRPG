import type { RefObject } from "react";
import { useLayoutEffect, useState } from "react";
import { isNarrowPage } from "@/layout/items/controls";

/**
 * Whether the element stacks its panels, as on phones. For what has to stand somewhere else
 * then; what only looks different uses the container classes.
 */
export const useIsNarrow = (ref: RefObject<HTMLElement | null>) => {
  const [isNarrow, setIsNarrow] = useState(false);
  useLayoutEffect(() => {
    const element = ref.current;
    if (!element) return;
    // Measured before the first paint, so a phone never flashes the wide layout.
    if (element.clientWidth > 0) setIsNarrow(isNarrowPage(element.clientWidth));
    if (typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(([entry]) => {
      if (entry) setIsNarrow(isNarrowPage(entry.contentRect.width));
    });
    observer.observe(element);
    return () => observer.disconnect();
  }, [ref]);
  return isNarrow;
};
