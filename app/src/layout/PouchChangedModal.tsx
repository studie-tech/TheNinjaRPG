"use client";

import { atom, useAtom } from "jotai";
import type React from "react";
import { BATTLE_POUCH_SIZE } from "@/drizzle/constants";
import { Modal } from "@/layout/Modal";

const noticeAtom = atom<{ removed: string[]; isOpen: boolean }>({
  removed: [],
  isOpen: false,
});

/**
 * Adds the names of what an older loadout held beyond the battle pouch's size. Kept apart
 * from what asked the server, as the answer can come after the player has closed or left
 * that. Two answers in a row share one window.
 */
export const pouchChangedAtom = atom(null, (get, set, names: string[]) => {
  const { removed, isOpen } = get(noticeAtom);
  set(noticeAtom, {
    removed: isOpen ? [...new Set([...removed, ...names])] : names,
    isOpen: true,
  });
});

/**
 * Tells the player what `pouchChangedAtom` was given, once for the whole game. A window instead
 * of a toast, which is easily missed, as the loadout has lost the items for good.
 */
export const PouchChangedModal: React.FC = () => {
  const [{ removed, isOpen }, setNotice] = useAtom(noticeAtom);
  return (
    <Modal
      title="Your battle pouch has changed"
      isOpen={isOpen}
      setIsOpen={() => setNotice({ removed, isOpen: false })}
      proceed_label="Got it"
      closeButton={false}
      dismissOnInteractOutside={false}
    >
      <p>
        It now holds {BATTLE_POUCH_SIZE} items besides an accessory, and your loadout
        had more. Back in your backpack:
      </p>
      <p className="font-bold">{removed.join(", ")}</p>
    </Modal>
  );
};
