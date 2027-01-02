/**
 * Save a Blob through a temporary anchor click. The object URL is revoked afterwards so the
 * blob memory can be released. Browser only.
 */
export const downloadBlob = (blob: Blob, filename: string) => {
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = filename;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  URL.revokeObjectURL(url);
};

/**
 * Scroll behavior honoring the visitor's motion preference. An explicit "smooth" overrides
 * the stylesheet's reduced-motion rules, so scripted scrolls must ask here; one that cannot
 * be asked scrolls at once. Browser only.
 */
export const getScrollBehavior = (): ScrollBehavior =>
  window.matchMedia?.("(prefers-reduced-motion: reduce)").matches === false
    ? "smooth"
    : "auto";

/** Whether the visitor asked for less motion right now. Browser only. */
export const isMotionReduced = () =>
  !!window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;

/**
 * The menus and dialogs open over a page, given any element of it. What stands around that
 * element is not over it: the sector layout shows whole pages in a dialog. Browser only.
 */
export const openOverlays = (page: Element | null) =>
  [
    // Radix popovers are dialogs too. Windows of other libraries carry no state, and can stay
    // in the page marked as hidden, as the cookie settings do.
    ...document.querySelectorAll(
      "[role=dialog]:not([data-state=closed]),[role=alertdialog],[role=menu]:not([data-state=closed]),[role=listbox][data-state=open]",
    ),
  ].filter(
    (overlay) =>
      !overlay.contains(page) && overlay.getAttribute("aria-hidden") !== "true",
  );

/** Whether a key was pressed in a field, which has its own use for it. Browser only. */
export const isInField = (target: EventTarget | null) =>
  target instanceof Element &&
  !!target.closest("input,textarea,select,[contenteditable=true]");

/** Save rows as a CSV file. Browser only. */
export const downloadCsv = (rows: readonly (string | number)[][], filename: string) => {
  const csv = rows.map((row) => row.join(",")).join("\r\n");
  downloadBlob(new Blob([csv], { type: "text/csv;charset=utf-8" }), filename);
};
