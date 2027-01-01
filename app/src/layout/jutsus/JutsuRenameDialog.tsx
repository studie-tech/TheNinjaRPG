"use client";

import type { RefObject } from "react";
import { useRef } from "react";
import { api } from "@/app/_trpc/client";
import { Input } from "@/components/ui/input";
import { LOADOUT_NAME_MAX_LENGTH } from "@/drizzle/constants";
import { useRenameJutsuLoadout } from "@/hooks/useRenameJutsuLoadout";
import Modal from "@/layout/Modal";

/** Renames the active loadout where there is no room for a field beside its menu. */
export function JutsuRenameDialog({
  isOpen,
  loadoutId,
  onClose,
  returnFocusRef,
}: {
  isOpen: boolean;
  /** The active loadout. */
  loadoutId: string | null;
  onClose: () => void;
  returnFocusRef: RefObject<HTMLButtonElement | null>;
}) {
  const fieldRef = useRef<HTMLInputElement>(null);
  const { data: loadouts } = api.jutsu.getLoadouts.useQuery();
  const rename = useRenameJutsuLoadout();
  const index = loadouts?.findIndex(({ id }) => id === loadoutId) ?? -1;
  const loadout = loadouts?.[index];
  return (
    <Modal
      title="Rename loadout"
      isOpen={isOpen}
      setIsOpen={onClose}
      returnFocusRef={returnFocusRef}
      proceed_label="Save name"
      proceedDisabled={!loadout || rename.isPending}
      onAccept={() => {
        const name = fieldRef.current?.value.trim();
        if (loadout && name && name !== loadout.name)
          rename.mutate({ id: loadout.id, name });
      }}
    >
      <Input
        ref={fieldRef}
        aria-label="Loadout name"
        defaultValue={loadout?.name ?? ""}
        placeholder={`Loadout ${index + 1}`}
        maxLength={LOADOUT_NAME_MAX_LENGTH}
        className="pointer-coarse:h-[44px] pointer-coarse:text-[max(16px,calc(16px*var(--font-scale)))]"
      />
    </Modal>
  );
}
