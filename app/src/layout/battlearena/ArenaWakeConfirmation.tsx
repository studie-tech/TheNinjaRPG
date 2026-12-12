import { useEffect, useRef } from "react";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";

/** Confirm an arena wake-up and return focus to retry after a failed start. */
export function ArenaWakeConfirmation({
  action,
  open,
  isPending,
  onCancel,
  onConfirm,
  restoreFocus,
}: {
  action: "start the fight" | "start training";
  open: boolean;
  isPending: boolean;
  onCancel: () => void;
  onConfirm: () => void;
  restoreFocus: () => void;
}) {
  const awaitingFocus = useRef(false);
  useEffect(() => {
    if (!isPending && awaitingFocus.current) {
      awaitingFocus.current = false;
      // A failed start enables retry; do not steal focus if the player moved elsewhere.
      if (document.activeElement === document.body) restoreFocus();
    }
  }, [isPending, restoreFocus]);

  return (
    <AlertDialog open={open} onOpenChange={(next) => !next && onCancel()}>
      <AlertDialogContent
        className="w-[calc(100%-2rem)] rounded-lg"
        onCloseAutoFocus={(event) => {
          event.preventDefault();
          // The start button stays disabled until its request settles.
          if (isPending) awaitingFocus.current = true;
          else restoreFocus();
        }}
      >
        <AlertDialogHeader>
          <AlertDialogTitle>Wake up and {action}?</AlertDialogTitle>
          <AlertDialogDescription>
            You’re asleep. Starting now will end your rest.
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter className="[&>*]:min-h-[44px] sm:[&>*]:min-h-[44px]">
          <AlertDialogCancel>Stay asleep</AlertDialogCancel>
          <AlertDialogAction onClick={onConfirm}>
            Wake up and {action}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
