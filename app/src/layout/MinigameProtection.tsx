"use client";

import { ShieldCheck, ShieldOff } from "lucide-react";
import { Button } from "@/components/ui/button";
import type { MinigameProtection as Protection } from "@/hooks/useMinigameProtection";

/** Keep an actionable warning on the field even when the reference panel is closed. */
export function getPlayfieldProtection(
  protection: Protection | undefined,
  world: boolean,
) {
  if (!protection?.visible) return { header: null, panel: null };
  const warn = world && !protection.protected && !protection.pending;
  const control = <MinigameProtection protection={protection} warning={warn} />;
  return world && !warn
    ? { panel: control, header: null }
    : { panel: null, header: control };
}

/** Confirmed incoming attack protection, with explicit controls to leave or resume it. */
export const MinigameProtection = ({
  protection,
  warning,
}: {
  protection: Protection;
  warning?: boolean;
}) => {
  if (!protection.visible) return null;
  const Icon = protection.protected ? ShieldCheck : ShieldOff;
  const canLeave = protection.protected || protection.leaveUnconfirmed;
  return (
    <div
      data-spotlight-panel
      data-map-hud={warning || undefined}
      data-protection-warning={warning || undefined}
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
