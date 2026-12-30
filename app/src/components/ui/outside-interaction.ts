/**
 * What lies over every dialog and sheet, outside them: Sonner's container of toasts, and
 * the instruction of a lesson, which points at its control, often one inside the overlay.
 */
const OVERLAID_SELECTOR = "[data-sonner-toaster], [data-coach-instruction]";

type OutsideInteractionEvent = {
  target: EventTarget | null;
  preventDefault: () => void;
};

/**
 * Wraps a Radix `onInteractOutside` handler so pressing or focusing a toast, such as
 * its dismiss action, or a lesson's instruction does not count as leaving the dialog or
 * sheet underneath it.
 */
export const ignoreOverlaidInteractions =
  <E extends OutsideInteractionEvent>(handler?: (event: E) => void) =>
  (event: E) => {
    if (event.target instanceof Element && event.target.closest(OVERLAID_SELECTOR)) {
      event.preventDefault();
      return;
    }
    handler?.(event);
  };
