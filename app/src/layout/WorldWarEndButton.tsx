"use client";
import { ShieldOff } from "lucide-react";
import { useRef } from "react";
import { Button } from "@/components/ui/button";
import type { useWarEndDialog } from "@/hooks/useWarActions";
import Modal from "@/layout/Modal";

/** Confirm an administrative cancellation from Battle Config or the War Room. */
export const WorldWarEndButton = ({
  adminEnd,
}: {
  adminEnd: ReturnType<typeof useWarEndDialog>;
}) => {
  const triggerRef = useRef<HTMLButtonElement>(null);
  return (
    <>
      <Button
        ref={triggerRef}
        aria-haspopup="dialog"
        variant="outline"
        size="sm"
        className="border-amber-700 text-amber-600 hover:bg-amber-700/10"
        disabled={adminEnd.isPending}
        onClick={() => adminEnd.setShowDialog(true)}
      >
        <ShieldOff className="mr-1.5 h-4 w-4" aria-hidden />
        End World War
      </Button>
      <Modal
        id="world-war-admin-end"
        title="End World War"
        isOpen={adminEnd.showDialog}
        setIsOpen={adminEnd.setShowDialog}
        returnFocusRef={triggerRef}
        proceed_label="End World War"
        proceed_loading_label="Ending..."
        confirmClassName="bg-amber-700 text-white hover:bg-amber-800"
        isLoading={adminEnd.isPending}
        keepOpenOnAccept={true}
        guardsSecondPress
        onAccept={adminEnd.endWar}
      >
        <div className="space-y-3 text-sm">
          <p>
            The war ends without a winner or victory rewards. This clears all active
            Cypher Hunt queues and war missions. Diplomatic alliances resume
            immediately.
          </p>
          <p className="text-muted-foreground text-xs">
            Eliminated settlements keep their existing defeat caps and cooldowns.
          </p>
        </div>
      </Modal>
    </>
  );
};
