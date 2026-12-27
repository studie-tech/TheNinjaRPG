"use client";

import type React from "react";
import { type SetStateAction, useContext, useEffect, useRef, useState } from "react";
import { useNavigationRouter } from "@/hooks/navigation";
import Modal from "@/layout/Modal";
import { ScreenDismissContext } from "@/screens/ScreenNavigationContext";

const LAYOUT_CHANGE = "before-game-layout-change";

/** Layout changes remount the page even when the route stays the same. */
export function confirmLayoutChange(change: () => void) {
  const event = new CustomEvent(LAYOUT_CHANGE, { cancelable: true, detail: change });
  if (document.dispatchEvent(event)) change();
}

/**
 * Ask before discarding an editor's unsaved work. While `isDirty`, closing or reloading
 * the tab triggers the browser's leave prompt. Internal links, ContentBox back buttons
 * and layout switches open a "Discard unsaved changes?" dialog that continues the
 * navigation only once confirmed. `confirmDiscard` runs an in-page action that replaces
 * the draft (New, load another entry) through the same dialog. Render `dialog` once.
 *
 * The App Router has no cancellable route-change event, so the browser's own Back button
 * is not intercepted. `copy` replaces the editor wording for other kinds of unsaved work.
 */
export const useUnsavedChangesGuard = (
  isDirty: boolean,
  copy: UnsavedChangesCopy = {},
) => {
  const router = useNavigationRouter();
  const dismissGuardRef = useContext(ScreenDismissContext);
  const [pendingAction, setPendingAction] = useState<(() => void) | null>(null);
  // Set while a confirmed click is replayed, so the guard lets it through.
  const isReplaying = useRef(false);

  useEffect(() => {
    if (!isDirty) return;
    if (dismissGuardRef)
      dismissGuardRef.current = (action) => setPendingAction(() => action);
    /** Require browser confirmation before closing or reloading a dirty editor. */
    const onBeforeUnload = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = "";
    };
    const onLayoutChange = (event: Event) => {
      if (event.defaultPrevented) return;
      event.preventDefault();
      const change = (event as CustomEvent<() => void>).detail;
      setPendingAction(() => change);
    };
    const onClick = (event: MouseEvent) => {
      if (isReplaying.current || event.defaultPrevented) return;
      const target = event.target instanceof Element ? event.target : null;
      const back = target?.closest<HTMLElement>("[data-content-box-back]");
      const anchor = isPlainClick(event)
        ? target?.closest<HTMLAnchorElement>("a[href]")
        : null;
      const href = leavingHref(anchor);
      if (!back && !href) return;
      event.preventDefault();
      event.stopPropagation();
      // Replay link actions so a menu can close and onNavigate can handle a visit.
      const control =
        back ?? (anchor?.hasAttribute("data-link-action") ? anchor : null);
      setPendingAction(() => () => {
        if (!control?.isConnected) {
          if (href) router.push(href);
          return;
        }
        isReplaying.current = true;
        try {
          control.click();
        } finally {
          isReplaying.current = false;
        }
      });
    };
    document.addEventListener(LAYOUT_CHANGE, onLayoutChange);
    window.addEventListener("beforeunload", onBeforeUnload);
    document.addEventListener("click", onClick, true);
    return () => {
      if (dismissGuardRef) dismissGuardRef.current = null;
      document.removeEventListener(LAYOUT_CHANGE, onLayoutChange);
      window.removeEventListener("beforeunload", onBeforeUnload);
      document.removeEventListener("click", onClick, true);
    };
  }, [isDirty, router, dismissGuardRef]);

  /** Run a draft-replacing action immediately when clean, or queue it for confirmation. */
  const confirmDiscard = (action: () => void) => {
    if (isDirty) setPendingAction(() => action);
    else action();
  };

  const isOpen = pendingAction !== null;
  /** Treat dialog dismissal as cancellation of the deferred action. */
  const setIsOpen = (open: SetStateAction<boolean>) => {
    const next = typeof open === "function" ? open(isOpen) : open;
    if (!next) setPendingAction(null);
  };

  const dialog = (
    <Modal
      title={copy.title ?? "Discard unsaved changes?"}
      isOpen={isOpen}
      setIsOpen={setIsOpen}
      proceed_label={copy.proceedLabel ?? "Discard changes"}
      confirmClassName="bg-red-600 text-white hover:bg-red-700"
      onAccept={() => {
        const action = pendingAction;
        setPendingAction(null);
        action?.();
      }}
    >
      {copy.message ??
        "This editor has changes that are not saved yet. Continuing discards them."}
    </Modal>
  );

  return { confirmDiscard, dialog };
};

/** `useUnsavedChangesGuard` for an editor that only needs its leave confirmation. */
export const UnsavedChangesGuard: React.FC<{ isDirty: boolean }> = ({ isDirty }) =>
  useUnsavedChangesGuard(isDirty).dialog;

/** A primary-button click without modifier keys, which would open a new tab or window. */
const isPlainClick = (event: MouseEvent) =>
  event.button === 0 &&
  !event.metaKey &&
  !event.ctrlKey &&
  !event.shiftKey &&
  !event.altKey;

/** The in-app path an anchor leaves the current page for, or null if it stays or opens elsewhere. */
export const leavingHref = (anchor: HTMLAnchorElement | null | undefined) => {
  if (!anchor || anchor.hasAttribute("download")) return null;
  if (anchor.target && anchor.target !== "_self") return null;
  const url = new URL(anchor.href, window.location.href);
  if (url.origin !== window.location.origin) return null;
  if (
    url.pathname === window.location.pathname &&
    url.search === window.location.search
  )
    return null;
  return `${url.pathname}${url.search}${url.hash}`;
};

/** The guard dialog's wording. */
interface UnsavedChangesCopy {
  title?: string;
  message?: string;
  proceedLabel?: string;
}
