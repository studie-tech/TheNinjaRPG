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

/** Give sleepers a chance to keep resting before an arena start. */
export function ArenaWakeConfirmation({
  action,
  open,
  onCancel,
  onConfirm,
  restoreFocus,
}: {
  action: "start the fight" | "start training";
  open: boolean;
  onCancel: () => void;
  onConfirm: () => void;
  restoreFocus: () => void;
}) {
  return (
    <AlertDialog open={open} onOpenChange={(next) => !next && onCancel()}>
      <AlertDialogContent
        className="w-[calc(100%-2rem)] rounded-lg"
        onCloseAutoFocus={(event) => {
          event.preventDefault();
          restoreFocus();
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
