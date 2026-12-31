import type { RefObject } from "react";
import { useEffect, useRef } from "react";
import { isFocusLost } from "@/utils/dom";

/**
 * Gives a button its focus back after its own request: while that runs the button is
 * disabled, which drops the focus to the page. Call `expect` with the press; a focus that
 * has gone elsewhere meanwhile stays there.
 * @param isPending - true while the request runs; without a fallback, for as long as the
 *   button is disabled
 * @param fallback - takes the focus when the button is gone or stays disabled
 */
export const useFocusAfterPending = (
  isPending: boolean,
  fallback?: RefObject<HTMLElement | null>,
) => {
  const ref = useRef<HTMLButtonElement>(null);
  const isExpected = useRef(false);
  const wasPending = useRef(false);
  useEffect(() => {
    if (wasPending.current && !isPending && isExpected.current) {
      isExpected.current = false;
      const button = ref.current;
      if (isFocusLost())
        (button && !button.disabled ? button : fallback?.current)?.focus({
          preventScroll: true,
        });
    }
    wasPending.current = isPending;
  }, [isPending, fallback]);
  return {
    ref,
    expect: () => {
      isExpected.current = true;
    },
  };
};
