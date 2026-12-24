import { useEffect, useEffectEvent } from "react";

/**
 * Runs `onEscape` for the Escape key before any dialog around the caller sees it: the page
 * itself can stand in one, which would close over whatever is open inside. The handler
 * returns whether it took the key.
 */
export const useEscapeKey = (
  onEscape: (event: KeyboardEvent) => boolean,
  isEnabled = true,
) => {
  const handle = useEffectEvent((event: KeyboardEvent) => {
    if (event.key !== "Escape" || event.defaultPrevented) return;
    if (onEscape(event)) event.preventDefault();
  });
  useEffect(() => {
    if (!isEnabled) return;
    const listener = (event: KeyboardEvent) => handle(event);
    // Dialogs listen in the document's capture phase; the window's comes first.
    window.addEventListener("keydown", listener, true);
    return () => window.removeEventListener("keydown", listener, true);
  }, [isEnabled]);
};
