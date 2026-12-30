const OVERLAID_SELECTOR = "[data-sonner-toaster], [data-coach-instruction]";

type OutsideInteractionEvent = {
  target: EventTarget | null;
  preventDefault: () => void;
};

/** Keep the dialog or sheet open when a player presses or focuses a toast or lesson instruction. */
export const ignoreOverlaidInteractions =
  <E extends OutsideInteractionEvent>(handler?: (event: E) => void) =>
  (event: E) => {
    if (event.target instanceof Element && event.target.closest(OVERLAID_SELECTOR)) {
      event.preventDefault();
      return;
    }
    handler?.(event);
  };
