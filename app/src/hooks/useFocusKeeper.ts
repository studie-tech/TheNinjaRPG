import type { RefObject } from "react";
import { useEffect, useRef } from "react";
import { findJutsuControl, isVisible } from "@/hooks/useOpenedJutsu";

/**
 * Finds the keyboard a new place in the jutsu window when the control that had it is gone:
 * a tile that left its list, a button that did what it was there for. A jutsu keeps it where
 * it stands now; otherwise the open details go on with it, or the list.
 */
export const useFocusKeeper = ({
  rootRef,
  listRef,
  headingRef,
}: {
  rootRef: RefObject<HTMLElement | null>;
  listRef: RefObject<HTMLElement | null>;
  /** The heading of the open details. */
  headingRef: RefObject<HTMLElement | null>;
}) => {
  const lastRef = useRef<Focused | null>(null);

  useEffect(() => {
    const root = rootRef.current;
    if (!root) return;
    const onFocusIn = ({ target }: FocusEvent) => {
      if (target instanceof HTMLElement) lastRef.current = describe(target);
    };
    // Browsers tell of a control that is being removed in different ways, so whether the
    // player left it is asked once it is either gone or still there.
    const onFocusOut = ({ target }: FocusEvent) =>
      setTimeout(() => {
        const last = lastRef.current;
        if (last?.element !== target || !last.element.isConnected) return;
        if (document.activeElement !== last.element) lastRef.current = null;
      });
    root.addEventListener("focusin", onFocusIn);
    root.addEventListener("focusout", onFocusOut);
    return () => {
      root.removeEventListener("focusin", onFocusIn);
      root.removeEventListener("focusout", onFocusOut);
    };
  }, [rootRef]);

  // After every render, as any of them can take the control away.
  useEffect(() => {
    const root = rootRef.current;
    const last = lastRef.current;
    if (!root || !last || last.element.isConnected) return;
    lastRef.current = null;
    if (document.activeElement !== document.body) return;
    const { jutsu, isInDetails } = last;
    const [list, heading] = [listRef.current, headingRef.current];
    const next =
      (jutsu && findJutsuControl(root, jutsu)) ||
      (heading && (isInDetails || !list || !isVisible(list)) ? heading : list);
    next?.focus({ preventScroll: true });
  });
};

/** What has to be known of a control once it is gone. */
const describe = (element: HTMLElement): Focused => {
  const from = (["tile", "slot", "queue"] as const).find((place) =>
    element.hasAttribute(`data-jutsu-${place}`),
  );
  const jutsuId = from && element.getAttribute(`data-jutsu-${from}`);
  return {
    element,
    jutsu: from && jutsuId ? { jutsuId, from } : null,
    isInDetails: !!element.closest("[data-jutsu-details]"),
  };
};

type Focused = {
  element: HTMLElement;
  /** The jutsu it stands for, and where. */
  jutsu: Parameters<typeof findJutsuControl>[1] | null;
  isInDetails: boolean;
};
