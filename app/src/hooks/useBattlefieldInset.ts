import { useCallback, useState } from "react";

/** Reserve a visible HUD row and the same clearance on either side of it. */
export const useBattlefieldInset = (edge: "top" | "bottom") => {
  const [inset, setInset] = useState(0);
  const controlRef = useCallback(
    (element: HTMLElement | null) => {
      if (!element) return;
      const measure = () => {
        const height = element.offsetHeight;
        const gap = height
          ? parseFloat(window.getComputedStyle(element)[edge]) || 0
          : 0;
        setInset(height + 2 * gap);
      };
      measure();
      const observer = new ResizeObserver(measure);
      observer.observe(element);
      return () => {
        observer.disconnect();
        setInset(0);
      };
    },
    [edge],
  );
  return { controlRef, inset };
};
