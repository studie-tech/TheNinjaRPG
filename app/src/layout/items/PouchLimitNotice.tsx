"use client";

import { atom, useAtom } from "jotai";
import type React from "react";
import { useEffect, useRef } from "react";
import { api } from "@/app/_trpc/client";
import type { UserItemWithRelations } from "@/drizzle/schema";
import { PouchChangedModal } from "@/layout/PouchChangedModal";
import { isLoadoutOverPouch } from "@/libs/item";
import { fedItemLoadouts } from "@/utils/paypal";
import { useUserDataSelector } from "@/utils/UserContext";

/** Kept outside the page: the answer can come after the player has left it. */
const noticeAtom = atom<{ removed: string[]; isOpen: boolean }>({
  removed: [],
  isOpen: false,
});

/**
 * Tells a player whose sixth pouch item was taken off while they were away. Their active
 * loadout still lists it, so the server takes it out there as well and names it, once.
 */
export const PouchLimitNotice: React.FC<PouchLimitNoticeProps> = ({ userItems }) => {
  const { data: selection } = useUserDataSelector((user) => ({
    maxLoadouts: fedItemLoadouts(user),
    selectedId: user.itemLoadout,
  }));
  const utils = api.useUtils();
  const [notice, setNotice] = useAtom(noticeAtom);
  const { data: loadouts } = api.item.getItemLoadouts.useQuery(undefined, {
    enabled: (selection?.maxLoadouts ?? 0) > 1,
  });
  const { mutate: trimLoadout } = api.item.trimItemLoadout.useMutation({
    meta: { handlesTransportError: true },
    onSuccess: async (data) => {
      if (data.removedFromPouch?.length) {
        setNotice({ removed: data.removedFromPouch, isOpen: true });
      }
      if (data.success) await utils.item.getItemLoadouts.invalidate();
    },
  });

  const active = loadouts?.find((loadout) => loadout.id === selection?.selectedId);
  const isOver = !!active && isLoadoutOverPouch(active.itemData, userItems);
  // The loaded list can be older than the gear, so the server decides; one question a visit.
  const isAsked = useRef(false);
  useEffect(() => {
    if (!isOver || isAsked.current) return;
    isAsked.current = true;
    trimLoadout();
  }, [isOver, trimLoadout]);

  return (
    <PouchChangedModal
      removed={notice.removed}
      isOpen={notice.isOpen}
      setIsOpen={() => setNotice({ ...notice, isOpen: false })}
    />
  );
};

interface PouchLimitNoticeProps {
  /** Everything the player owns, worn or not. */
  userItems: UserItemWithRelations[];
}
