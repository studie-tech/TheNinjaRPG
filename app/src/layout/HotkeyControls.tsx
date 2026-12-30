"use client";

import { Keyboard, Plus } from "lucide-react";
import { useEffect, useEffectEvent, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from "@/components/ui/dialog";
import { type HotkeyKind, useBattleHotkeys } from "@/hooks/useBattleHotkeys";
import Image from "@/layout/Image";
import { BASIC_HOTKEY_ACTIONS, toHotkey } from "@/libs/combat/hotkeys";
import { canChangeContent, getContentRole } from "@/utils/permissions";
import { useUserDataSelector } from "@/utils/UserContext";

/** An action that can carry a battle key. */
export type HotkeyTarget = { id: string; name: string; kind: HotkeyKind };

/**
 * Waits for the next key press and binds it. Escape cancels; Backspace or Delete
 * removes the binding.
 */
export function HotkeyCaptureDialog({
  target,
  currentKey,
  assignmentError,
  onAssign,
  onClose,
}: {
  target: HotkeyTarget | null;
  currentKey?: string;
  assignmentError?: string;
  /** Returns false to keep the dialog open, e.g. when the key is refused. */
  onAssign: (key: string) => boolean | null | undefined;
  onClose: () => void;
}) {
  const [error, setError] = useState<string>();
  const returnFocusRef = useRef<HTMLElement | null>(null);

  const onKeyDown = useEffectEvent((event: KeyboardEvent) => {
    if (event.ctrlKey || event.metaKey || event.altKey) return;
    if (event.key === "Escape") return; // The dialog closes itself.
    // Keep keyboard navigation of the dialog's own buttons.
    if (["Tab", "Enter", " ", "Shift"].includes(event.key)) return;
    event.preventDefault();
    event.stopPropagation();
    setError(undefined);
    if (event.key === "Backspace" || event.key === "Delete") {
      if (onAssign("") !== false) onClose();
      return;
    }
    const key = toHotkey(event.key);
    if (!key) {
      setError("Use a letter, a number or one of - = [ ] ; ' , . /");
      return;
    }
    if (onAssign(key) !== false) onClose();
  });

  useEffect(() => {
    if (!target) return;
    setError(undefined);
    // Capture so the battle's own key handling does not act on this press.
    const listener = (event: KeyboardEvent) => onKeyDown(event);
    window.addEventListener("keydown", listener, true);
    return () => window.removeEventListener("keydown", listener, true);
  }, [target]);

  return (
    <Dialog open={!!target} onOpenChange={(open) => !open && onClose()}>
      <DialogContent
        className="max-w-sm text-center md:max-w-sm"
        onOpenAutoFocus={() => {
          // Shared programmatic openers have no single DialogTrigger.
          returnFocusRef.current =
            document.activeElement instanceof HTMLElement
              ? document.activeElement
              : null;
        }}
        onCloseAutoFocus={(event) => {
          // Restore the opener only if focus has not moved elsewhere during dismissal.
          if (
            returnFocusRef.current?.isConnected &&
            document.activeElement === document.body
          ) {
            event.preventDefault();
            returnFocusRef.current.focus();
          }
        }}
      >
        <DialogTitle className="flex items-center justify-center gap-2">
          <Keyboard className="h-5 w-5" aria-hidden /> Hotkey for {target?.name}
        </DialogTitle>
        <DialogDescription>
          Press a key to use in battle. Backspace removes it, Escape cancels.
        </DialogDescription>
        <p className="font-mono text-3xl">
          {currentKey ? currentKey.toUpperCase() : "—"}
        </p>
        {(error || assignmentError) && (
          <p role="alert" className="text-destructive text-sm">
            {error || assignmentError}
          </p>
        )}
        {currentKey && (
          <Button
            variant="outline"
            onClick={() => {
              setError(undefined);
              if (onAssign("") !== false) onClose();
            }}
          >
            Remove hotkey
          </Button>
        )}
      </DialogContent>
    </Dialog>
  );
}

/** A key chip that opens the capture dialog for one action. */
export function HotkeyChip({
  label,
  hotkey,
  onClick,
}: {
  label: string;
  hotkey?: string;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={
        hotkey ? `${label}: hotkey ${hotkey.toUpperCase()}` : `Set hotkey for ${label}`
      }
      title={hotkey ? "Change hotkey" : "Set hotkey"}
      className="bg-background hover:bg-muted inline-flex h-8 w-8 shrink-0 items-center justify-center rounded border font-mono text-xs font-bold"
    >
      {hotkey ? (
        hotkey.toUpperCase()
      ) : (
        <Plus className="text-muted-foreground h-3.5 w-3.5" aria-hidden />
      )}
    </button>
  );
}

/**
 * Battle keys for the active jutsu loadout: the given equipped jutsu, then basic actions,
 * each with its key and picture as on the Items page.
 */
export function LoadoutHotkeysPanel({
  actions,
}: {
  actions: { id: string; name: string; image: string; hidden?: boolean }[];
}) {
  const { data: userData } = useUserDataSelector((u) => ({
    role: u.role,
    playsAsPlayer: u.playsAsPlayer,
  }));
  // Match the battle and jutsu grids, which hide hidden content from players.
  const canSeeHidden = !!userData && canChangeContent(getContentRole(userData));
  const jutsus = actions.filter((action) => !action.hidden || canSeeHidden);
  const names = Object.fromEntries(
    [...jutsus, ...BASIC_HOTKEY_ACTIONS].map(({ id, name }) => [id, name]),
  );
  const { hotkeys, assign, dialog } = useHotkeyAssignment(names);
  const groups = [
    { title: "Your jutsu", rows: jutsus },
    { title: "Basic actions", rows: BASIC_HOTKEY_ACTIONS },
  ].filter(({ rows }) => rows.length > 0);

  return (
    <section
      aria-label="Battle hotkeys"
      className="border-input bg-card text-card-foreground flex flex-col gap-[10px] rounded-[16px] border px-[12px] pt-[10px] pb-[12px]"
    >
      <div className="flex flex-wrap items-baseline gap-x-[8px] gap-y-[2px]">
        <h2 className="text-foreground text-scaled-13/16 font-bold">Battle hotkeys</h2>
        <p className="text-muted-foreground text-scaled-12">
          {hotkeys.hasJutsuLoadout
            ? "Click a key to change it. Keys belong to the selected loadout, and item loadouts can't use the same ones."
            : "Select a loadout to set its hotkeys."}
        </p>
      </div>
      {hotkeys.hasJutsuLoadout &&
        groups.map(({ title, rows }) => (
          <section key={title} aria-label={title}>
            <h3 className="text-muted-foreground text-scaled-12/16 mb-[6px] font-semibold">
              {title}
            </h3>
            <ul className="grid grid-cols-[repeat(auto-fill,minmax(180px,1fr))] gap-x-[10px] gap-y-[8px]">
              {rows.map(({ id, name, image }) => (
                <li key={id} className="flex min-w-0 items-center gap-[7px]">
                  <HotkeyChip
                    label={name}
                    hotkey={hotkeys.byAction[id]}
                    onClick={() => assign({ id, name, kind: "jutsu" })}
                  />
                  <Image
                    src={image}
                    alt=""
                    width={64}
                    height={64}
                    className="h-[30px] w-[30px] shrink-0 rounded-[8px] object-cover"
                  />
                  <span
                    title={name}
                    className="text-scaled-12/14 line-clamp-2 min-w-0 flex-1 font-semibold tracking-[-0.2px]"
                  >
                    {name}
                  </span>
                </li>
              ))}
            </ul>
          </section>
        ))}
      {dialog}
    </section>
  );
}

/**
 * Key assignment for a page: the current bindings, a function that opens the
 * capture dialog for an action, and the dialog element to render once.
 */
export function useHotkeyAssignment(names: Record<string, string> = {}) {
  const hotkeys = useBattleHotkeys();
  const [target, setTarget] = useState<HotkeyTarget | null>(null);
  const dialog = (
    <HotkeyCaptureDialog
      target={target}
      assignmentError={
        hotkeys.assignmentError &&
        target &&
        hotkeys.assignmentError.actionId === target.id
          ? hotkeys.assignmentError.message
          : undefined
      }
      currentKey={target ? hotkeys.byAction[target.id] : undefined}
      onAssign={(key) =>
        target &&
        hotkeys.setHotkey(target.kind, target.id, key, {
          ...Object.fromEntries(
            BASIC_HOTKEY_ACTIONS.map((action) => [action.id, action.name]),
          ),
          ...names,
          [target.id]: target.name,
        })
      }
      onClose={() => {
        hotkeys.clearAssignmentError();
        setTarget(null);
      }}
    />
  );
  return { hotkeys, assign: setTarget, dialog };
}
