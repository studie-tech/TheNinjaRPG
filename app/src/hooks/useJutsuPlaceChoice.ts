"use client";

import type { RefObject } from "react";
import { useEffect, useState } from "react";
import type { UserJutsuWithRelations } from "@/drizzle/schema";
import type { JutsuLoadoutControl } from "@/hooks/useJutsuLoadoutControl";
import type { JutsuLoadoutChange } from "@/validators/jutsu";

/**
 * Choosing a place in the loadout without dragging: the opened jutsu waits while the slots
 * ask which one it replaces or changes places with. The choice belongs to that jutsu, its
 * loadout and whether it was equipped; once one of them is different it is over.
 */
export const useJutsuPlaceChoice = ({
  rootRef,
  openRow,
  loadout,
}: {
  rootRef: RefObject<HTMLElement | null>;
  /** The jutsu whose details are open. */
  openRow: UserJutsuWithRelations | undefined;
  loadout: JutsuLoadoutControl;
}) => {
  const [asked, setAsked] = useState<Asked | null>(null);
  const [focus, setFocus] = useState<FocusRequest | null>(null);

  const { loadoutId, equipped, room } = loadout;
  // A full loadout or a full category: one of those equipped has to leave its place.
  const canAskFor = (row: UserJutsuWithRelations | undefined) =>
    row?.equipped
      ? (equipped?.length ?? 0) > 1
      : room === "full" ||
        (room === "free" &&
          !!row &&
          !!loadout.preview({ type: "place", jutsuId: row.jutsuId })?.refusal?.isLimit);
  const canAsk = canAskFor(openRow);
  const isAsking =
    !!asked &&
    canAsk &&
    asked.jutsuId === openRow?.jutsuId &&
    asked.isEquipped === openRow.equipped &&
    asked.loadoutId === loadoutId;
  if (asked && !isAsking) setAsked(null);
  const jutsuId = isAsking ? asked.jutsuId : null;

  /** Asks for the opened jutsu, or for one that opens with the same press. */
  const start = (row = openRow) => {
    if (!row || !canAskFor(row) || loadout.isChanging) return;
    loadout.clearRefusal();
    setFocus(null);
    setAsked({ jutsuId: row.jutsuId, isEquipped: row.equipped, loadoutId });
  };
  const end = () => setAsked(null);
  /** Ends the choice for the player, who goes on where it began. */
  const cancel = () => {
    end();
    loadout.clearRefusal();
    if (jutsuId) setFocus({ on: "starter" });
  };
  const choose = async (change: JutsuLoadoutChange) => {
    if (loadout.isChanging) return;
    // A place that is refused says why and leaves the others to choose from.
    if (loadout.preview(change)?.refusal) return void loadout.submit(change);
    end();
    // The change shows before its answer and takes the pressed slot away. The answer can move
    // the slots once more.
    const placed = { on: "slot", jutsuId: change.jutsuId } as const;
    setFocus(placed);
    setFocus((await loadout.submit(change)) ? { ...placed } : { on: "starter" });
  };

  useEffect(() => {
    if (!jutsuId) return;
    const root = rootRef.current;
    const first = root?.querySelector<HTMLElement>(
      "[data-jutsu-choice]:not([aria-disabled=true])",
    );
    (first ?? root?.querySelector<HTMLElement>("[data-jutsu-choice-cancel]"))?.focus();
  }, [jutsuId, rootRef]);

  // After every render until the control is there: a new slot follows its confirmed change.
  useEffect(() => {
    const root = rootRef.current;
    if (!root || !focus) return;
    // The player may have gone elsewhere while the change was being saved.
    const active = document.activeElement;
    if (active !== document.body && !active?.closest("[data-jutsu-bar]")) {
      setFocus(null);
      return;
    }
    const controls = root.querySelectorAll<HTMLElement>(
      focus.on === "slot" ? "[data-jutsu-slot]" : "[data-jutsu-choice-start]",
    );
    const control = [...controls].find(
      (entry) => focus.on === "starter" || entry.dataset.jutsuSlot === focus.jutsuId,
    );
    if (!control) return;
    control.focus({ preventScroll: true });
    setFocus(null);
  });

  return {
    /** The jutsu a place is being chosen for. */
    row: isAsking ? openRow : undefined,
    /** The opened jutsu can ask for a place. */
    canAsk,
    canAskFor,
    start,
    cancel,
    end,
    choose,
  };
};

export type JutsuPlaceChoice = ReturnType<typeof useJutsuPlaceChoice>;

type Asked = { jutsuId: string; isEquipped: boolean; loadoutId: string | undefined };

/** The button the choice began with, or the new slot of the placed jutsu. */
type FocusRequest = { on: "starter" } | { on: "slot"; jutsuId: string };
