"use client";

import type React from "react";
import { BATTLE_POUCH_SIZE } from "@/drizzle/constants";
import { Modal } from "@/layout/Modal";

/**
 * Names what an older loadout held beyond the battle pouch's size. A window instead of a
 * toast, which is easily missed, as the loadout has lost the items for good.
 */
export const PouchChangedModal: React.FC<PouchChangedModalProps> = ({
  removed,
  isOpen,
  setIsOpen,
}) => (
  <Modal
    title="Your battle pouch has changed"
    isOpen={isOpen}
    setIsOpen={setIsOpen}
    proceed_label="Got it"
    closeButton={false}
    dismissOnInteractOutside={false}
  >
    <p>
      It now holds {BATTLE_POUCH_SIZE} items besides an accessory, and your loadout had
      more. Back in your backpack:
    </p>
    <p className="font-bold">{removed.join(", ")}</p>
  </Modal>
);

interface PouchChangedModalProps {
  /** Names of the removed items. */
  removed: string[];
  isOpen: boolean;
  setIsOpen: React.Dispatch<React.SetStateAction<boolean>>;
}
