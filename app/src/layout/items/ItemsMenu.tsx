"use client";

import { CircleFadingArrowUp, Ellipsis, Undo2 } from "lucide-react";
import { useState } from "react";
import { api } from "@/app/_trpc/client";
import { Button } from "@/components/ui/button";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { getEquippedInventory } from "@/deltas/item";
import type { UserItemWithRelations } from "@/drizzle/schema";
import { useInventoryCacheUpdate } from "@/hooks/useInventoryCacheUpdate";
import { useItemLoadoutCacheUpdate } from "@/hooks/useItemLoadoutCacheUpdate";
import Confirm from "@/layout/Confirm";
import type { ItemsMode } from "@/layout/items/ItemsModeSwitch";
import { MENU_ROW, MergeAllStacksButton } from "@/layout/MergeAllStacksButton";
import { countMergeableStackTypes } from "@/libs/item";
import { showMutationToast } from "@/libs/toast";
import { useRequiredUserInfo } from "@/utils/UserContext";

/**
 * The page's ⋯ menu in Gear and Home: the bag's actions (an extra slot,
 * merging all stacks) and, while the gear shows, Unequip all behind its confirmation.
 */
export function ItemsMenu({
  userItems,
  mode,
  onBuyItemSlot,
  isBuyingItemSlot = false,
}: ItemsMenuProps) {
  const { prepareUserUpdate, updateUser } = useRequiredUserInfo();
  const { prepareInventoryUpdate, updateInventory } = useInventoryCacheUpdate();
  const { prepareLoadoutUpdate, updateClearedLoadout } = useItemLoadoutCacheUpdate();
  const [isMoreOpen, setIsMoreOpen] = useState(false);

  const { mutate: unequipAllItems, isPending: isUnequippingAll } =
    api.item.unequipAllItems.useMutation({
      onMutate: () => ({
        user: prepareUserUpdate(),
        inventory: prepareInventoryUpdate(),
        loadouts: prepareLoadoutUpdate(),
      }),
      onSuccess: async (data, _variables, snapshot) => {
        showMutationToast(data, { hideSuccess: true });
        if (!data.success) {
          // The response withholds equipment and profile changes, so both reconcile.
          if (data.isPartiallySaved) {
            await Promise.all([
              updateInventory(undefined, snapshot.inventory),
              updateUser(data, { revision: snapshot.user }),
            ]);
          }
          return;
        }
        await Promise.all([
          updateInventory(
            (rows) => getEquippedInventory(rows, data.equipmentChanges),
            snapshot.inventory,
          ),
          updateUser(data, { revision: snapshot.user }),
          updateClearedLoadout(data.clearedLoadoutId, snapshot.loadouts),
        ]);
      },
      onError: (error) => {
        showMutationToast({
          success: false,
          message: error.message,
          variant: "destructive",
        });
      },
    });

  // Carried item types the merge would change, counted on the menu button; the entry hides
  // while stacks are packed.
  // Card stacks stay apart once their surplus is separated, so they never prompt a merge.
  const mergeableStackTypes = countMergeableStackTypes(
    (userItems ?? []).filter((ui) => ui.item?.itemType !== "CARD"),
    false,
    new Date(),
  );

  // Cosmetics have none of these actions.
  if (mode === "look") return null;

  return (
    <Popover open={isMoreOpen} onOpenChange={setIsMoreOpen}>
      <PopoverTrigger asChild>
        <Button
          variant="outline"
          size="icon"
          className="bg-card relative h-[36px] w-[36px] rounded-[10px] pointer-coarse:h-[44px] pointer-coarse:w-[44px]"
          aria-label={
            mergeableStackTypes > 0
              ? `More item actions, stacks of ${mergeableStackTypes} ${mergeableStackTypes === 1 ? "item" : "items"} can merge`
              : "More item actions"
          }
          hoverText="More item actions"
        >
          <Ellipsis className="size-[18px]" aria-hidden />
          {mergeableStackTypes > 0 && (
            <span
              aria-hidden
              className="bg-primary text-primary-foreground dark:ring-ring text-scaled-11 leading-scaled-16 absolute -top-[6px] -right-[6px] min-w-[16px] rounded-full px-[4px] text-center font-bold tabular-nums dark:ring-1"
            >
              {mergeableStackTypes}
            </span>
          )}
        </Button>
      </PopoverTrigger>
      <PopoverContent align="end" className="flex w-max min-w-56 flex-col gap-1 p-2">
        {mode === "gear" && (
          <Confirm
            title="Unequip all items"
            guardsSecondPress
            proceed_label={isUnequippingAll ? undefined : "Unequip all"}
            isValid={!isUnequippingAll}
            disabled={isUnequippingAll}
            button={
              <Button
                disabled={isUnequippingAll}
                aria-busy={isUnequippingAll}
                variant="ghost"
                size="sm"
                type="button"
                className={MENU_ROW}
              >
                <Undo2 className="h-4 w-4" />
                {isUnequippingAll ? "Unequipping" : "Unequip all"}
              </Button>
            }
            onAccept={(e) => {
              e.preventDefault();
              unequipAllItems();
            }}
          >
            <p>
              Remove every equipped item from your character and clear equipment on your
              current item loadout. Your loadout slot selection stays the same.
            </p>
          </Confirm>
        )}
        {onBuyItemSlot && (
          <Button
            variant="ghost"
            size="sm"
            className={MENU_ROW}
            disabled={isBuyingItemSlot}
            aria-busy={isBuyingItemSlot}
            onClick={() => {
              setIsMoreOpen(false);
              onBuyItemSlot();
            }}
          >
            <CircleFadingArrowUp className="h-4 w-4" aria-hidden />
            Buy an extra Gear bag slot
          </Button>
        )}
        {mergeableStackTypes > 0 && (
          <MergeAllStacksButton
            storedAtHome={false}
            count={mergeableStackTypes}
            variant="menu"
          />
        )}
      </PopoverContent>
    </Popover>
  );
}

interface ItemsMenuProps {
  /** Every carried item, for the stacks that can merge. */
  userItems: UserItemWithRelations[] | undefined;
  /** What the page shows; Unequip all needs the worn gear in view. */
  mode: ItemsMode;
  /** Opens the purchase of an extra Gear bag slot. */
  onBuyItemSlot?: () => void;
  isBuyingItemSlot?: boolean;
}
