"use client";

import { Keyboard, X } from "lucide-react";
import type React from "react";
import {
  useEffect,
  useEffectEvent,
  useLayoutEffect,
  useRef,
  useSyncExternalStore,
} from "react";
import { Button } from "@/components/ui/button";
import {
  Popover,
  PopoverClose,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";

/**
 * The Shortcuts and tips button: what the mouse does on the Items page and the keys that act
 * on the opened item, else on the one pointed at. It shows only on devices with a keyboard.
 */
export function ItemShortcutsButton() {
  return (
    <Popover>
      <PopoverTrigger asChild>
        <Button
          variant="outline"
          size="icon"
          className="bg-card h-[36px] w-[36px] rounded-[10px] not-any-pointer-fine:hidden"
          aria-label="Shortcuts and tips"
          hoverText="Shortcuts"
        >
          <Keyboard className="size-[18px]" aria-hidden />
        </Button>
      </PopoverTrigger>
      <PopoverContent
        align="end"
        className="flex w-[min(440px,calc(100vw-16px))] flex-col gap-[12px] rounded-[16px] p-[16px]"
        aria-label="Shortcuts and tips"
      >
        <div className="flex items-center justify-between">
          <h3 className="text-primary dark:text-primary-foreground text-scaled-16 font-bold">
            Shortcuts and tips
          </h3>
          <PopoverClose asChild>
            <Button
              variant="ghost"
              size="icon"
              className="text-muted-foreground h-[32px] w-[32px]"
              aria-label="Close shortcuts"
            >
              <X className="size-[16px]" aria-hidden />
            </Button>
          </PopoverClose>
        </div>
        <h4 className="text-muted-foreground text-scaled-12 font-semibold tracking-[.06em] uppercase">
          Mouse
        </h4>
        <dl className="text-scaled-13/18 grid grid-cols-[150px_1fr] gap-x-[12px] gap-y-[6px]">
          {MOUSE_TIPS.map(([action, effect]) => (
            <div key={action} className="contents">
              <dt className="font-semibold">{action}</dt>
              <dd className="text-muted-foreground">{effect}</dd>
            </div>
          ))}
        </dl>
        <h4 className="text-muted-foreground text-scaled-12 font-semibold tracking-[.06em] uppercase">
          Keys, on the opened item, else the one you hover
        </h4>
        <dl className="text-scaled-13/20 grid grid-cols-2 gap-x-[16px] gap-y-[6px]">
          {ITEM_KEYS.map(({ key, label }) => (
            <div key={key} className="flex items-center gap-[8px]">
              <dt>
                <KeyHint>{key}</KeyHint>
              </dt>
              <dd>{label}</dd>
            </div>
          ))}
        </dl>
        <p className="text-muted-foreground text-scaled-12 leading-scaled-17">
          Selling still asks to confirm, and dropping has no key. Buttons show their key
          while a keyboard is in use; phones use tap and long-press instead.
        </p>
      </PopoverContent>
    </Popover>
  );
}

/** A key as a small keycap; shown on devices with a keyboard only. */
export function KeyHint({
  children,
  isOnDark = false,
}: {
  children: React.ReactNode;
  /** On a filled button, the cap takes the button's own text colour. */
  isOnDark?: boolean;
}) {
  return (
    <kbd
      className={
        isOnDark
          ? "text-scaled-11 leading-scaled-18 inline-block min-w-[18px] rounded-[5px] border border-current/40 bg-current/15 px-[4px] text-center font-sans font-semibold not-any-pointer-fine:hidden"
          : "border-input bg-muted text-scaled-11 leading-scaled-18 inline-block min-w-[20px] rounded-[5px] border border-b-2 px-[6px] text-center font-sans font-semibold not-any-pointer-fine:hidden"
      }
    >
      {children}
    </kbd>
  );
}

/**
 * Item keys on the Items page, read from the whole document while no field, menu or dialog
 * has the keyboard. `target` finds the tile they act on, if any.
 */
export function useItemShortcuts({
  isEnabled,
  target,
  onKey,
}: {
  isEnabled: boolean;
  target: () => HTMLElement | undefined;
  onKey: (key: ItemKey, tile: HTMLElement | undefined) => boolean;
}) {
  const handle = useEffectEvent((event: KeyboardEvent, isOnDropdown = false) => {
    if (!isEnabled || event.defaultPrevented) return;
    if (event.altKey || event.ctrlKey || event.metaKey) return;
    if (isTyping() || isPageCovered()) return;
    const key = KEY_OF[event.key.toLowerCase()];
    if (!key) return;
    if (isOnDropdown) event.preventDefault();
    // A held key would go on with whatever slides under the pointer next.
    if (event.repeat) return;
    if (onKey(key, target())) event.preventDefault();
  });
  useEffect(() => {
    const listener = (event: KeyboardEvent) => handle(event);
    // A closed dropdown in focus would also choose the entry starting with the letter, so
    // there the key is taken before it arrives.
    const onDropdown = (event: KeyboardEvent) => {
      if (document.activeElement?.matches("[role=combobox]")) handle(event, true);
    };
    document.addEventListener("keydown", listener);
    document.addEventListener("keydown", onDropdown, true);
    return () => {
      document.removeEventListener("keydown", listener);
      document.removeEventListener("keydown", onDropdown, true);
    };
  }, []);
}

/**
 * Finds the tile the player points at, a backpack tile or an equipped slot. The mouse
 * moving across the screen or the wheel names the one under the mouse. The player's own
 * Tab, or a card or slot list that closes and gives the focus back, names the focused one
 * until the mouse moves or the wheel turns again. What moves by itself never counts: tiles
 * sliding under a still mouse, which browsers report as hover and pointer events, and
 * focus handed back by a new order, a dialog or the window.
 */
export function usePointedTile({
  carried,
  stored,
  isCardOpen,
  isListOpen,
}: {
  /** The rows behind the tiles, which move when these change. */
  carried: unknown;
  stored: unknown;
  isCardOpen: boolean;
  isListOpen: boolean;
}) {
  const aim = useRef<"focus" | "wheel" | { userItemId?: string }>("focus");
  const pointedTile = () => {
    if (aim.current === "focus") return tileAt(document.activeElement);
    const hovered = hoveredTile();
    return aim.current === "wheel" ||
      hovered?.dataset.userItemId === aim.current.userItemId
      ? hovered
      : undefined;
  };
  // Scrolling goes on after the wheel turned, so its tile is the one under the mouse at the
  // next press or change of the list.
  const settleWheel = () => {
    if (aim.current !== "wheel") return;
    aim.current = { userItemId: hoveredTile()?.dataset.userItemId };
  };
  useLayoutEffect(() => {
    settleWheel();
  }, [carried, stored]);
  useLayoutEffect(() => {
    if (!isCardOpen && !isListOpen) return;
    return () => {
      aim.current = "focus";
    };
  }, [isCardOpen, isListOpen]);
  useEffect(() => {
    let last: { x: number; y: number } | undefined;
    const onMove = ({ pointerType, screenX: x, screenY: y, target }: PointerEvent) => {
      if (pointerType === "touch") return;
      // The first report only says where the mouse is.
      const isMoved = !!last && (last.x !== x || last.y !== y);
      last = { x, y };
      if (isMoved) aim.current = { userItemId: tileAt(target)?.dataset.userItemId };
    };
    const onWheel = () => {
      // Over a menu or dialog it says nothing about the tile behind.
      if (!isPageCovered()) aim.current = "wheel";
    };
    const onKeyDown = ({ key, altKey, ctrlKey, metaKey }: KeyboardEvent) => {
      // Shift is held for the summaries while the wheel turns.
      if (key !== "Shift") settleWheel();
      if (key !== "Tab" || altKey || ctrlKey || metaKey || isPageCovered()) return;
      aim.current = "focus";
    };
    const options = { capture: true, passive: true };
    document.addEventListener("pointermove", onMove, options);
    document.addEventListener("wheel", onWheel, options);
    document.addEventListener("keydown", onKeyDown, options);
    document.addEventListener("pointerdown", settleWheel, options);
    return () => {
      document.removeEventListener("pointermove", onMove, options);
      document.removeEventListener("wheel", onWheel, options);
      document.removeEventListener("keydown", onKeyDown, options);
      document.removeEventListener("pointerdown", settleWheel, options);
    };
  }, []);
  return pointedTile;
}

/** The backpack tile, whose star stands beside its button, or worn slot around an element. */
const tileAt = (target: EventTarget | null | undefined) => {
  if (!(target instanceof Element)) return undefined;
  const tile =
    target.closest<HTMLElement>("[data-user-item-id]") ??
    target
      .closest("[data-item-tile]")
      ?.querySelector<HTMLElement>("[data-user-item-id]");
  return tile ?? undefined;
};
const hoveredTile = () => tileAt([...document.querySelectorAll(":hover")].at(-1));

/** Whether a text field or list of choices has the keyboard. */
export const isTyping = () => {
  const active = document.activeElement;
  return (
    active instanceof HTMLElement &&
    (active.isContentEditable ||
      ["INPUT", "TEXTAREA", "SELECT"].includes(active.tagName))
  );
};

/** Whether a menu or dialog is open over the page, which can stand in a dialog itself. */
export const isOverlayOpen = () => openOverlays().length > 0;

/** The same for the item keys, which go on in the page's own sheet. */
const isPageCovered = () =>
  openOverlays().some((overlay) => !overlay.matches("[data-item-sheet]"));

const openOverlays = () =>
  [
    ...document.querySelectorAll(
      "[role=dialog][data-state=open],[role=alertdialog],[role=menu][data-state=open],[role=listbox][data-state=open]",
    ),
  ].filter((overlay) => !overlay.querySelector("[data-items-page]"));

/**
 * Track Shift even before a tile is reached, but only update the active summary.
 * Leaving the window lets go of it, so a summary never sticks after Alt-Tab.
 */
export const useIsShiftHeld = (isActive: boolean) =>
  useSyncExternalStore(
    subscribeShift,
    () => isActive && isShiftHeld,
    () => false,
  );

let isShiftHeld = false;
const shiftListeners = new Set<() => void>();
const setShift = (held: boolean) => {
  if (held === isShiftHeld) return;
  isShiftHeld = held;
  for (const listener of shiftListeners) listener();
};
const onShiftKey = (event: KeyboardEvent) => {
  if (event.key === "Shift") setShift(event.type === "keydown");
};
const onShiftReset = () => setShift(false);
const subscribeShift = (listener: () => void) => {
  if (shiftListeners.size === 0) {
    window.addEventListener("keydown", onShiftKey);
    window.addEventListener("keyup", onShiftKey);
    window.addEventListener("blur", onShiftReset);
  }
  shiftListeners.add(listener);
  return () => {
    shiftListeners.delete(listener);
    if (shiftListeners.size > 0) return;
    window.removeEventListener("keydown", onShiftKey);
    window.removeEventListener("keyup", onShiftKey);
    window.removeEventListener("blur", onShiftReset);
    isShiftHeld = false;
  };
};

const MOUSE_TIPS: [string, string][] = [
  ["Shift + hover", "Quick summary: comparison with what you wear, sell value"],
  ["Hover", "Lights up the slots the item fits"],
  ["Click", "Full details and every action"],
  ["Right-click", "Quick actions menu"],
  ["Drag onto a slot", "Equip; fitting slots light up green"],
  ["Drag worn gear onto the backpack", "Unequip"],
];

/** Keys and what they do, as listed in the Shortcuts panel. */
export const ITEM_KEYS = [
  { key: "E", action: "equip", label: "Equip" },
  { key: "U", action: "unequip", label: "Unequip" },
  { key: "C", action: "change", label: "Change item (equipped)" },
  { key: "F", action: "favorite", label: "Favorite" },
  { key: "S", action: "sell", label: "Sell (asks first)" },
  { key: "T", action: "store", label: "Store at home or take out" },
  { key: "M", action: "merge", label: "Merge stacks" },
  { key: "H", action: "hotkey", label: "Set battle hotkey" },
  { key: "/", action: "search", label: "Search" },
  { key: "Esc", action: "close", label: "Close" },
] as const;

export type ItemKey = (typeof ITEM_KEYS)[number]["action"];

const KEY_OF: Record<string, ItemKey> = {
  e: "equip",
  u: "unequip",
  c: "change",
  f: "favorite",
  s: "sell",
  t: "store",
  m: "merge",
  h: "hotkey",
  "/": "search",
};
