import type React from "react";
import { cloneElement, isValidElement } from "react";
import { toast as sonnerToast, type ToastClassnames } from "sonner";

// ---------------------------------------------------------------------------
// Types ---------------------------------------------------------------------
// ---------------------------------------------------------------------------

export type ToastVariant = "default" | "destructive";

export interface ToastOptions {
  /** Used as the main headline of the toast */
  title?: React.ReactNode;
  classNames?: ToastClassnames;
  /** Additional details rendered under the title */
  description?: React.ReactNode;
  /** Visual intent: "destructive" renders sonner's error style */
  variant?: ToastVariant;
  icon?: React.ReactNode;
  /** Optional action element or configuration passed straight to sonner */
  action?: React.ReactNode;
  /** Display duration in milliseconds; omitted values use the toaster default. */
  duration?: number;
  /** Toasts sharing an id replace each other instead of stacking. */
  id?: string | number;
}

// ---------------------------------------------------------------------------
// Wrapper -------------------------------------------------------------------
// ---------------------------------------------------------------------------

/** Object-style toast adapter over `sonner`. */
export const toast = (options: ToastOptions) => {
  const { title, description, variant = "default", action, ...rest } = options;

  const message = title ?? "";
  const sonnerOpts = { description, action, ...rest };

  if (variant === "destructive") {
    return sonnerToast.error(message, sonnerOpts);
  }
  return sonnerToast(message, sonnerOpts);
};

/** Sonner needs a new description reference to recalculate the offsets of stacked toasts. */
export const remeasureToast = (id: string) => {
  const active = sonnerToast.getToasts().find((notice) => notice.id === id);
  if (!active || !("description" in active) || !isValidElement(active.description))
    return;
  // Preserve the mounted child and its query while updating only a still-visible toast.
  const update = active.type === "error" ? sonnerToast.error : sonnerToast;
  update(active.title, { id, description: cloneElement(active.description) });
};

// ---------------------------------------------------------------------------
// Re-exports -----------------------------------------------------------------
// ---------------------------------------------------------------------------

toast.dismiss = sonnerToast.dismiss;
