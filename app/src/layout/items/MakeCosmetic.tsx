"use client";

import { Shirt } from "lucide-react";
import type { UserItemWithRelations } from "@/drizzle/schema";
import { useCosmetics } from "@/hooks/useCosmetics";
import Confirm from "@/layout/Confirm";
import { CardActionButton, type CardActionLook } from "@/layout/items/CardAction";
import { cosmeticSlotsForItem, isEquippableUserItem } from "@/libs/item";

/** Confirm permanent consumption before unlocking an equipment appearance. */
export function MakeCosmetic({
  userItem,
  isRow,
}: CardActionLook & {
  userItem: UserItemWithRelations;
}) {
  const { wardrobe, make, error } = useCosmetics();
  const owned = wardrobe.data?.owned.some((entry) => entry.itemId === userItem.itemId);
  if (!cosmeticSlotsForItem(userItem.item).length) return null;
  const blocked = isCosmeticBlocked(userItem);
  return (
    <>
      <Confirm
        title="Make Cosmetic"
        guardsSecondPress
        tone="destructive"
        keepOpenOnAccept
        isLoading={make.isPending}
        disabled={blocked || owned || !wardrobe.data}
        button={
          <CardActionButton
            icon={Shirt}
            label={owned ? "Already unlocked" : "Make Cosmetic"}
            hint={
              owned
                ? "Find it in Look"
                : blocked
                  ? COSMETIC_BLOCKED_HINT
                  : "Uses up this item"
            }
            isRow={isRow}
          />
        }
        triggerAsChild
        onAccept={(_event, { close }) =>
          make.mutate(
            { userItemId: userItem.id, expectedQuantity: userItem.quantity },
            {
              onSuccess: (data) => {
                if (data.success) close();
              },
            },
          )
        }
      >
        <p>
          Consume one copy of {userItem.item.name} permanently to unlock its appearance.
          Its upgrades, experience and other instance properties are lost. Choose it and
          your unlocked variants under Look on the Items page.
        </p>
        {error && (
          <p role="alert" className="text-destructive dark:text-red-400">
            {error}
          </p>
        )}
      </Confirm>
      {error && (
        <p
          role="alert"
          className="text-destructive text-scaled-12/16 dark:text-red-400"
        >
          {error}
        </p>
      )}
    </>
  );
}

/** Why the item cannot become a cosmetic yet, in a few words. */
export const COSMETIC_BLOCKED_HINT = "Unequip it and remove its imbuements first";

/** Only a loose copy without imbuements can be used up for its appearance. */
export const isCosmeticBlocked = (userItem: UserItemWithRelations) =>
  userItem.equipped !== "NONE" ||
  !isEquippableUserItem(userItem) ||
  userItem.imbuements.length > 0 ||
  userItem.quantity <= 0;
