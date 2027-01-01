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

/** Save rows as a CSV file. Browser only. */
export const downloadCsv = (rows: readonly (string | number)[][], filename: string) => {
  const csv = rows.map((row) => row.join(",")).join("\r\n");
  downloadBlob(new Blob([csv], { type: "text/csv;charset=utf-8" }), filename);
};

/**
 * What a fixed element drawn into the portal container is placed in and may cover, in the
 * window's coordinates. The Sector layout's layer for screens begins below its header and
 * ends above its bottom bar, and fixed elements in it count from its own corner.
 */
export const getFixedArea = (element: HTMLElement) => {
  const container = element.parentElement;
  const { innerWidth: right, innerHeight: bottom } = window;
  if (!container || container === document.body)
    return { left: 0, top: 0, right, bottom };
  const layer = container.getBoundingClientRect();
  return {
    left: layer.left,
    top: layer.top,
    right: Math.min(right, layer.right),
    bottom: Math.min(bottom, layer.bottom),
  };
};

/** The controls inside an element that Tab stops at, in their order. */
export const getTabStops = (element: HTMLElement) =>
  [
    ...element.querySelectorAll<HTMLElement>(
      "a[href],button,input,select,textarea,[tabindex]",
    ),
  ].filter(
    (control) =>
      control.tabIndex >= 0 &&
      !control.matches(":disabled") &&
      !control.closest("[inert]") &&
      // Browsers without it show what the window keeps out of view as well.
      control.checkVisibility?.() !== false,
  );

/** Whether a text field or list of choices has the keyboard. */
export const isTyping = () => {
  const active = document.activeElement;
  return (
    active instanceof HTMLElement &&
    (active.isContentEditable ||
      ["INPUT", "TEXTAREA", "SELECT"].includes(active.tagName))
  );
};

/**
 * Whether no control has the keyboard. Then the page has it, or an open dialog as a whole,
 * which takes it over from a control that goes away inside.
 */
export const isFocusLost = () => {
  const active = document.activeElement;
  return (
    !active ||
    active === document.body ||
    active.matches('[role=dialog][tabindex="-1"]')
  );
};

/** Whether a menu or dialog is open over the page, which can stand in a dialog itself. */
export const isOverlayOpen = () => openOverlays().length > 0;

/** The open menus, lists and dialogs, except a dialog that holds the page itself. */
export const openOverlays = () =>
  [
    ...document.querySelectorAll(
      "[role=dialog][data-state=open],[role=alertdialog],[role=menu][data-state=open],[role=listbox][data-state=open]",
    ),
  ].filter(
    (overlay) => !overlay.querySelector("[data-items-page],[data-jutsu-window]"),
  );

/** Hears an event of the whole page before anything else does; returns what ends it. */
export const hearFirst = <K extends keyof WindowEventMap>(
  type: K,
  listener: (event: WindowEventMap[K]) => void,
) => {
  window.addEventListener(type, listener, true);
  return () => window.removeEventListener(type, listener, true);
};
