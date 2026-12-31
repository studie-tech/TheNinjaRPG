"use client";

import {
  CircleFadingArrowUp,
  Copy,
  Download,
  Ellipsis,
  ListX,
  type LucideIcon,
  Pencil,
  Upload,
} from "lucide-react";
import { useRef, useState } from "react";
import { api } from "@/app/_trpc/client";
import { Button } from "@/components/ui/button";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { COST_EXTRA_JUTSU_SLOT, MAX_EXTRA_JUTSU_SLOTS } from "@/drizzle/constants";
import type { JutsuActions } from "@/hooks/useJutsuActions";
import {
  JutsuLoadoutSharing,
  type JutsuLoadoutSharingMode,
} from "@/layout/JutsuLoadoutSharing";
import { focusLoadoutLine } from "@/layout/jutsus/JutsuLoadoutSheet";
import { JutsuRenameDialog } from "@/layout/jutsus/JutsuRenameDialog";
import Modal from "@/layout/Modal";
import type { UserWithRelations } from "@/routers/profile";
import { fedJutsuLoadouts } from "@/utils/paypal";

/**
 * The three dots of the action bar: copy, export, import, unequip all and one more slot, and
 * a new name where the loadout menu has no room for its own button.
 */
export function JutsuLoadoutMenu({
  userData,
  equippedCount,
  actions,
  isDisabled,
  isInView,
  canRename,
  onReplace,
}: {
  userData: NonNullable<UserWithRelations>;
  equippedCount: number;
  actions: Pick<JutsuActions, "unequipAll" | "buySlot">;
  /** The loadout or a jutsu is being changed. */
  isDisabled: boolean;
  /** False while the sheet it stands in is closed. */
  isInView: boolean;
  canRename: boolean;
  /** The player turns to an entry that changes the whole loadout. */
  onReplace: () => void;
}) {
  const utils = api.useUtils();
  const triggerRef = useRef<HTMLButtonElement>(null);
  const [isOpen, setIsOpen] = useState(false);
  // A sheet that is pulled down leaves nothing of it behind.
  if (isOpen && !isInView) setIsOpen(false);
  const [sharingMode, setSharingMode] = useState<JutsuLoadoutSharingMode | null>(null);
  const [question, setQuestion] = useState<Question | null>(null);
  const { unequipAll, buySlot } = actions;
  const hasSeveral = fedJutsuLoadouts(userData) > 1;
  const missingReputation = COST_EXTRA_JUTSU_SLOT - userData.reputationPoints;

  const openSharing = (mode: JutsuLoadoutSharingMode) => {
    setIsOpen(false);
    if (mode !== "export") onReplace();
    // A copy source may have been edited in another session.
    if (mode === "copy") void utils.jutsu.getLoadouts.invalidate();
    setSharingMode(mode);
  };
  const ask = (next: Question) => {
    setIsOpen(false);
    if (next === "unequip") onReplace();
    setQuestion(next);
  };

  return (
    <>
      <Popover open={isOpen} onOpenChange={setIsOpen}>
        <PopoverTrigger asChild>
          <button
            ref={triggerRef}
            type="button"
            aria-label="Jutsu options"
            title="Jutsu options"
            className="flex h-[36px] w-[36px] shrink-0 cursor-pointer items-center justify-center rounded-[10px] outline-none hover:bg-current/10 focus-visible:ring-2 focus-visible:ring-current pointer-coarse:h-[44px] pointer-coarse:w-[44px]"
          >
            <Ellipsis className="h-[18px] w-[18px]" aria-hidden />
          </button>
        </PopoverTrigger>
        <PopoverContent
          aria-label="Jutsu options"
          align="end"
          collisionPadding={8}
          className="max-h-(--radix-popover-content-available-height) w-64 space-y-1 overflow-y-auto p-2"
          onCloseAutoFocus={(event) => {
            // A selected action transfers focus to its dialog.
            if (sharingMode || question) return event.preventDefault();
            if (isInView) return;
            event.preventDefault();
            focusLoadoutLine(triggerRef.current);
          }}
        >
          {canRename && hasSeveral && (
            <MenuEntry
              icon={Pencil}
              label="Rename loadout"
              onClick={() => ask("rename")}
            />
          )}
          {hasSeveral && (
            <MenuEntry
              icon={Copy}
              label="Copy from loadout"
              onClick={() => openSharing("copy")}
            />
          )}
          <MenuEntry
            icon={Download}
            label="Export loadout"
            onClick={() => openSharing("export")}
          />
          <MenuEntry
            icon={Upload}
            label="Import loadout"
            onClick={() => openSharing("import")}
          />
          <div className="my-1 border-t" />
          <MenuEntry
            icon={ListX}
            label="Unequip all jutsu"
            disabled={isDisabled || equippedCount === 0}
            onClick={() => ask("unequip")}
          />
          {userData.extraJutsuSlots < MAX_EXTRA_JUTSU_SLOTS && (
            <MenuEntry
              icon={CircleFadingArrowUp}
              label="Purchase extra jutsu slot"
              disabled={isDisabled}
              onClick={() => ask("upgrade")}
            />
          )}
        </PopoverContent>
      </Popover>
      <JutsuLoadoutSharing
        mode={sharingMode}
        onClose={() => setSharingMode(null)}
        returnFocusRef={triggerRef}
      />
      <JutsuRenameDialog
        isOpen={question === "rename"}
        loadoutId={userData.jutsuLoadout}
        onClose={() => setQuestion(null)}
        returnFocusRef={triggerRef}
      />
      <Modal
        title="Unequip all jutsu"
        isOpen={question === "unequip"}
        setIsOpen={() => setQuestion(null)}
        returnFocusRef={triggerRef}
        proceed_label="Unequip all"
        proceedDisabled={isDisabled || equippedCount === 0}
        onAccept={() => unequipAll.mutate()}
      >
        <p>
          Remove all {equippedCount} equipped jutsu from your current loadout? You can
          equip them again at any time.
        </p>
      </Modal>
      <Modal
        title="Extra Jutsu Slot"
        isOpen={question === "upgrade"}
        setIsOpen={() => setQuestion(null)}
        returnFocusRef={triggerRef}
        proceed_label={
          missingReputation > 0
            ? `Need ${missingReputation} more reps`
            : `Purchase for ${COST_EXTRA_JUTSU_SLOT} reps`
        }
        proceed_loading_label="Purchasing"
        keepOpenOnAccept
        isLoading={buySlot.isPending}
        proceedDisabled={isDisabled || missingReputation > 0}
        onAccept={() => buySlot.buy(() => setQuestion(null))}
      >
        <p>
          You are about to purchase an extra jutsu slot for {COST_EXTRA_JUTSU_SLOT}{" "}
          reputation points. You currently have {userData.reputationPoints} points. Are
          you sure?
        </p>
      </Modal>
    </>
  );
}

function MenuEntry({
  icon: Icon,
  label,
  disabled,
  onClick,
}: {
  icon: LucideIcon;
  label: string;
  disabled?: boolean;
  onClick: () => void;
}) {
  return (
    <Button
      variant="ghost"
      className="w-full justify-start gap-2 pointer-coarse:h-[44px]"
      disabled={disabled}
      onClick={onClick}
    >
      <Icon className="h-5 w-5" aria-hidden /> {label}
    </Button>
  );
}

/** What an entry asks before anything happens. */
type Question = "unequip" | "upgrade" | "rename";
