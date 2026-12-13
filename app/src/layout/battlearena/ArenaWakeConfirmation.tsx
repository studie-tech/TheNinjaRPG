import type { RefObject } from "react";
import { Button } from "@/components/ui/button";
import Modal from "@/layout/Modal";

/** Use the shared confirmation modal while the selected arena start settles. */
export function ArenaWakeConfirmation({
  action,
  open,
  isPending,
  onCancel,
  onConfirm,
  returnFocusRef,
}: {
  action: "start the fight" | "start training";
  open: boolean;
  isPending: boolean;
  onCancel: () => void;
  onConfirm: () => void;
  returnFocusRef: RefObject<HTMLButtonElement | null>;
}) {
  return (
    <Modal
      title={`Wake up and ${action}?`}
      isOpen={open}
      setIsOpen={(isOpen) => !isOpen && onCancel()}
      isLoading={isPending}
      closeWhenSettled
      returnFocusRef={returnFocusRef}
      proceed_label={`Wake up and ${action}`}
      proceed_loading_label="Starting"
      onAccept={onConfirm}
      closeButton={false}
      footerExtra={
        <Button variant="outline" disabled={isPending} onClick={onCancel}>
          Stay asleep
        </Button>
      }
    >
      <p>You’re asleep. Starting now will end your rest.</p>
    </Modal>
  );
}
