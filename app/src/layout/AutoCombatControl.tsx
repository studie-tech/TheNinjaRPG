"use client";

import { Bot, Hand, Loader2 } from "lucide-react";
import { type Dispatch, type SetStateAction, useId, useRef, useState } from "react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import Modal from "@/layout/Modal";

/**
 * The settings switch confirms PvP handover, offering to save it as the opt-in PvP
 * default, and explains the saved PvE preference.
 */
export const AutoCombatControl = (props: AutoCombatControlProps) => {
  const id = useId();
  const [isConfirming, setIsConfirming] = useState(false);
  const [rememberPvpDefault, setRememberPvpDefault] = useState(false);
  const switchRef = useRef<HTMLButtonElement>(null);
  // Each confirmation starts unticked, so saving the PvP default is always a fresh choice.
  const setConfirming: Dispatch<SetStateAction<boolean>> = (open) => {
    setRememberPvpDefault(false);
    setIsConfirming(open);
  };
  return (
    <div className="space-y-1">
      <div className="flex min-h-11 items-center justify-between gap-3 py-2">
        <Label htmlFor={id} className="text-sm">
          Auto combat
        </Label>
        <Switch
          ref={switchRef}
          id={id}
          aria-label="Auto combat"
          aria-describedby={`${id}-help`}
          checked={props.isActive}
          disabled={props.isPending}
          onCheckedChange={(enabled) => {
            if (enabled && props.requiresConfirmation) setConfirming(true);
            else props.onChange(enabled);
          }}
        />
      </div>
      <p id={`${id}-help`} className="text-muted-foreground text-xs">
        {!props.requiresConfirmation
          ? "Also sets your auto combat preference for future non-PvP battles."
          : props.isPvpDefault
            ? "Applies to this battle only. New PvP battles start with auto combat; change this in your battle settings."
            : "Applies to this battle only. New PvP battles start with manual control."}
      </p>
      {props.error && <p role="alert">{props.error}</p>}
      <Modal
        title="Enable auto combat for this battle?"
        isOpen={isConfirming && !props.isActive}
        setIsOpen={setConfirming}
        returnFocusRef={switchRef}
        proceed_label="Enable auto combat"
        isLoading={props.isPending}
        onAccept={() => props.onChange(true, rememberPvpDefault)}
      >
        <p>
          Your AI profile will choose and perform actions immediately using your current
          loadout. Turn auto combat off at any time to take control again.
        </p>
        {props.isPvpDefault ? (
          <p>New PvP battles already start with auto combat.</p>
        ) : (
          <div className="flex min-h-[44px] items-center gap-2">
            <Checkbox
              id={`${id}-remember`}
              checked={rememberPvpDefault}
              disabled={props.isPending}
              onCheckedChange={(checked) => setRememberPvpDefault(checked === true)}
            />
            <Label
              htmlFor={`${id}-remember`}
              className="flex min-h-[44px] flex-1 cursor-pointer items-center"
            >
              Also start future PvP battles with auto combat
            </Label>
          </div>
        )}
      </Modal>
    </div>
  );
};

/** Tells a returning player that their AI took over, what it does, and how to stop it. */
export const AwayTakeoverNotice = ({
  isPending,
  onDisable,
}: {
  isPending: boolean;
  onDisable: () => void;
}) => (
  <div
    role="status"
    className="border-primary/20 bg-popover text-foreground mt-1 flex flex-wrap items-center gap-2 rounded-lg border p-2 shadow-sm"
  >
    <p className="min-w-[160px] flex-1 text-xs">
      <span className="block font-semibold">Your AI is fighting for you</span>
      You were attacked and did not move. It uses your jutsu, but no items.
    </p>
    <Button
      type="button"
      size="sm"
      className="min-h-[44px] gap-1.5"
      disabled={isPending}
      onClick={onDisable}
    >
      {isPending ? (
        <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
      ) : (
        <Hand className="h-3.5 w-3.5" aria-hidden="true" />
      )}
      {isPending ? "Taking control…" : "Take control"}
    </Button>
  </div>
);

/** Shows the active mode and returns control when the match permits it. */
export const AutoCombatBadge = ({
  isPending,
  onDisable,
}: {
  isPending: boolean;
  onDisable?: () => void;
}) => {
  const className =
    "min-h-8 gap-1.5 border border-primary/20 bg-popover/95 px-2 text-foreground shadow-sm";
  if (!onDisable)
    return (
      <Badge
        variant="secondary"
        role="status"
        className={className}
        title="Auto combat cannot be changed in this battle."
      >
        <Bot className="h-3.5 w-3.5" aria-hidden="true" />
        Auto combat
      </Badge>
    );
  return (
    <Button
      type="button"
      variant="secondary"
      size="sm"
      className={className}
      aria-label="Disable auto combat"
      title="Take control of your character"
      disabled={isPending}
      onClick={onDisable}
    >
      {isPending ? (
        <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
      ) : (
        <Bot className="h-3.5 w-3.5" aria-hidden="true" />
      )}
      {isPending ? "Taking control…" : "Auto combat"}
    </Button>
  );
};

interface AutoCombatControlProps {
  isActive: boolean;
  isPending: boolean;
  requiresConfirmation: boolean;
  /** The player's opt-in to start PvP battles with auto combat. */
  isPvpDefault?: boolean;
  error?: string;
  /** `rememberPvpDefault` is true when a confirmed PvP handover should become the PvP default. */
  onChange: (enabled: boolean, rememberPvpDefault?: boolean) => void;
}
