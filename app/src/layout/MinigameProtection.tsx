"use client";

import { ShieldCheck, ShieldOff } from "lucide-react";
import { Button } from "@/components/ui/button";
import type { MinigameProtection as Protection } from "@/hooks/useMinigameProtection";

/** Confirmed incoming attack protection, with explicit controls to leave or resume it. */
export const MinigameProtection = ({ protection }: { protection: Protection }) => {
  if (!protection.visible) return null;
  const Icon = protection.protected ? ShieldCheck : ShieldOff;
  const canLeave = protection.protected || protection.leaveUnconfirmed;
  return (
    <div
      data-spotlight-panel
      className="bg-background text-foreground flex shrink-0 flex-wrap items-center gap-2 rounded-md border p-2 text-sm"
    >
      <Icon className="h-4 w-4 shrink-0" aria-hidden />
      <span role="status" className="min-w-0 flex-1">
        {protection.pending ? "Confirming attack protection…" : protection.message}
      </span>
      <Button
        size="sm"
        variant="outline"
        disabled={protection.pending}
        onClick={() => (canLeave ? void protection.leave() : protection.resume())}
      >
        {protection.leaveUnconfirmed
          ? "Retry leaving"
          : protection.protected
            ? "Leave protection"
            : "Resume protection"}
      </Button>
    </div>
  );
};
