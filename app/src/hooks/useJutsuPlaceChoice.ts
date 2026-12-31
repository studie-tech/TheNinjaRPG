"use client";

import type { RefObject } from "react";
import { useEffect, useState } from "react";
import type { UserJutsuWithRelations } from "@/drizzle/schema";
import type { JutsuLoadoutControl } from "@/hooks/useJutsuLoadoutControl";
import { findJutsuControl, isVisible } from "@/hooks/useOpenedJutsu";
import type { JutsuLoadoutChange } from "@/validators/jutsu";

/**
 * Choosing a place in the loadout without dragging: the slots ask which one a jutsu replaces
 * or changes places with, after its details have made room for them. The choice belongs to
 * that jutsu, its loadout and whether it was equipped; once one of them is different, or the
 * details of a jutsu are open again, it is over.
 */
export const useJutsuPlaceChoice = ({
  rootRef,
  userJutsus,
  openId,
  openRow,
  loadout,
  onStart,
}: {
  rootRef: RefObject<HTMLElement | null>;
  userJutsus: UserJutsuWithRelations[] | undefined;
  /** The jutsu whose details are open. */
  openId: string | null;
  /** The same one while it is owned. */
  openRow: UserJutsuWithRelations | undefined;
  loadout: JutsuLoadoutControl;
  /** Closes the details, which cover the slots. */
  onStart: () => void;
}) => {
  const [asked, setAsked] = useState<Asked | null>(null);
  const [focus, setFocus] = useState<FocusRequest | null>(null);
  const [turn, setTurn] = useState(0);

  const { loadoutId, equipped, room } = loadout;
  // A full loadout or a full category: one of those equipped has to leave its place.
  const canAskFor = (row: UserJutsuWithRelations | undefined) =>
    row?.equipped
      ? (equipped?.length ?? 0) > 1
      : room === "full" ||
        (room === "free" &&
          !!row &&
          !!loadout.preview({ type: "place", jutsuId: row.jutsuId })?.refusal?.isLimit);
  const row = userJutsus?.find((entry) => entry.jutsuId === asked?.jutsuId);
  const isAsking =
    !!asked &&
    !openId &&
    canAskFor(row) &&
    asked.isEquipped === row?.equipped &&
    asked.loadoutId === loadoutId;
  if (asked && !isAsking) setAsked(null);
  const jutsuId = isAsking ? asked.jutsuId : null;

  /** Asks for the opened jutsu, or for another one of the player's. */
  const start = (wanted = openRow) => {
    if (!wanted || !canAskFor(wanted) || loadout.isChanging) return;
    loadout.clearRefusal();
    setFocus(null);
    setAsked({ jutsuId: wanted.jutsuId, isEquipped: wanted.equipped, loadoutId });
    setTurn(turn + 1);
    onStart();
  };
  const end = () => {
    if (!asked) return;
    setAsked(null);
    setTurn(turn + 1);
  };
  /** Ends the choice for the player, who goes on with the jutsu it was for. */
  const cancel = () => {
    end();
    loadout.clearRefusal();
    if (jutsuId) setFocus({ on: "jutsu", jutsuId });
  };
  const choose = async (change: JutsuLoadoutChange) => {
    if (loadout.isChanging) return;
    // A place that is refused says why and leaves the others to choose from.
    if (loadout.preview(change)?.refusal) return void loadout.submit(change);
    end();
    // The change shows before its answer and takes the pressed slot away. The answer can move
    // the slots once more.
    const { jutsuId } = change;
    setFocus({ on: "slot", jutsuId });
    const isPlaced = await loadout.submit(change);
    setFocus({ on: isPlaced ? "slot" : "jutsu", jutsuId });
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
    const { on, jutsuId } = focus;
    const control =
      (on === "slot"
        ? [...root.querySelectorAll<HTMLElement>("[data-jutsu-slot]")].find(
            (slot) => slot.dataset.jutsuSlot === jutsuId && isVisible(slot),
          )
        : findJutsuControl(root, { jutsuId, from: "tile" })) ??
      // The sheet with the slots is closed again, so this stands for them.
      root.querySelector<HTMLElement>("[data-jutsu-loadout-line]");
    if (!control) return;
    control.focus({ preventScroll: true });
    setFocus(null);
  });

  return {
    /** The jutsu a place is being chosen for. */
    row: isAsking ? row : undefined,
    /** The opened jutsu can ask for a place. */
    canAsk: canAskFor(openRow),
    canAskFor,
    start,
    cancel,
    end,
    choose,
    /** Counts how often the player began or ended a choice. */
    turn,
  };
};

export type JutsuPlaceChoice = ReturnType<typeof useJutsuPlaceChoice>;

type Asked = { jutsuId: string; isEquipped: boolean; loadoutId: string | undefined };

/** The new slot of the placed jutsu, or wherever the jutsu stands. */
type FocusRequest = { on: "slot" | "jutsu"; jutsuId: string };
