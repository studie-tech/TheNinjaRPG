"use client";

import { atom, useAtom, useSetAtom } from "jotai";
import { Check, TriangleAlert } from "lucide-react";
import { nanoid } from "nanoid";
import { useCallback, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import type { ItemSlot } from "@/drizzle/constants";
import { useCosmetics } from "@/hooks/useCosmetics";
import { isNarrowPage } from "@/layout/items/controls";
import { DARK_SURFACE } from "@/layout/items/ItemCard";
import { cn } from "@/libs/shadui";

/**
 * The dark bar that says what a change of look did and offers to undo it once. It stands at
 * the foot of the cosmetics panel; on phones it holds to the bottom edge of the page while
 * that scrolls, with room of its own below the last tiles. An open slot list covers both
 * places, so there the bar stands in the list.
 */
export function LookUndo({ isInPicker = false }: { isInPicker?: boolean }) {
  const { wardrobe, select, refreshWardrobe } = useCosmetics();
  const [change, setChange] = useAtom(lookChangeAtom);
  const { save } = useLookSave();
  const [isPickerOpen, setIsPickerOpen] = useAtom(isPickerOpenAtom);
  const anchorRef = useRef<HTMLSpanElement>(null);
  const barRef = useRef<HTMLDivElement>(null);
  /** The narrow page the bar holds to, or null where it stands in its panel. */
  const [page, setPage] = useState<HTMLElement | null>(null);

  useEffect(() => {
    if (!isInPicker) return;
    setIsPickerOpen(true);
    return () => setIsPickerOpen(false);
  }, [isInPicker, setIsPickerOpen]);

  useEffect(() => {
    const root = anchorRef.current?.closest<HTMLElement>("[data-items-page]");
    if (isInPicker || !root || typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver((entries) => {
      const width = entries[0]?.contentRect.width ?? 0;
      setPage(width > 0 && isNarrowPage(width) ? root : null);
    });
    observer.observe(root);
    return () => observer.disconnect();
  }, [isInPicker]);

  const dismiss = useCallback(() => setChange(null), [setChange]);

  const undo = async () => {
    if (change?.status !== "offered") return;
    setChange({ ...change, status: "undoing" });
    let restored = 0;
    let failure: string | null = null;
    // At most one save per changed slot, each waiting for the one before.
    for (const { slot, itemId, variantId } of change.restore) {
      const result = await select
        .mutateAsync({ slot, itemId, ...(itemId ? { variantId } : {}) })
        .catch((error: unknown) => {
          failure = error instanceof Error ? error.message : "Try again";
          return null;
        });
      if (!result) break;
      if (!result.success) {
        failure = result.message;
        await refreshWardrobe();
        break;
      }
      restored += 1;
    }
    // The button leaves with the offer, so its focus goes back to what made the change.
    if (barRef.current?.contains(document.activeElement)) {
      const target = change.origin?.isConnected
        ? change.origin
        : anchorRef.current?.parentElement?.querySelector<HTMLElement>(
            "button:not([disabled])",
          );
      target?.focus({ preventScroll: true });
    }
    setChange((current) =>
      // Leaving Look, or a newer change, has taken the bar away meanwhile.
      current?.id !== change.id
        ? current
        : {
            ...current,
            status: failure === null ? "undone" : "failed",
            message:
              failure === null
                ? "Change undone"
                : `Could not undo ${restored > 0 ? "everything" : "this"}: ${failure}`,
          },
    );
  };

  const isVisible =
    !!change &&
    isInPicker === isPickerOpen &&
    (change.status !== "offered" || isShowing(wardrobe.data?.slots ?? [], change.next));
  const bar = (
    // Always present, so screen readers announce what appears in it; empty, it takes no
    // place among its neighbours.
    <div
      ref={barRef}
      role="status"
      className={cn(
        "shrink-0 empty:absolute",
        isInPicker && "sticky bottom-0 z-10",
        // Clear of the phone navigation's raised middle button and Sector's chat button.
        page &&
          "sticky bottom-[calc(var(--items-bottom)+20px)] z-20 max-md:in-data-[game-layout=sector]:mr-[42px]",
      )}
    >
      {isVisible && (
        <UndoBar
          key={change.id}
          change={change}
          onUndo={() => void save(undo)}
          onDismiss={dismiss}
        />
      )}
    </div>
  );
  return (
    <>
      <span ref={anchorRef} hidden />
      {page ? createPortal(bar, page) : bar}
    </>
  );
}

/** The bar itself, which leaves after a while unless the pointer or focus is on it. */
function UndoBar({
  change,
  onUndo,
  onDismiss,
}: {
  change: LookChange;
  onUndo: () => void;
  onDismiss: () => void;
}) {
  const { status, message } = change;
  const [isHovered, setIsHovered] = useState(false);
  const [isFocused, setIsFocused] = useState(false);
  const isHeld = isHovered || isFocused || status === "undoing";
  // Each status gets its full time: the undone one starts after "undoing" held the bar.
  useEffect(() => {
    if (isHeld) return;
    const timer = setTimeout(onDismiss, VISIBLE_MS);
    return () => clearTimeout(timer);
  }, [isHeld, onDismiss]);
  const Icon = status === "failed" ? TriangleAlert : Check;
  const canUndo = status === "offered" || status === "undoing";
  return (
    <fieldset
      aria-label="Last change of look"
      onPointerEnter={() => setIsHovered(true)}
      onPointerLeave={() => setIsHovered(false)}
      onFocus={() => setIsFocused(true)}
      onBlur={() => setIsFocused(false)}
      className={cn(
        "text-scaled-13/17 flex min-w-0 items-stretch overflow-hidden rounded-[12px] border shadow-[0_8px_22px_rgb(0_0_0/0.28)]",
        DARK_SURFACE,
      )}
    >
      {/* Its margins set the bar's height: a fieldset does not centre within a minimum height. */}
      <Icon
        className="my-[15px] ml-[14px] h-[16px] w-[16px] shrink-0 self-center"
        aria-hidden
      />
      <span className="min-w-0 flex-1 self-center px-[10px] py-[8px] break-words">
        {message}
      </span>
      {canUndo && (
        <button
          type="button"
          // Stays focusable while saving, so keyboard focus is not lost.
          aria-disabled={status === "undoing"}
          aria-busy={status === "undoing"}
          onClick={onUndo}
          className="my-[4px] shrink-0 cursor-pointer border-l border-white/20 px-[16px] font-bold outline-none hover:bg-white/10 focus-visible:ring-2 focus-visible:ring-current focus-visible:ring-inset aria-disabled:cursor-default aria-disabled:opacity-60"
        >
          {status === "undoing" ? "Undoing…" : "Undo"}
        </button>
      )}
    </fieldset>
  );
}

/**
 * Offers to undo a change of look: `next` is what the slots are asked to show and `slots`
 * what they show before. The bar appears once the wardrobe shows `next`, so a refused save
 * offers nothing, and each offer replaces the one before.
 */
export const useOfferLookUndo = () => {
  const setChange = useSetAtom(lookChangeAtom);
  const { isBusy, save } = useLookSave();
  const offer = (message: string, next: LookSelection[], slots: ShownSlot[]) =>
    setChange({
      id: nanoid(),
      status: "offered",
      message,
      next,
      restore: next.map(({ slot }) => {
        const shown = slots.find((entry) => entry.slot === slot);
        return {
          slot,
          itemId: shown?.itemId ?? null,
          variantId: shown?.itemId ? (shown.variantId ?? null) : null,
        };
      }),
      origin:
        document.activeElement instanceof HTMLElement ? document.activeElement : null,
    });
  return {
    offer,
    withdraw: () => setChange(null),
    isBusy,
    save,
  };
};

/** Forgets an offer when Look opens or closes, whose saves may outlast it. */
export const useClearLookUndo = () => {
  const setChange = useSetAtom(lookChangeAtom);
  useEffect(() => {
    setChange(null);
    return () => setChange(null);
  }, [setChange]);
};

/** Whether every slot shows what was chosen for it. */
const isShowing = (slots: ShownSlot[], chosen: LookSelection[]) =>
  chosen.every(({ slot, itemId, variantId }) => {
    const shown = slots.find((entry) => entry.slot === slot);
    return (
      (shown?.itemId ?? null) === itemId &&
      (!itemId || (shown?.variantId ?? null) === variantId)
    );
  });

// A save can span several slots and outlive the controls and Undo bar when switching modes.
const isSavingLookAtom = atom(false);
const useLookSave = () => {
  const [isBusy, setBusy] = useAtom(isSavingLookAtom);
  const save = (change: () => Promise<void>) => {
    if (isBusy) return;
    setBusy(true);
    return change().finally(() => setBusy(false));
  };
  return { isBusy, save };
};

const lookChangeAtom = atom<LookChange | null>(null);
const isPickerOpenAtom = atom(false);

/** How long the bar stays, enough to read it and reach Undo. */
const VISIBLE_MS = 8000;

export type LookSelection = {
  slot: Exclude<ItemSlot, "NONE">;
  itemId: string | null;
  variantId: string | null;
};

type ShownSlot = { slot: ItemSlot; itemId: string | null; variantId: string | null };

type LookChange = {
  id: string;
  status: "offered" | "undoing" | "undone" | "failed";
  message: string;
  next: LookSelection[];
  restore: LookSelection[];
  /** What had focus when the change was made. */
  origin: HTMLElement | null;
};
