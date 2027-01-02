"use client";

import { Merge } from "lucide-react";
import type React from "react";
import { api } from "@/app/_trpc/client";
import { Button } from "@/components/ui/button";
import { getInventoryQuantities } from "@/deltas/item";
import { useInventoryCacheUpdate } from "@/hooks/useInventoryCacheUpdate";
import Confirm from "@/layout/Confirm";
import { showMutationToast } from "@/libs/toast";
import { useRequiredUserInfo } from "@/utils/UserContext";

/** A button as a full-width row in a menu of actions, a full touch target on phones. */
export const MENU_ROW =
  "w-full justify-start gap-2 pointer-coarse:h-[44px] pointer-coarse:text-scaled-14";

interface MergeAllStacksButtonProps {
  storedAtHome: boolean;
  /** Item types the merge would change, shown on the label when known. */
  count?: number;
  /** Names the place too, also in the confirmation, where two can merge side by side. */
  label?: string;
}

/** Confirm stack consolidation and reconcile both inventory views, including partial failures. */
export const MergeAllStacksButton: React.FC<MergeAllStacksButtonProps> = ({
  storedAtHome,
  count,
  label,
}) => {
  const { prepareUserUpdate, updateUser } = useRequiredUserInfo();
  const {
    prepareInventoryUpdate,
    updateInventory,
    invalidateInventory,
    cachedItemTypes,
    reconcileCardMoves,
  } = useInventoryCacheUpdate();

  const { mutate: mergeAllStacks, isPending } = api.item.mergeAllStacks.useMutation({
    onMutate: () => ({
      inventory: prepareInventoryUpdate(),
      user: prepareUserUpdate(),
    }),
    onSuccess: async (data, _input, snapshot) => {
      showMutationToast(data, { hideSuccess: true });
      if (data.userRecovery) await updateUser(data, { revision: snapshot.user });
      // The Card Hall lists pack stacks by id; withheld changes may have merged packs too.
      const mergedTypes = data.inventoryChanges
        ? cachedItemTypes(data.inventoryChanges.map((change) => change.id))
        : ["CONSUMABLE"];
      // Partial failures can already have changed stacks and require authoritative recovery.
      await Promise.all([
        updateInventory(
          data.success
            ? (rows) => getInventoryQuantities(rows, data.inventoryChanges)
            : undefined,
          snapshot.inventory,
        ),
        reconcileCardMoves(mergedTypes),
      ]);
    },
    onError: async (error) => {
      // Report the failure before recovery reads so slow requests cannot delay feedback.
      showMutationToast({
        success: false,
        message: error.message,
        variant: "destructive",
      });
      await invalidateInventory();
    },
  });

  const countLabel = count ? ` (${count})` : "";
  const title = label ?? "Merge all stacks";
  return (
    <Confirm
      title={title}
      proceed_label={title}
      guardsSecondPress
      disabled={isPending}
      button={
        <Button
          type="button"
          variant="ghost"
          size="sm"
          className={MENU_ROW}
          aria-label={isPending ? "Merging all stacks" : `${title}${countLabel}`}
          hoverText={title}
          disabled={isPending}
          aria-busy={isPending}
        >
          <Merge className="h-4 w-4" />
          {isPending ? "Merging..." : `${label ?? "Merge stacks"}${countLabel}`}
        </Button>
      }
      onAccept={(e) => {
        e.preventDefault();
        mergeAllStacks({ storedAtHome });
      }}
    >
      <p>
        {storedAtHome
          ? "Consolidate stackable items in your home storage (stored items, materials, and cooking) into the fewest possible stacks. Carried inventory is not affected. This cannot be automatically undone."
          : "Consolidate stackable items in your carried inventory (backpack and equipped slots) into the fewest possible stacks. Home storage is not affected. This cannot be automatically undone."}
      </p>
    </Confirm>
  );
};
